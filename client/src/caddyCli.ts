import { execFile } from 'child_process';
import * as path from 'path';

const TIMEOUT_MS = 20_000;

export interface CliResult {
  readonly ok: boolean;
  readonly stdout: string;
  readonly stderr: string;
}

/** Runs the configured `caddy` binary without a shell. */
export function runCaddy(executable: string, args: readonly string[], cwd: string, input?: string): Promise<CliResult> {
  return new Promise((resolve) => {
    const child = execFile(executable, [...args], { cwd, timeout: TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024, windowsHide: true }, (error, stdout, stderr) => {
      resolve({ ok: !error, stdout: String(stdout), stderr: error && !stderr ? error.message : String(stderr) });
    });
    if (input !== undefined) child.stdin?.end(input);
  });
}

/** `caddy adapt` arguments for a Caddyfile, validating the result when asked. */
export function adaptArgs(file: string, validate: boolean): string[] {
  return ['adapt', '--config', file, '--adapter', 'caddyfile', '--pretty', ...(validate ? ['--validate'] : [])];
}

export interface CaddyProblem {
  readonly line?: number;
  readonly message: string;
  readonly severity: 'error' | 'warning';
}

/**
 * Problems in `caddy adapt` output: JSON log lines (`{"level":"error","msg":"…"}`)
 * or plain text. A `Caddyfile:12` or `file:12` reference in the message gives the
 * line when it names the checked file.
 */
export function parseAdaptOutput(stderr: string, file: string): CaddyProblem[] {
  const problems: CaddyProblem[] = [];
  const base = path.basename(file);
  for (const raw of stderr.split(/\r?\n/)) {
    const text = raw.trim();
    if (!text) continue;
    let message = text;
    let severity: CaddyProblem['severity'] = 'error';
    let lineNumber: number | undefined;
    try {
      const entry = JSON.parse(text) as { level?: string; msg?: string; error?: string; file?: string; line?: number };
      if (entry.level !== 'error' && entry.level !== 'warn') continue;
      severity = entry.level === 'warn' ? 'warning' : 'error';
      message = [entry.msg, entry.error].filter(Boolean).join(': ');
      if (entry.file && path.basename(entry.file) === base && typeof entry.line === 'number') lineNumber = entry.line;
    } catch {
      if (/^\d{4}\/\d{2}\/\d{2}/.test(text)) continue;
    }
    lineNumber ??= lineIn(message, base);
    problems.push({ message, severity, ...(lineNumber !== undefined ? { line: lineNumber - 1 } : {}) });
  }
  return problems;
}

function lineIn(message: string, base: string): number | undefined {
  const escaped = base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // eslint-disable-next-line security/detect-non-literal-regexp -- built from an escaped file name
  const match = new RegExp(`${escaped}:(\\d+)`).exec(message);
  return match ? Number(match[1]) : undefined;
}

/** The hash printed by `caddy hash-password`, or undefined. */
export function parseHash(stdout: string): string | undefined {
  const hash = stdout.trim().split(/\r?\n/).pop()?.trim();
  return hash && /^\$(?:2[abxy]?|argon2id)\$/.test(hash) ? hash : undefined;
}
