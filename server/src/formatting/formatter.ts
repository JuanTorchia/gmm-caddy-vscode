import { TextEdit } from 'vscode-languageserver-types';
import { Comment, Token } from '../parser/ast';
import { isCloseBrace, isOpenBrace } from '../parser/parser';
import { tokenize } from '../parser/tokenizer';

interface LineLayout {
  depth: number;
  tokens: Token[];
  comment?: Comment;
  /** Inside a heredoc, a multi-line quoted token or a `\` continuation: kept exactly as written. */
  frozen: boolean;
}

/**
 * Formats like `caddy fmt`: one tab per nesting level, one space between tokens
 * and before a trailing comment, no trailing whitespace. Unlike `caddy fmt` it
 * never joins, splits, adds or removes lines (blank lines and a `{` on its own
 * line stay), and heredocs, quoted text and comments are never touched, so a file
 * `caddy fmt` already accepts is left unchanged.
 */
export function formatText(text: string): string {
  const lines = text.split('\n');
  const layout = analyze(text, lines);
  return lines.map((line, index) => formatLine(line, layout[index])).join('\n');
}

/** The same result as {@link formatText}, as one edit per changed line. */
export function formatEdits(text: string): TextEdit[] {
  const before = text.split('\n');
  const after = formatText(text).split('\n');
  const edits: TextEdit[] = [];
  before.forEach((line, index) => {
    if (line === after[index]) return;
    const end = line.endsWith('\r') ? line.length - 1 : line.length;
    edits.push({ range: { start: { line: index, character: 0 }, end: { line: index, character: end } }, newText: after[index].replace(/\r$/, '') });
  });
  return edits;
}

function analyze(text: string, lines: readonly string[]): LineLayout[] {
  const { tokens, comments } = tokenize(text);
  const layout: LineLayout[] = lines.map(() => ({ depth: 0, tokens: [], frozen: false }));
  const assigned = new Set<number>();
  let depth = 0;
  for (const token of tokens) {
    const line = token.range.start.line;
    if (!assigned.has(line)) {
      assigned.add(line);
      layout[line].depth = isCloseBrace(token) ? Math.max(0, depth - 1) : depth;
    }
    layout[line].tokens.push(token);
    for (let inner = line + 1; inner <= token.range.end.line; inner++) layout[inner].frozen = true;
    if (isOpenBrace(token)) depth++;
    else if (isCloseBrace(token) && depth > 0) depth--;
  }
  for (const comment of comments) layout[comment.range.start.line].comment = comment;
  // Depth for blank and comment-only lines: the depth after the last token above.
  depth = 0;
  for (let line = 0; line < lines.length; line++) {
    const entry = layout[line];
    if (entry.tokens.length === 0) entry.depth = depth;
    for (const token of entry.tokens) {
      if (isOpenBrace(token)) depth++;
      else if (isCloseBrace(token) && depth > 0) depth--;
    }
  }
  for (const [index, line] of lines.entries()) {
    // `foo \` continues on the next line: keep both as written.
    if (/(?<!\\)\\[ \t]*\r?$/.test(line) && layout[index].comment === undefined) {
      layout[index].frozen = true;
      if (index + 1 < lines.length) layout[index + 1].frozen = true;
    }
  }
  return layout;
}

function formatLine(line: string, layout: LineLayout): string {
  if (layout.frozen) return line;
  const cr = line.endsWith('\r') ? '\r' : '';
  const body = cr ? line.slice(0, -1) : line;
  if (layout.tokens.length === 0 && !layout.comment) return cr;
  const words = layout.tokens.map((token) => (token.range.end.line > token.range.start.line ? body.slice(token.range.start.character) : token.text));
  const multiLine = layout.tokens.some((token) => token.range.end.line > token.range.start.line);
  if (layout.comment && !multiLine) words.push(layout.comment.text);
  return '\t'.repeat(layout.depth) + words.join(' ') + cr;
}
