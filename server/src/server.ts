import {
  CodeAction,
  CodeActionKind,
  CodeLens,
  CompletionItem,
  createConnection,
  DidChangeConfigurationNotification,
  DocumentLink,
  DocumentSymbol,
  FoldingRange,
  Hover,
  InitializeParams,
  InitializeResult,
  Location,
  ProposedFeatures,
  TextDocuments,
  TextDocumentSyncKind,
  TextEdit,
} from 'vscode-languageserver/node';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { getCatalog } from './catalog/catalog';
import { ContextResolver } from './catalog/context';
import { falsePositiveIssueUrl, provideFalsePositiveReports, REPORT_FALSE_POSITIVE_COMMAND } from './codeactions/falsePositiveReport';
import { provideQuickFixes } from './codeactions/quickFixProvider';
import { CertificateLoader } from './certificates/certificateLoader';
import { provideCertificateLenses } from './codelens/certificateLens';
import { provideCompletions } from './completion/completionProvider';
import { DocumentPipeline } from './documentPipeline';
import { DocumentState } from './documentState';
import { provideFoldingRanges } from './folding/foldingProvider';
import { formatEdits } from './formatting/formatter';
import { provideCertificateHover } from './hover/certificateHover';
import { provideHover } from './hover/hoverProvider';
import { provideDefinition } from './navigation/definitionProvider';
import { provideDocumentLinks } from './navigation/documentLinkProvider';
import { createPathResolver, uriToPath } from './navigation/pathResolver';
import { DEFAULT_SETTINGS, parseServerSettings, ServerSettings } from './settings';
import { provideSymbols } from './symbols/symbolsProvider';

/** Replaced by scripts/build-server.cjs. */
declare const EXTENSION_VERSION: string;

const connection = createConnection(ProposedFeatures.all);
const documents = new TextDocuments<TextDocument>(TextDocument);
const documentState = new DocumentState();
const astCache = documentState.astCache;

let settings: ServerSettings = DEFAULT_SETTINGS;
let hasConfigurationCapability = false;
let canRegisterConfigurationChanges = false;
let canOpenBrowser = false;
let workspaceRoots: readonly string[] = [];

const pipeline = new DocumentPipeline(connection, documentState, () => ({ settings, workspaceRoots }));

connection.onInitialize((params: InitializeParams): InitializeResult => {
  hasConfigurationCapability = Boolean(params.capabilities.workspace?.configuration);
  canRegisterConfigurationChanges = Boolean(params.capabilities.workspace?.didChangeConfiguration?.dynamicRegistration);
  canOpenBrowser = Boolean(params.capabilities.window?.showDocument?.support);
  workspaceRoots = (params.workspaceFolders ?? [])
    .map((folder) => uriToPath(folder.uri))
    .filter((root): root is string => root !== undefined);

  return {
    capabilities: {
      textDocumentSync: TextDocumentSyncKind.Incremental,
      completionProvider: { resolveProvider: false, triggerCharacters: [' ', '{', '.', '@'] },
      hoverProvider: true,
      documentFormattingProvider: true,
      documentSymbolProvider: true,
      definitionProvider: true,
      documentLinkProvider: { resolveProvider: false },
      foldingRangeProvider: true,
      codeLensProvider: { resolveProvider: false },
      codeActionProvider: { codeActionKinds: [CodeActionKind.QuickFix] },
      ...(canOpenBrowser && { executeCommandProvider: { commands: [REPORT_FALSE_POSITIVE_COMMAND] } }),
    },
  };
});

connection.onInitialized(() => {
  // Clients without dynamic registration may reject the request, which would end the process.
  if (canRegisterConfigurationChanges) {
    void connection.client.register(DidChangeConfigurationNotification.type, undefined);
  }
  void refreshSettings().then(() => documents.all().forEach((doc) => pipeline.revalidate(doc)));
});

connection.onDidChangeConfiguration(() => {
  void refreshSettings().then(() => documents.all().forEach((doc) => pipeline.revalidate(doc)));
});

documents.onDidOpen((event) => pipeline.refresh(event.document));
documents.onDidChangeContent((event) => pipeline.refresh(event.document));
documents.onDidClose((event) => {
  documentState.release(event.document.uri);
  void connection.sendDiagnostics({ uri: event.document.uri, diagnostics: [] });
});

connection.onShutdown(() => documentState.releaseAll());
connection.onExit(() => documentState.releaseAll());

connection.onCompletion((params): CompletionItem[] => {
  const doc = documents.get(params.textDocument.uri);
  const contexts = contextsOf(params.textDocument.uri);
  if (!settings.completionEnabled || !doc || !contexts) return [];
  const line = lineText(doc, params.position.line);
  return provideCompletions(contexts, getCatalog(), params.position, line.slice(0, params.position.character));
});

connection.onHover((params): Hover | null => {
  const contexts = contextsOf(params.textDocument.uri);
  if (!contexts) return null;
  const paths = createPathResolver(params.textDocument.uri, workspaceRoots);
  const certificate = paths ? provideCertificateHover(contexts, params.position, new CertificateLoader(paths, settings.lint.certificates)) : null;
  return certificate ?? provideHover(contexts, getCatalog(), params.position);
});

connection.onDocumentSymbol((params): DocumentSymbol[] => {
  const contexts = contextsOf(params.textDocument.uri);
  return contexts ? provideSymbols(contexts) : [];
});

connection.onFoldingRanges((params): FoldingRange[] => {
  const ast = astCache.get(params.textDocument.uri);
  return ast ? provideFoldingRanges(ast) : [];
});

connection.onDefinition((params): Location[] => {
  const contexts = contextsOf(params.textDocument.uri);
  if (!contexts) return [];
  return provideDefinition(contexts, params.position, createPathResolver(params.textDocument.uri, workspaceRoots));
});

connection.onDocumentLinks((params): DocumentLink[] => {
  const contexts = contextsOf(params.textDocument.uri);
  return contexts ? provideDocumentLinks(contexts, createPathResolver(params.textDocument.uri, workspaceRoots)) : [];
});

connection.onCodeLens((params): CodeLens[] => {
  const contexts = contextsOf(params.textDocument.uri);
  if (!contexts || !settings.certViewCodeLens) return [];
  const paths = createPathResolver(params.textDocument.uri, workspaceRoots);
  return provideCertificateLenses(contexts, paths, paths && new CertificateLoader(paths, settings.lint.certificates));
});

connection.onCodeAction((params): CodeAction[] => [
  ...provideQuickFixes(params.textDocument.uri, params.context.diagnostics),
  ...(canOpenBrowser ? provideFalsePositiveReports(params.context.diagnostics) : []),
]);

connection.onExecuteCommand(async (params): Promise<void> => {
  if (params.command !== REPORT_FALSE_POSITIVE_COMMAND) return;
  const uri = falsePositiveIssueUrl(params.arguments?.[0], { extension: EXTENSION_VERSION, caddy: getCatalog().caddyVersion });
  if (uri) await connection.window.showDocument({ uri, external: true });
});

connection.onDocumentFormatting((params): TextEdit[] => {
  const doc = documents.get(params.textDocument.uri);
  return doc ? formatEdits(doc.getText()) : [];
});

function contextsOf(uri: string): ContextResolver | undefined {
  const ast = astCache.get(uri);
  return ast ? new ContextResolver(getCatalog(), ast) : undefined;
}

function lineText(doc: TextDocument, line: number): string {
  return doc.getText({ start: { line, character: 0 }, end: { line: line + 1, character: 0 } }).replace(/\n$/, '');
}

async function refreshSettings(): Promise<void> {
  if (!hasConfigurationCapability) return;
  try {
    settings = parseServerSettings(await connection.workspace.getConfiguration('caddy'));
  } catch {
    connection.console.error('Failed to read caddy settings, using defaults.');
  }
}

documents.listen(connection);
connection.listen();
