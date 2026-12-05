import { Diagnostic } from 'vscode-languageserver-types';
import { CaddyDocument, Comment } from '../parser/ast';
import { walk } from '../parser/parser';

/** Shared with gmm-nginx-vscode, gmm-apache-vscode and gmm-haproxy-vscode (docs/tls-lint.md). */
const DIRECTIVE = /^#\s*gmm-lint-disable-(next-line|line)\b(.*)$/;

interface Suppression {
  readonly firstLine: number;
  readonly lastLine: number;
  /** Empty means every diagnostic of the line. */
  readonly codes: readonly string[];
}

/**
 * Drops diagnostics silenced by `# gmm-lint-disable-next-line [ids]` on the line
 * above or `# gmm-lint-disable-line [ids]` at the end of the line. A statement
 * continued with `\` is silenced on all of its lines.
 */
export function applySuppressions(diagnostics: readonly Diagnostic[], document: CaddyDocument): Diagnostic[] {
  const suppressions = document.comments.flatMap((comment) => parseSuppression(comment, document));
  if (suppressions.length === 0) return [...diagnostics];
  return diagnostics.filter(
    (d) =>
      !suppressions.some(
        (s) => d.range.start.line >= s.firstLine && d.range.start.line <= s.lastLine && (s.codes.length === 0 || s.codes.includes(String(d.code)))
      )
  );
}

function parseSuppression(comment: Comment, document: CaddyDocument): Suppression[] {
  const match = DIRECTIVE.exec(comment.text.trim());
  if (!match) return [];
  const codes = match[2].split(/[\s,]+/).filter(Boolean);
  const firstLine = match[1] === 'line' ? comment.range.start.line : comment.range.end.line + 1;
  const target = [...walk(document.statements)].find((s) => s.tokens[0]?.range.start.line === firstLine);
  const lastLine = target ? target.tokens[target.tokens.length - 1].range.end.line : firstLine;
  return [{ firstLine: match[1] === 'line' && target ? target.tokens[0].range.start.line : firstLine, lastLine, codes }];
}
