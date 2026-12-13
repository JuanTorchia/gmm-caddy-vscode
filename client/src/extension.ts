import * as path from 'path';
import { commands, DiagnosticSeverity, ExtensionContext, window } from 'vscode';
import { LanguageClient, LanguageClientOptions, ServerOptions, TransportKind } from 'vscode-languageclient/node';
import { registerCaddyCommands } from './caddyCommands';
import { registerCaddyDetection } from './caddyDetectionController';
import { filterCertViewLenses, isCertViewInstalled, OPEN_IN_CERTVIEW_COMMAND, openInCertView } from './certView';
import { restartLanguageServer, startLanguageServer } from './languageServerLifecycle';
import { createStartOnce, startWhenCaddyfileAppears } from './lazyLanguageServer';
import { createRatingPrompt, registerStarOrReportCommand, SuccessfulUseListener } from './ratingPromptController';

let client: LanguageClient | undefined;

export function activate(context: ExtensionContext): void {
  const lsClient = createLanguageClient(context, createRatingPrompt(context));
  client = lsClient;
  const server = createStartOnce(() => startLanguageServer(lsClient, { showErrorMessage: window.showErrorMessage }));

  context.subscriptions.push(
    commands.registerCommand('caddy.restartServer', async () => {
      if (!server.hasStarted()) {
        await server.start();
        return;
      }
      await restartLanguageServer(lsClient, {
        showErrorMessage: window.showErrorMessage,
        showInformationMessage: window.showInformationMessage,
      });
    }),
    commands.registerCommand(OPEN_IN_CERTVIEW_COMMAND, openInCertView)
  );
  registerCaddyCommands(context);
  registerStarOrReportCommand(context);
  void registerCaddyDetection(context);
  startWhenCaddyfileAppears(context, () => void server.start());
}

export function deactivate(): Thenable<void> | undefined {
  return client?.stop();
}

function createLanguageClient(context: ExtensionContext, onSuccessfulUse: SuccessfulUseListener): LanguageClient {
  const serverModule = context.asAbsolutePath(path.join('server', 'out', 'server.js'));
  const serverOptions: ServerOptions = {
    run: { module: serverModule, transport: TransportKind.ipc },
    debug: {
      module: serverModule,
      transport: TransportKind.ipc,
      options: { execArgv: ['--nolazy', '--inspect=6013'] },
    },
  };
  const clientOptions: LanguageClientOptions = {
    documentSelector: [
      { scheme: 'file', language: 'caddyfile' },
      { scheme: 'untitled', language: 'caddyfile' },
    ],
    outputChannelName: 'Caddyfile',
    // Certificate hovers link to "Open in CertView"; no other command can run from server markdown.
    markdown: { isTrusted: { enabledCommands: [OPEN_IN_CERTVIEW_COMMAND] } },
    traceOutputChannel: window.createOutputChannel('Caddyfile (Trace)', { log: true }),
    middleware: {
      handleDiagnostics: (uri, diagnostics, next) => {
        next(uri, diagnostics);
        if (!diagnostics.some((d) => d.severity === DiagnosticSeverity.Error)) onSuccessfulUse();
      },
      provideCodeLenses: async (document, token, next) => {
        const lenses = await next(document, token);
        return lenses ? filterCertViewLenses(lenses, isCertViewInstalled()) : lenses;
      },
    },
  };
  return new LanguageClient('caddy', 'Caddyfile Language Server', serverOptions, clientOptions);
}
