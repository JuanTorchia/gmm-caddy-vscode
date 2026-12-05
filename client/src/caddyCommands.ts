import * as os from 'os';
import * as path from 'path';
import { commands, Diagnostic, DiagnosticSeverity, ExtensionContext, languages, TextEditor, window, workspace } from 'vscode';
import { adaptArgs, parseAdaptOutput, parseHash, runCaddy } from './caddyCli';

/**
 * Optional commands that run the `caddy` binary (`caddy.executable`): check the
 * open Caddyfile with `caddy adapt --validate`, show the JSON it adapts to, and
 * hash a password for `basic_auth`. The language server never needs Caddy.
 */
export function registerCaddyCommands(context: ExtensionContext): void {
  const problems = languages.createDiagnosticCollection('caddy adapt');
  context.subscriptions.push(
    problems,
    workspace.onDidChangeTextDocument((event) => problems.delete(event.document.uri)),
    commands.registerCommand('caddy.checkWithCaddy', async () => {
      const editor = await savedCaddyfile();
      if (!editor) return;
      const file = editor.document.uri.fsPath;
      const result = await runCaddy(executable(), adaptArgs(file, true), path.dirname(file));
      const found = parseAdaptOutput(result.stderr, file).filter((p) => result.ok ? p.severity === 'warning' : true);
      problems.set(
        editor.document.uri,
        found.map((p) => {
          const line = Math.min(Math.max(p.line ?? 0, 0), editor.document.lineCount - 1);
          const diagnostic = new Diagnostic(editor.document.lineAt(line).range, p.message, p.severity === 'warning' ? DiagnosticSeverity.Warning : DiagnosticSeverity.Error);
          diagnostic.source = 'caddy adapt';
          return diagnostic;
        })
      );
      if (result.ok) void window.showInformationMessage(`caddy adapt --validate: the configuration is valid${found.length > 0 ? `, with ${found.length} warning(s)` : ''}.`);
      else if (found.length === 0) void window.showErrorMessage(`caddy adapt failed: ${result.stderr.trim() || 'see the Caddyfile output channel'}`);
    }),
    commands.registerCommand('caddy.showAdaptedJson', async () => {
      const editor = await savedCaddyfile();
      if (!editor) return;
      const file = editor.document.uri.fsPath;
      const result = await runCaddy(executable(), adaptArgs(file, false), path.dirname(file));
      if (!result.ok) {
        void window.showErrorMessage(`caddy adapt failed: ${parseAdaptOutput(result.stderr, file)[0]?.message ?? result.stderr.trim()}`);
        return;
      }
      const doc = await workspace.openTextDocument({ language: 'json', content: result.stdout });
      await window.showTextDocument(doc, { preview: true, viewColumn: -2 });
    }),
    commands.registerCommand('caddy.hashPassword', async () => {
      if (!trusted()) return;
      const password = await window.showInputBox({ prompt: 'Password to hash with caddy hash-password (bcrypt)', password: true, ignoreFocusOut: true });
      if (!password) return;
      const result = await runCaddy(executable(), ['hash-password'], os.tmpdir(), `${password}\n${password}\n`);
      const hash = result.ok ? parseHash(result.stdout) : undefined;
      if (!hash) {
        void window.showErrorMessage(`caddy hash-password failed: ${result.stderr.trim() || 'no hash printed'}`);
        return;
      }
      const editor = window.activeTextEditor;
      if (editor) await editor.edit((edit) => editor.selections.forEach((selection) => edit.replace(selection, hash)));
      else await window.showInformationMessage(hash);
    })
  );
}

/** Only the user's own setting: a workspace must never choose the binary that runs. */
function executable(): string {
  return workspace.getConfiguration('caddy').inspect<string>('executable')?.globalValue || 'caddy';
}

function trusted(): boolean {
  if (workspace.isTrusted) return true;
  void window.showWarningMessage('Caddy commands run the caddy binary, so they are disabled in untrusted workspaces.');
  return false;
}

async function savedCaddyfile(): Promise<TextEditor | undefined> {
  if (!trusted()) return undefined;
  const editor = window.activeTextEditor;
  if (!editor || editor.document.languageId !== 'caddyfile' || editor.document.uri.scheme !== 'file') {
    void window.showWarningMessage('Open a saved Caddyfile first.');
    return undefined;
  }
  if (editor.document.isDirty) await editor.document.save();
  return editor;
}
