import { FoldingRange, FoldingRangeKind } from 'vscode-languageserver-types';
import { CaddyDocument } from '../parser/ast';
import { walk } from '../parser/parser';

/** Folds every multi-line block, heredoc and run of two or more comment lines. */
export function provideFoldingRanges(document: CaddyDocument): FoldingRange[] {
  const ranges: FoldingRange[] = [];
  for (const statement of walk(document.statements)) {
    const block = statement.block;
    if (!block?.close) continue;
    const start = block.open.range.start.line;
    const end = block.close.range.start.line - 1;
    if (end > start) ranges.push({ startLine: start, endLine: end });
  }
  for (const heredoc of document.heredocs) {
    const start = heredoc.start.line - 1;
    const end = heredoc.end.line - 1;
    if (end > start) ranges.push({ startLine: start, endLine: end });
  }

  let runStart: number | undefined;
  let previous = -2;
  const flush = (): void => {
    if (runStart !== undefined && previous > runStart) {
      ranges.push({ startLine: runStart, endLine: previous, kind: FoldingRangeKind.Comment });
    }
  };
  for (const comment of document.comments) {
    const line = comment.range.start.line;
    if (line !== previous + 1) {
      flush();
      runStart = line;
    }
    previous = comment.range.end.line;
  }
  flush();
  return ranges;
}
