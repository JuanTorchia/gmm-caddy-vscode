#!/usr/bin/env node

// Packs out/npm, installs the tarball into an empty directory and talks LSP to the
// installed command: initialize, diagnostics, hover, formatting, false positive
// report, shutdown.
const assert = require('node:assert/strict');
const { execSync, spawn } = require('node:child_process');
const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createMessageConnection, StreamMessageReader, StreamMessageWriter } = require('vscode-languageserver/node');

const TIMEOUT_MS = 60_000;
const SAMPLE = 'example.com {\nreverse_proxi localhost:8080\nrespond @missing 404\n}\n';
const EXPECTED_FILES = ['LICENSE', 'README.md', 'bin/caddyfile-language-server.js', 'package.json', 'server.js'];

const packageDir = path.resolve(__dirname, '..', 'out', 'npm');

function installPackage(tempDir) {
  const run = (command, cwd) => execSync(command, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  const packResult = JSON.parse(run(`npm pack --json --pack-destination "${tempDir}"`, packageDir));
  const packedPackages = Array.isArray(packResult) ? packResult : Object.values(packResult);
  assert.equal(packedPackages.length, 1);
  const [packed] = packedPackages;
  assert.deepEqual(packed.files.map((file) => file.path).sort(), [...EXPECTED_FILES].sort());

  const installDir = path.join(tempDir, 'install');
  mkdirSync(installDir);
  writeFileSync(path.join(installDir, 'package.json'), '{"private":true}\n');
  run(`npm install --offline --no-audit --no-fund "${path.join(tempDir, packed.filename)}"`, installDir);

  const command = path.join(installDir, 'node_modules', '.bin', 'caddyfile-language-server');
  assert.equal(run(`"${command}" --version`, installDir).trim(), packed.version);
  return { command, version: packed.version };
}

async function exerciseServer(command, tempDir) {
  const server = spawn(`"${command}" --stdio`, { cwd: tempDir, shell: true, stdio: ['pipe', 'pipe', 'inherit'] });
  const exited = new Promise((resolve) => server.on('exit', resolve));
  const connection = createMessageConnection(
    new StreamMessageReader(server.stdout),
    new StreamMessageWriter(server.stdin),
  );
  const uri = pathToFileURL(path.join(tempDir, 'Caddyfile')).href;
  const published = new Promise((resolve) => connection.onNotification('textDocument/publishDiagnostics', resolve));
  connection.onRequest('workspace/configuration', ({ items }) => items.map(() => null));
  const opened = [];
  connection.onRequest('window/showDocument', (params) => {
    opened.push(params);
    return { success: true };
  });
  connection.listen();

  // Like Neovim and Helix: configuration requests, but no dynamic registration.
  const { capabilities } = await connection.sendRequest('initialize', {
    processId: process.pid,
    rootUri: pathToFileURL(tempDir).href,
    workspaceFolders: [{ uri: pathToFileURL(tempDir).href, name: 'sample' }],
    capabilities: {
      workspace: { configuration: true, didChangeConfiguration: { dynamicRegistration: false } },
      window: { showDocument: { support: true } },
    },
  });
  assert.equal(capabilities.hoverProvider, true);
  await connection.sendNotification('initialized', {});
  await connection.sendNotification('textDocument/didOpen', {
    textDocument: { uri, languageId: 'caddyfile', version: 1, text: SAMPLE },
  });

  const { diagnostics } = await Promise.race([
    published,
    exited.then((code) => assert.fail(`The language server exited with code ${code} before publishing diagnostics.`)),
  ]);
  const messages = diagnostics.map((diagnostic) => diagnostic.message);
  assert.ok(messages.some((message) => message.includes('reverse_proxi')), messages.join('\n'));
  assert.ok(messages.some((message) => message.includes('@missing')), messages.join('\n'));

  const hover = await connection.sendRequest('textDocument/hover', {
    textDocument: { uri },
    position: { line: 2, character: 2 },
  });
  assert.ok(hover?.contents.value.includes('respond'));
  const edits = await connection.sendRequest('textDocument/formatting', {
    textDocument: { uri },
    options: { tabSize: 4, insertSpaces: false },
  });
  assert.ok(edits.length > 0);

  const actions = await connection.sendRequest('textDocument/codeAction', {
    textDocument: { uri },
    range: diagnostics[0].range,
    context: { diagnostics },
  });
  const report = actions.find((action) => action.command?.arguments[0] === 'unknown-directive');
  await connection.sendRequest('workspace/executeCommand', report.command);
  assert.equal(opened.length, 1);
  assert.equal(opened[0].external, true);
  const issue = new URL(opened[0].uri);
  assert.equal(issue.origin + issue.pathname, 'https://github.com/JuanTorchia/gmm-caddy-vscode/issues/new');
  assert.deepEqual(Object.fromEntries(issue.searchParams), {
    template: 'false_positive.yml',
    rule: 'unknown-directive',
    'extension-version': require('../package.json').version,
    'caddy-version': require('../server/src/data/caddy.json').source.caddy,
  });

  await connection.sendRequest('shutdown');
  await connection.sendNotification('exit');
  assert.equal(await exited, 0);
  return messages;
}

async function main() {
  const tempDir = mkdtempSync(path.join(os.tmpdir(), 'caddyfile-language-server-'));
  const timer = setTimeout(() => {
    console.error(`The npm package check did not finish within ${TIMEOUT_MS} ms.`);
    process.exit(1);
  }, TIMEOUT_MS);
  try {
    const { command, version } = installPackage(tempDir);
    const messages = await exerciseServer(command, tempDir);
    console.log(`npm package check passed for ${version}. Diagnostics on the sample:`);
    for (const message of messages) console.log(`- ${message}`);
  } finally {
    clearTimeout(timer);
    rmSync(tempDir, { recursive: true, force: true, maxRetries: 5 });
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
