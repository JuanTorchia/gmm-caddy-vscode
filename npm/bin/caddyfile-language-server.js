#!/usr/bin/env node

const args = process.argv.slice(2);

if (args[0] === 'check') {
  process.exitCode = require('../check.js').runCheck(args.slice(1));
} else if (args.includes('--version')) {
  console.log(require('../package.json').version);
} else if (args.includes('--stdio')) {
  require('../server.js');
} else {
  const help = args.includes('--help');
  (help ? console.log : console.error)('Usage: caddyfile-language-server --stdio | check <file>... | --version | --help');
  process.exitCode = help ? 0 : 1;
}
