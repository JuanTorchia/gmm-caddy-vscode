import { Range } from 'vscode-languageserver-types';

/** How a token was quoted in the source. */
export type QuoteKind = '"' | '`' | 'heredoc';

/** One Caddyfile token, split the way Caddy's lexer splits it. */
export interface Token {
  /** Source text, including quotes or the heredoc markers. */
  readonly text: string;
  /** Value after unquoting, as Caddy sees it. */
  readonly value: string;
  readonly quote?: QuoteKind;
  readonly range: Range;
  /** Logical line: physical line minus the newlines escaped with `\` before it. */
  readonly line: number;
  /** Logical line where the token ends (quoted tokens and heredocs may span lines). */
  readonly endLine: number;
}

/**
 * A line of tokens, with the block it opens. Caddy calls these segments: a
 * directive, its arguments and its `{ … }` block.
 */
export interface Statement {
  /** Every word of the line except the `{` that opens the block. */
  readonly tokens: readonly Token[];
  readonly block?: Block;
  readonly parent?: Statement;
  /** First token to the closing brace (or last token). */
  readonly range: Range;
}

export interface Block {
  readonly open: Token;
  /** Undefined when the block is never closed. */
  readonly close?: Token;
  readonly statements: readonly Statement[];
}

export interface Comment {
  readonly text: string;
  readonly range: Range;
}

export interface ParseError {
  readonly message: string;
  readonly range: Range;
}

export interface CaddyDocument {
  readonly uri: string;
  readonly statements: readonly Statement[];
  readonly comments: readonly Comment[];
  readonly errors: readonly ParseError[];
  /** Heredoc bodies, for folding and the formatter. */
  readonly heredocs: readonly Range[];
  readonly lineCount: number;
}

/** First word of a statement (its directive, option or address), or ''. */
export function nameOf(statement: Statement): string {
  return statement.tokens[0]?.value ?? '';
}

