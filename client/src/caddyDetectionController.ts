import { Disposable, ExtensionContext, languages, RelativePattern, TextDocument, Uri, workspace } from 'vscode';
import { importPatterns, isDetectionCandidate, matchesImport } from './caddyDetection';

const CADDY_LANGUAGE_ID = 'caddyfile';
const CADDYFILE_GLOB = '**/{Caddyfile,Caddyfile.*,*.caddyfile,*.Caddyfile}';
const MAX_CADDYFILES = 2000;

/** VS Code calls the controller needs, injectable for unit tests. */
export interface DetectionApi {
  textDocuments(): readonly TextDocument[];
  onDidOpenTextDocument(listener: (doc: TextDocument) => void): Disposable;
  setTextDocumentLanguage(doc: TextDocument, languageId: string): Thenable<TextDocument>;
  findCaddyfiles(): Thenable<readonly Uri[]>;
  readText(uri: Uri): Thenable<string>;
  watchCaddyfiles(onChange: () => void): Disposable;
}

const vscodeApi: DetectionApi = {
  textDocuments: () => workspace.textDocuments,
  onDidOpenTextDocument: (listener) => workspace.onDidOpenTextDocument(listener),
  setTextDocumentLanguage: (doc, languageId) => languages.setTextDocumentLanguage(doc, languageId),
  findCaddyfiles: () => workspace.findFiles(CADDYFILE_GLOB, '**/node_modules/**', MAX_CADDYFILES),
  readText: async (uri) => new TextDecoder().decode(await workspace.fs.readFile(uri)),
  watchCaddyfiles: (onChange) => {
    const folders = workspace.workspaceFolders ?? [];
    const watchers = folders.map((folder) => workspace.createFileSystemWatcher(new RelativePattern(folder, CADDYFILE_GLOB)));
    watchers.forEach((w) => {
      w.onDidChange(onChange);
      w.onDidCreate(onChange);
      w.onDidDelete(onChange);
    });
    return Disposable.from(...watchers);
  },
};

/**
 * Switch files that a workspace Caddyfile imports (snippet files without a
 * Caddyfile name, such as `snippets/security` or `sites/app.conf`) to the
 * Caddyfile language. Each document is evaluated once per index, so a manual
 * language choice made afterwards is kept.
 * @param context Extension context that owns the listeners.
 * @param api VS Code calls; replaced in tests.
 */
export async function registerCaddyDetection(context: ExtensionContext, api: DetectionApi = vscodeApi): Promise<void> {
  let patterns: string[] = [];
  const evaluated = new Set<string>();
  const detect = (doc: TextDocument): void => {
    const key = doc.uri.toString();
    if (evaluated.has(key)) return;
    evaluated.add(key);
    if (!isDetectionCandidate({ languageId: doc.languageId, uriScheme: doc.uri.scheme })) return;
    if (!matchesImport(doc.uri.fsPath, patterns)) return;
    Promise.resolve(api.setTextDocumentLanguage(doc, CADDY_LANGUAGE_ID)).catch(() => undefined);
  };
  const index = async (): Promise<void> => {
    const files = await api.findCaddyfiles();
    const texts = await Promise.all(files.map(async (uri) => importPatterns(await api.readText(uri).then(undefined, () => ''), uri.fsPath)));
    patterns = texts.flat();
    evaluated.clear();
    api.textDocuments().forEach(detect);
  };
  context.subscriptions.push(api.onDidOpenTextDocument(detect), api.watchCaddyfiles(() => void index()));
  await index();
}
