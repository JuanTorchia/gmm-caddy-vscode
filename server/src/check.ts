import * as fs from 'fs';
import * as path from 'path';
import { pathToFileURL } from 'url';
import { parseArgs } from 'util';
import { Diagnostic, DiagnosticSeverity } from 'vscode-languageserver-types';
import { getCatalog } from './catalog/catalog';
import { createPathResolver } from './navigation/pathResolver';
import { parseCaddyfile } from './parser/parser';
import { DEFAULT_SETTINGS } from './settings';
import { validate } from './validation/validator';

export const CHECK_USAGE = `Usage: caddyfile-language-server check [--fail-on error|warning] <file>...

Reports the same diagnostics as the editor, with the default settings.

  --fail-on error|warning  Lowest severity that makes the command fail (default: error)

Exit codes: 0 passed, 1 problems found, 2 wrong usage or unreadable file.`;

export interface CheckOutput {
  readonly out: (line: string) => void;
  readonly err: (line: string) => void;
}

type Level = 'error' | 'warning' | 'notice';

const CONSOLE: CheckOutput = {
  out: (line) => process.stdout.write(`${line}\n`),
  err: (line) => process.stderr.write(`${line}\n`),
};

/** Runs `caddyfile-language-server check` and returns its exit code. */
export function runCheck(args: readonly string[], output: CheckOutput = CONSOLE, cwd: string = process.cwd()): number {
  const options = parseOptions(args);
  if (typeof options === 'string') {
    output.err(`${options}\n\n${CHECK_USAGE}`);
    return 2;
  }
  if (options.help) {
    output.out(CHECK_USAGE);
    return 0;
  }

  const counts: Record<Level, number> = { error: 0, warning: 0, notice: 0 };
  let unreadable = false;
  for (const file of options.files) {
    let diagnostics: Diagnostic[];
    try {
      diagnostics = checkFile(path.resolve(cwd, file), cwd);
    } catch (error) {
      output.err(`${file}: cannot be read (${(error as NodeJS.ErrnoException).code ?? String(error)})`);
      unreadable = true;
      continue;
    }
    for (const diagnostic of diagnostics) {
      const level = levelOf(diagnostic);
      counts[level]++;
      output.out(formatDiagnostic(file, level, diagnostic));
    }
  }
  output.out(
    `${plural(options.files.length, 'file')} checked: ${plural(counts.error, 'error')}, ${plural(counts.warning, 'warning')}, ${plural(counts.notice, 'notice')}`
  );
  if (unreadable) return 2;
  return counts.error > 0 || (options.failOnWarning && counts.warning > 0) ? 1 : 0;
}

function parseOptions(args: readonly string[]): { files: string[]; failOnWarning: boolean; help: boolean } | string {
  try {
    const { values, positionals } = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: { 'fail-on': { type: 'string', default: 'error' }, help: { type: 'boolean', default: false } },
    });
    const failOn = values['fail-on'];
    if (failOn !== 'error' && failOn !== 'warning') return `Unknown --fail-on value: ${failOn}`;
    if (positionals.length === 0 && !values.help) return 'No files to check.';
    return { files: positionals, failOnWarning: failOn === 'warning', help: values.help };
  } catch (error) {
    return (error as Error).message;
  }
}

function checkFile(absolutePath: string, workspaceRoot: string): Diagnostic[] {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- the file named on the command line
  const text = fs.readFileSync(absolutePath, 'utf8').replace(/^\uFEFF/, '');
  const uri = pathToFileURL(absolutePath).toString();
  return validate(parseCaddyfile(text, uri), getCatalog(), DEFAULT_SETTINGS.lint, createPathResolver(uri, [workspaceRoot])).sort(
    (a, b) => a.range.start.line - b.range.start.line || a.range.start.character - b.range.start.character
  );
}

function levelOf(diagnostic: Diagnostic): Level {
  if (diagnostic.severity === DiagnosticSeverity.Error) return 'error';
  return diagnostic.severity === DiagnosticSeverity.Warning ? 'warning' : 'notice';
}

/** One line per diagnostic, in the format .github/caddyfile-check-matcher.json reads. */
function formatDiagnostic(file: string, level: Level, { range, message, code }: Diagnostic): string {
  const text = (typeof message === 'string' ? message : message.value).replace(/\s*[\r\n]+\s*/g, ' ');
  return `${file}:${range.start.line + 1}:${range.start.character + 1}: ${level}: ${text} [${String(code)}]`;
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}
