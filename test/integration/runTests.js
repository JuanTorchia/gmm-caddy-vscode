const path = require('path');
const { runTests } = require('@vscode/test-electron');

async function main() {
  try {
    await runTests({
      extensionDevelopmentPath: path.resolve(__dirname, '../../'),
      extensionTestsPath: path.resolve(__dirname, './out/suite/index'),
      launchArgs: [path.resolve(__dirname, '../fixtures'), '--disable-workspace-trust', '--skip-welcome', '--skip-release-notes', '--disable-extensions'],
    });
  } catch (err) {
    console.error('Integration tests failed:', err);
    process.exit(1);
  }
}

main();
