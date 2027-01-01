#!/usr/bin/env node

// Assembles the standalone npm package in out/npm from npm/ and the bundles that
// `npm run build:server` and `npm run build:check` produced. The version is the
// extension's unless one is passed as an argument.
const { chmodSync, copyFileSync, cpSync, rmSync, writeFileSync } = require('node:fs');
const path = require('node:path');

const repoRoot = path.resolve(__dirname, '..');
const outDir = path.join(repoRoot, 'out', 'npm');

rmSync(outDir, { recursive: true, force: true });
cpSync(path.join(repoRoot, 'npm'), outDir, { recursive: true });
for (const bundle of ['server.js', 'check.js']) {
  copyFileSync(path.join(repoRoot, 'server', 'out', bundle), path.join(outDir, bundle));
}
copyFileSync(path.join(repoRoot, 'LICENSE'), path.join(outDir, 'LICENSE'));
chmodSync(path.join(outDir, 'bin', 'caddyfile-language-server.js'), 0o755);

const manifest = require('../npm/package.json');
manifest.version = process.argv[2] ?? require('../package.json').version;
writeFileSync(path.join(outDir, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);

console.log(`Built ${manifest.name}@${manifest.version} in ${path.relative(repoRoot, outDir)}`);
