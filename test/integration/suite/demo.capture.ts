/**
 * Screenshot capture for the README, run with `npm run demo:capture` under Xvfb.
 * Not part of the test run: index.ts only loads this file when CADDY_DEMO_CAPTURE is set.
 */
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';

const DEMO = process.env.CADDY_DEMO_WORKSPACE ?? path.resolve(__dirname, '../../../../docs/demo');
const OUT = path.resolve(__dirname, '../../../../docs/images/frames');

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function shot(name: string): void {
  fs.mkdirSync(OUT, { recursive: true });
  execFileSync('import', ['-window', 'root', path.join(OUT, `${name}.png`)]);
}

async function open(relative: string, line = 0, character = 0): Promise<vscode.TextEditor> {
  const doc = await vscode.workspace.openTextDocument(path.join(DEMO, relative));
  const editor = await vscode.window.showTextDocument(doc, { preview: false });
  const position = new vscode.Position(line, character);
  editor.selection = new vscode.Selection(position, position);
  editor.revealRange(new vscode.Range(position, position), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
  return editor;
}

async function type(text: string, frame?: string): Promise<void> {
  for (const ch of text) {
    await vscode.commands.executeCommand('type', { text: ch });
    await sleep(60);
  }
  await vscode.commands.executeCommand('editor.action.triggerSuggest');
  await sleep(900);
  if (frame) shot(frame);
}

async function hover(relative: string, line: number, character: number, frame: string): Promise<void> {
  await open(relative, line, character);
  await sleep(1500);
  await vscode.commands.executeCommand('editor.action.showHover');
  await sleep(2000);
  shot(frame);
}

suite('demo capture', () => {
  suiteSetup(async () => {
    await vscode.commands.executeCommand('workbench.action.closePanel');
    await sleep(3000);
  });

  // A fresh editor per scene, so no hover or suggestion widget leaks into the next shot.
  setup(() => vscode.commands.executeCommand('workbench.action.closeAllEditors'));

  test('syntax highlighting and outline', async () => {
    await open('Caddyfile', 16, 0);
    await vscode.commands.executeCommand('outline.focus');
    await sleep(2500);
    await vscode.commands.executeCommand('workbench.action.focusActiveEditorGroup');
    shot('01-highlighting');
  });

  test('diagnostics', async () => {
    await open('broken.Caddyfile', 3, 3);
    await sleep(2500);
    await vscode.commands.executeCommand('workbench.actions.view.problems');
    await sleep(1500);
    await vscode.commands.executeCommand('workbench.action.focusActiveEditorGroup');
    await vscode.commands.executeCommand('editor.action.showHover');
    await sleep(1500);
    shot('02-diagnostics');
    await vscode.commands.executeCommand('workbench.action.closePanel');
  });

  test('hover documentation', async () => {
    await hover('Caddyfile', 23, 5, '03-hover');
  });

  test('context-aware completion', async () => {
    await open('Caddyfile', 33, 60);
    await sleep(800);
    await vscode.commands.executeCommand('type', { text: '\n' });
    shot('04-completion-0');
    await type('hea', '04-completion-1');
    await vscode.commands.executeCommand('acceptSelectedSuggestion');
    await sleep(300);
    await type(' X-Client {http.request.re', '04-completion-2');
    await vscode.commands.executeCommand('acceptSelectedSuggestion');
    await sleep(800);
    shot('04-completion-3');
    await vscode.commands.executeCommand('workbench.action.files.revert');
  });

  test('placeholder hover', async () => {
    await hover('Caddyfile', 26, 27, '05-placeholder');
  });

  test('formatting', async () => {
    await open('messy.Caddyfile', 0, 0);
    await sleep(1500);
    shot('06-format-0');
    await vscode.commands.executeCommand('editor.action.formatDocument');
    await sleep(1500);
    shot('06-format-1');
    await vscode.commands.executeCommand('workbench.action.files.revert');
  });

  test('follow import', async () => {
    await open('Caddyfile', 7, 12);
    await sleep(1000);
    await vscode.commands.executeCommand('editor.action.peekDefinition');
    await sleep(2500);
    shot('07-peek-import');
    await vscode.commands.executeCommand('closeReferenceSearch');
  });

  test('certificate hover and CertView', async () => {
    await hover('Caddyfile', 19, 10, '08-certificate-hover');
    await vscode.commands.executeCommand('cursorMove', { to: 'left' });
    shot('09-certview-lens');
    if (!vscode.extensions.getExtension('gmm.certview')) return;
    await vscode.commands.executeCommand('caddy.openInCertView', vscode.Uri.file(path.join(DEMO, 'certs/example.pem')).toString());
    await sleep(4000);
    shot('10-certview-open');
  });
});
