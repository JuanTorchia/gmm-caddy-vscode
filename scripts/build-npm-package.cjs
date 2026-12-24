#!/usr/bin/env node

// Assembles the standalone npm package in out/npm from npm/ and the server bundle
// that `npm run build:server` produced. The version is the extension's unless one
// is passed as an argument.
const { chmodSync, copyFileSync, cpSync, rmSync, writeFileSync } = require('node:fs');
const path = require('node:path');

const repoRoot = path.resolve(__dirname, '..');
const outDir = path.join(repoRoot, 'out', 'npm');

rmSync(outDir, { recursive: true, force: true });
cpSync(path.join(repoRoot, 'npm'), outDir, { recursive: true });
copyFileSync(path.join(repoRoot, 'server', 'out', 'server.js'), path.join(outDir, 'server.js'));
copyFileSync(path.join(repoRoot, 'LICENSE'), path.join(outDir, 'LICENSE'));
chmodSync(path.join(outDir, 'bin', 'caddyfile-language-server.js'), 0o755);

const manifest = require('../npm/package.json');
manifest.version = process.argv[2] ?? require('../package.json').version;
writeFileSync(path.join(outDir, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);

console.log(`Built ${manifest.name}@${manifest.version} in ${path.relative(repoRoot, outDir)}`);
