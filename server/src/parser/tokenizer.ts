import { Position, Range } from 'vscode-languageserver-types';
import { Comment, ParseError, QuoteKind, Token } from './ast';

export interface LexResult {
  readonly tokens: Token[];
  readonly comments: Comment[];
  readonly errors: ParseError[];
  readonly heredocs: Range[];
}

const HEREDOC_MARKER = /^[A-Za-z0-9_-]+$/;

/**
 * Splits a Caddyfile into tokens the way Caddy's lexer (caddyconfig/caddyfile/lexer.go)
 * does: whitespace separates tokens, `"…"` and `` `…` `` quote them, `<<MARKER` opens a
 * heredoc, `#` starts a comment only at the start of a token, and a `\` before a
 * newline continues the line.
 */
export function tokenize(text: string): LexResult {
  return new Lexer(text).run();
}

class Lexer {
  private index = 0;
  private line = 0;
  private character = 0;
  /** Logical line: escaped newlines do not count. */
  private logical = 0;
  private readonly tokens: Token[] = [];
  private readonly comments: Comment[] = [];
  private readonly errors: ParseError[] = [];
  private readonly heredocs: Range[] = [];

  constructor(private readonly text: string) {}

  run(): LexResult {
    while (this.index < this.text.length) {
      const ch = this.text[this.index];
      if (ch === '\n') {
        this.logical++;
        this.advance();
      } else if (/\s/.test(ch)) {
        this.advance();
      } else if (ch === '\\' && this.continuesLine(this.index + 1)) {
        this.skipContinuation();
      } else if (ch === '#') {
        this.readComment();
      } else if (ch === '"' || ch === '`') {
        this.readQuoted(ch);
      } else {
        this.readWord();
      }
    }
    return { tokens: this.tokens, comments: this.comments, errors: this.errors, heredocs: this.heredocs };
  }

  private position(): Position {
    return { line: this.line, character: this.character };
  }

  private advance(): void {
    if (this.text[this.index] === '\n') {
      this.line++;
      this.character = 0;
    } else this.character++;
    this.index++;
  }

  /** True when only spaces separate `from` from the end of the line. */
  private continuesLine(from: number): boolean {
    for (let i = from; i < this.text.length; i++) {
      const ch = this.text[i];
      if (ch === '\n') return true;
      if (ch !== ' ' && ch !== '\t' && ch !== '\r') return false;
    }
    return false;
  }

  /** Consumes `\`, the spaces after it and the newline, without counting a logical line. */
  private skipContinuation(): void {
    while (this.text[this.index] !== '\n') this.advance();
    this.advance();
  }

  private readComment(): void {
    const start = this.position();
    const from = this.index;
    while (this.index < this.text.length && this.text[this.index] !== '\n') this.advance();
    const raw = this.text.slice(from, this.index).replace(/\r$/, '');
    this.comments.push({ text: raw, range: { start, end: { line: start.line, character: start.character + raw.length } } });
  }

  private readQuoted(quote: '"' | '`'): void {
    const start = this.position();
    const startLogical = this.logical;
    const from = this.index;
    this.advance();
    let value = '';
    let closed = false;
    while (this.index < this.text.length) {
      const ch = this.text[this.index];
      if (quote === '"' && ch === '\\' && this.index + 1 < this.text.length) {
        const next = this.text[this.index + 1];
        value += next === '"' ? '"' : `\\${next}`;
        if (next === '\n') this.logical++;
        this.advance();
        this.advance();
        continue;
      }
      if (ch === quote) {
        this.advance();
        closed = true;
        break;
      }
      if (ch === '\n') this.logical++;
      if (ch !== '\r') value += ch;
      this.advance();
    }
    const range = { start, end: this.position() };
    if (!closed) this.errors.push({ message: `Unterminated ${quote === '"' ? 'quoted string' : 'backtick string'}.`, range });
    this.push(this.text.slice(from, this.index), value, range, startLogical, quote);
  }

  private readWord(): void {
    const start = this.position();
    const startLogical = this.logical;
    const from = this.index;
    let value = '';
    let continued = false;
    while (this.index < this.text.length) {
      const ch = this.text[this.index];
      if (/\s/.test(ch)) break;
      if (ch === '\\') {
        if (this.continuesLine(this.index + 1)) {
          continued = true;
          break;
        }
        const next = this.text[this.index + 1];
        if (next !== undefined && !/\s/.test(next)) {
          value += next === '<' ? '<' : `\\${next}`;
          this.advance();
          this.advance();
          continue;
        }
      }
      value += ch;
      this.advance();
    }
    const raw = this.text.slice(from, this.index);
    if (raw.startsWith('<<') && this.text[this.index] !== ' ' && this.text[this.index] !== '\t' && this.atLineEnd() && !continued) {
      this.readHeredoc(raw, start, startLogical, from);
      return;
    }
    this.push(raw, value, { start, end: this.position() }, startLogical);
    if (continued) this.skipContinuation();
  }

  private atLineEnd(): boolean {
    const rest = this.text.slice(this.index, this.index + 2);
    return rest.startsWith('\n') || rest === '\r\n';
  }

  private readHeredoc(raw: string, start: Position, startLogical: number, from: number): void {
    const marker = raw.slice(2);
    const markerRange = { start, end: this.position() };
    if (marker.startsWith('<')) {
      this.errors.push({ message: "Too many '<' for a heredoc; use two, for example <<END.", range: markerRange });
      this.push(raw, raw, markerRange, startLogical);
      return;
    }
    if (!HEREDOC_MARKER.test(marker)) {
      this.errors.push({ message: 'A heredoc marker may only contain letters, digits, dashes and underscores.', range: markerRange });
      this.push(raw, raw, markerRange, startLogical);
      return;
    }
    if (this.text[this.index] === '\r') this.advance();
    this.advance();
    this.logical++;
    const bodyStart = this.position();
    const bodyFrom = this.index;
    const end = this.text.indexOf(marker, bodyFrom);
    if (end === -1) {
      while (this.index < this.text.length) {
        if (this.text[this.index] === '\n') this.logical++;
        this.advance();
      }
      this.errors.push({ message: `Incomplete heredoc <<${marker}: the closing ${marker} is missing.`, range: markerRange });
      this.push(this.text.slice(from), '', { start, end: this.position() }, startLogical, 'heredoc');
      return;
    }
    while (this.index < end) {
      if (this.text[this.index] === '\n') this.logical++;
      this.advance();
    }
    const body = this.text.slice(bodyFrom, end);
    const lastNewline = body.lastIndexOf('\n');
    const padding = body.slice(lastNewline + 1);
    this.heredocs.push({ start: bodyStart, end: this.position() });
    for (let i = 0; i < marker.length; i++) this.advance();
    const content = body
      .slice(0, lastNewline + 1)
      .split('\n')
      .slice(0, -1)
      .map((line) => (line.startsWith(padding) ? line.slice(padding.length) : line))
      .join('\n');
    this.push(this.text.slice(from, this.index), content, { start, end: this.position() }, startLogical, 'heredoc');
  }

  private push(text: string, value: string, range: Range, line: number, quote?: QuoteKind): void {
    this.tokens.push({ text, value, range, line, endLine: this.logical, ...(quote ? { quote } : {}) });
  }
}
