import * as assert from 'assert';
import * as path from 'path';
import * as vscode from 'vscode';

const FIXTURES = path.resolve(__dirname, '../../../fixtures');
const EXTENSION_ID = 'gmm.gmm-caddy-vscode';

async function open(relative: string): Promise<vscode.TextDocument> {
  const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(FIXTURES, relative)));
  await vscode.window.showTextDocument(doc);
  return doc;
}

async function untitled(content: string): Promise<vscode.TextDocument> {
  const doc = await vscode.workspace.openTextDocument({ language: 'caddyfile', content });
  await vscode.window.showTextDocument(doc);
  return doc;
}

async function waitFor<T>(probe: () => T | Thenable<T>, done: (value: T) => boolean, timeoutMs = 15000): Promise<T> {
  const start = Date.now();
  let value = await probe();
  while (!done(value) && Date.now() - start < timeoutMs) {
    await new Promise((resolve) => setTimeout(resolve, 200));
    value = await probe();
  }
  return value;
}

const text = (hovers: vscode.Hover[]): string => hovers.flatMap((h) => h.contents.map((c) => (typeof c === 'string' ? c : 'value' in c ? c.value : ''))).join('');
const codeOf = (d: vscode.Diagnostic): string => String(typeof d.code === 'object' ? d.code.value : d.code);

suite('caddyfile extension', () => {
  suiteTeardown(() => vscode.commands.executeCommand('workbench.action.closeAllEditors'));

  test('recognizes Caddyfiles by name and files a Caddyfile imports', async () => {
    assert.ok(vscode.extensions.getExtension(EXTENSION_ID), 'extension not found');
    for (const file of ['workspace/etc/caddy/Caddyfile', 'valid/projects/caddy-website.Caddyfile', 'workspace/etc/caddy/snippets/security.caddy']) {
      const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(FIXTURES, file)));
      assert.strictEqual(doc.languageId, 'caddyfile', file);
    }
    const imported = await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(FIXTURES, 'detect/conf.d/proxy')));
    const detected = await waitFor(
      () => vscode.workspace.textDocuments.find((doc) => doc.uri.toString() === imported.uri.toString())?.languageId,
      (languageId) => languageId === 'caddyfile'
    );
    assert.strictEqual(detected, 'caddyfile');
  });

  test('reports no problems on a real-world Caddyfile', async () => {
    const doc = await open('valid/projects/hoppscotch-aio-subpath-access.Caddyfile');
    const hovers = await waitFor(
      () => vscode.commands.executeCommand<vscode.Hover[]>('vscode.executeHoverProvider', doc.uri, new vscode.Position(doc.getText().split('\n').findIndex((l) => l.includes('reverse_proxy')), 3)),
      (h) => h.length > 0
    );
    assert.ok(hovers.length > 0, 'language server did not answer');
    await new Promise((resolve) => setTimeout(resolve, 1000));
    assert.deepStrictEqual(vscode.languages.getDiagnostics(doc.uri).map((d) => d.message), []);
  });

  test('reports errors in a broken Caddyfile', async () => {
    const doc = await untitled('example.com {\n\temail admin@example.com\n\treverse_proxy @missing app:8080\n\trespond {http.request.hots}\n');
    const diagnostics = await waitFor(() => vscode.languages.getDiagnostics(doc.uri), (d) => d.length >= 4);
    assert.deepStrictEqual(diagnostics.map(codeOf).sort(), ['not-allowed-here', 'syntax', 'undefined-matcher', 'unknown-placeholder']);
  });

  test('marks only the short import and migrates the argument in the snippet', async () => {
    const doc = await untitled('(greet) {\n\trespond "Hi {args.0} {args[1]}"\n}\nexample.com {\n\timport greet one two\n\timport greet one\n}\n');
    const diagnostics = await waitFor(() => vscode.languages.getDiagnostics(doc.uri), (d) => d.length >= 2);
    assert.deepStrictEqual(diagnostics.map(codeOf).sort(), ['deprecated-snippet-argument', 'missing-snippet-argument']);
    const missing = diagnostics.find((d) => codeOf(d) === 'missing-snippet-argument')!;
    assert.strictEqual(missing.range.start.line, 5);
    assert.strictEqual(doc.getText(missing.range), 'greet');
    const legacy = diagnostics.find((d) => codeOf(d) === 'deprecated-snippet-argument')!;
    assert.strictEqual(doc.getText(legacy.range), '{args.0}');
    const actions = await vscode.commands.executeCommand<vscode.CodeAction[]>('vscode.executeCodeActionProvider', doc.uri, legacy.range);
    const fix = actions.find((action) => action.kind?.value === 'quickfix');
    assert.ok(fix?.edit);
    await vscode.workspace.applyEdit(fix.edit);
    assert.strictEqual(doc.lineAt(1).text, '\trespond "Hi {args[0]} {args[1]}"');
  });

  test('lints TLS settings and fixes the protocols', async () => {
    const doc = await untitled('example.com {\n\ttls {\n\t\tprotocols tls1.0\n\t}\n}\n');
    const [diagnostic] = await waitFor(() => vscode.languages.getDiagnostics(doc.uri), (d) => d.length > 0);
    assert.strictEqual(codeOf(diagnostic), 'tls-weak-protocol');
    const actions = await vscode.commands.executeCommand<vscode.CodeAction[]>('vscode.executeCodeActionProvider', doc.uri, diagnostic.range);
    const fix = actions.find((action) => action.kind?.value === 'quickfix');
    assert.ok(fix?.edit, 'no quick fix offered');
    await vscode.workspace.applyEdit(fix.edit);
    assert.strictEqual(doc.lineAt(2).text, '\t\tprotocols tls1.2');
  });

  test('suggests and fixes a misspelled directive without touching the line', async () => {
    const doc = await untitled('example.com {\n\treverse_proxi app:8080 # keep\n}\n');
    const diagnostics = await waitFor(() => vscode.languages.getDiagnostics(doc.uri), (items) => items.some((item) => codeOf(item) === 'unknown-directive'));
    const diagnostic = diagnostics.find((item) => codeOf(item) === 'unknown-directive')!;
    assert.ok(diagnostic.message.includes('Did you mean "reverse_proxy"?'));
    const actions = await vscode.commands.executeCommand<vscode.CodeAction[]>('vscode.executeCodeActionProvider', doc.uri, diagnostic.range);
    const fix = actions.find((action) => action.kind?.value === 'quickfix');
    assert.ok(fix?.edit, 'no directive typo quick fix offered');
    await vscode.workspace.applyEdit(fix.edit);
    assert.strictEqual(doc.lineAt(1).text, '\treverse_proxy app:8080 # keep');
  });

  test('offers to report a false positive after the fix, with only the rule ID', async () => {
    const doc = await untitled('secret.example.com {\n\treverse_proxi app:8080\n}\n');
    const [diagnostic] = await waitFor(() => vscode.languages.getDiagnostics(doc.uri), (d) => d.length > 0);
    const actions = await vscode.commands.executeCommand<vscode.CodeAction[]>('vscode.executeCodeActionProvider', doc.uri, diagnostic.range);
    // VS Code appends its own actions (Fix, Explain, …) after the ones of the extension.
    assert.deepStrictEqual(actions.slice(0, 2).map((action) => action.title), ['Replace with reverse_proxy', 'Report false positive (unknown-directive)']);
    assert.deepStrictEqual(actions.filter((action) => action.isPreferred).map((action) => action.title), ['Replace with reverse_proxy']);
    assert.strictEqual(actions[1].command?.command, 'caddy.reportFalsePositive');
    assert.deepStrictEqual(actions[1].command?.arguments, ['unknown-directive']);
    assert.ok((await vscode.commands.getCommands()).includes('caddy.reportFalsePositive'));
  });

  test('completes, hovers, outlines and formats', async () => {
    const doc = await untitled('{\n\temail a@b.c\n}\n\nexample.com {\n\t\n\t@api path /api/*\n\treverse_proxy @api app:8080\n}\n');
    const completions = await waitFor(
      () => vscode.commands.executeCommand<vscode.CompletionList>('vscode.executeCompletionItemProvider', doc.uri, new vscode.Position(5, 1)),
      (list) => list.items.some((item) => item.label === 'reverse_proxy')
    );
    const labels = completions.items.map((item) => (typeof item.label === 'string' ? item.label : item.label.label));
    assert.ok(labels.includes('file_server'), 'file_server not offered in a site');
    assert.ok(!labels.includes('email'), 'global option offered in a site');

    const hovers = await vscode.commands.executeCommand<vscode.Hover[]>('vscode.executeHoverProvider', doc.uri, new vscode.Position(7, 3));
    assert.ok(text(hovers).includes('caddyserver.com/docs/caddyfile/directives/reverse_proxy'), text(hovers));

    const symbols = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>('vscode.executeDocumentSymbolProvider', doc.uri);
    assert.deepStrictEqual(symbols.map((s) => s.name), ['Global options', 'example.com']);

    const messy = await untitled('example.com   {\n    # keep\n  handle   /api/* {\n reverse_proxy app\n      }\n}\n');
    const edits = await waitFor(
      () => vscode.commands.executeCommand<vscode.TextEdit[] | undefined>('vscode.executeFormatDocumentProvider', messy.uri, { tabSize: 4, insertSpaces: true }),
      (result) => (result?.length ?? 0) > 0
    );
    const workspaceEdit = new vscode.WorkspaceEdit();
    workspaceEdit.set(messy.uri, edits ?? []);
    await vscode.workspace.applyEdit(workspaceEdit);
    assert.strictEqual(messy.getText(), 'example.com {\n\t# keep\n\thandle /api/* {\n\t\treverse_proxy app\n\t}\n}\n');
  });

  test('follows imports to snippets in other files', async () => {
    const main = await open('workspace/etc/caddy/Caddyfile');
    const targets = await waitFor(
      () => vscode.commands.executeCommand<vscode.Location[]>('vscode.executeDefinitionProvider', main.uri, new vscode.Position(0, 10)),
      (l) => l.length > 0
    );
    assert.deepStrictEqual(targets.map((l) => path.basename(l.uri.fsPath)), ['security.caddy']);
  });

  test('hides the CertView lens while CertView is not installed and hovers the certificate', async () => {
    const doc = await open('workspace/etc/caddy/Caddyfile');
    const line = doc.getText().split('\n').findIndex((l) => l.includes('tls certs/example.pem'));
    const links = await waitFor(
      () => vscode.commands.executeCommand<vscode.DocumentLink[]>('vscode.executeLinkProvider', doc.uri),
      (l) => l.length > 0
    );
    assert.strictEqual(links.length, 1);
    const lenses = await vscode.commands.executeCommand<vscode.CodeLens[]>('vscode.executeCodeLensProvider', doc.uri);
    assert.deepStrictEqual(lenses.filter((lens) => lens.command?.command === 'caddy.openInCertView'), []);
    const hovers = await waitFor(
      () => vscode.commands.executeCommand<vscode.Hover[]>('vscode.executeHoverProvider', doc.uri, new vscode.Position(line, 10)),
      (h) => h.length > 0
    );
    assert.ok(text(hovers).includes('**Certificate** `example.pem`'), text(hovers));
    assert.ok(text(hovers).includes('command:caddy.openInCertView'), text(hovers));
  });
});
