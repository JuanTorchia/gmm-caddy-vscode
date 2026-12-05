#!/usr/bin/env node
// Regenerates server/src/data/tlds.json from the IANA root zone list
// (https://data.iana.org/TLD/tlds-alpha-by-domain.txt). The security lint uses it
// to tell public host names (which can get a publicly trusted certificate) from
// internal ones such as `nas.lan` or `pihole.home`. Run with `npm run tlds:generate`.
//
//   --check   fail if the committed list differs from IANA's current one

const fs = require('node:fs');
const path = require('node:path');

const SOURCE = 'https://data.iana.org/TLD/tlds-alpha-by-domain.txt';
const OUTPUT = path.resolve(__dirname, '..', 'server', 'src', 'data', 'tlds.json');

/** Lowercase TLDs, sorted, without the version comment. */
function parseTlds(text) {
  return text
    .split('\n')
    .map((line) => line.trim().toLowerCase())
    .filter((line) => line && !line.startsWith('#'))
    .sort();
}

async function main() {
  const check = process.argv.includes('--check');
  const response = await fetch(SOURCE);
  if (!response.ok) throw new Error(`GET ${SOURCE} -> ${response.status}`);
  const output = `${JSON.stringify(parseTlds(await response.text()))}\n`;
  if (!check) {
    fs.writeFileSync(OUTPUT, output);
    console.log(`Wrote ${path.relative(process.cwd(), OUTPUT)}`);
    return;
  }
  if (fs.readFileSync(OUTPUT, 'utf8') !== output) {
    console.error('The committed TLD list differs from IANA; run npm run tlds:generate');
    process.exitCode = 1;
    return;
  }
  console.log('TLD list matches IANA.');
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { parseTlds };
