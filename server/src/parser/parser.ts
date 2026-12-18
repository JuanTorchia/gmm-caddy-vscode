import { Range } from 'vscode-languageserver-types';
import { Block, CaddyDocument, ParseError, Statement, Token } from './ast';
import { tokenize } from './tokenizer';

interface MutableStatement {
  tokens: Token[];
  block?: MutableBlock;
  parent?: MutableStatement;
  range: Range;
}

interface MutableBlock {
  open: Token;
  close?: Token;
  statements: MutableStatement[];
}

export function isOpenBrace(token: Token): boolean {
  return token.quote === undefined && token.text === '{';
}

export function isCloseBrace(token: Token): boolean {
  return token.quote === undefined && token.text === '}';
}

/**
 * Groups tokens into statements: the tokens of one logical line, plus the block
 * that an unquoted `{` at its end opens. A `{` alone on the line after a top-level
 * statement (a site address) opens that statement's block, as Caddy allows, and a
 * site address list continues on the next line after a trailing comma.
 */
export function parseCaddyfile(text: string, uri: string): CaddyDocument {
  const lexed = tokenize(text);
  const errors: ParseError[] = [...lexed.errors];
  const root: MutableStatement[] = [];
  const stack: { statements: MutableStatement[]; owner?: MutableStatement }[] = [{ statements: root }];
  let current: MutableStatement | undefined;
  let previous: Token | undefined;

  const top = (): { statements: MutableStatement[]; owner?: MutableStatement } => stack[stack.length - 1];
  const finish = (): void => {
    current = undefined;
  };

  // Caddy reads a site address ending with `,` as followed by another, possibly on the next line.
  const continuesAddressList = (): boolean =>
    stack.length === 1 && current !== undefined && current.tokens[0].value !== 'import' && current.tokens[current.tokens.length - 1].value.endsWith(',');

  for (const token of lexed.tokens) {
    const newLine = previous === undefined || token.line > previous.endLine;
    previous = token;
    if (newLine && !continuesAddressList()) finish();

    if (isOpenBrace(token)) {
      let owner = current;
      if (!owner && stack.length === 1) {
        const last = root[root.length - 1];
        // `example.com` on one line and `{` on the next.
        if (last && !last.block && last.tokens.length > 0 && last.tokens[0].value !== 'import' && newLine && last.tokens[last.tokens.length - 1].endLine === token.line - 1) {
          owner = last;
        }
      }
      if (!owner) {
        owner = { tokens: [], range: token.range, parent: top().owner };
        top().statements.push(owner);
      }
      if (owner.block) {
        errors.push({ message: "Unexpected '{'.", range: token.range });
        continue;
      }
      owner.block = { open: token, statements: [] };
      stack.push({ statements: owner.block.statements, owner });
      finish();
      continue;
    }

    if (isCloseBrace(token)) {
      finish();
      if (stack.length === 1) {
        errors.push({ message: "Unexpected '}': there is no block to close.", range: token.range });
        continue;
      }
      const { owner } = stack.pop()!;
      owner!.block!.close = token;
      owner!.range = { start: owner!.range.start, end: token.range.end };
      continue;
    }

    if (!current) {
      current = { tokens: [], range: token.range, parent: top().owner };
      top().statements.push(current);
    }
    current.tokens.push(token);
    current.range = { start: current.range.start, end: token.range.end };
  }

  for (const { owner } of stack.slice(1).reverse()) {
    errors.push({ message: "Unclosed '{': the block is never closed with '}'.", range: owner!.block!.open.range });
    const last = lastToken(owner!);
    owner!.range = { start: owner!.range.start, end: last.range.end };
  }

  return {
    uri,
    statements: root,
    comments: lexed.comments,
    errors,
    heredocs: lexed.heredocs,
    lineCount: text.split('\n').length,
  };
}

function lastToken(statement: MutableStatement): Token {
  const children = statement.block?.statements ?? [];
  for (let i = children.length - 1; i >= 0; i--) {
    const child = children[i];
    if (child.block || child.tokens.length > 0) return lastToken(child);
  }
  return statement.block?.close ?? statement.block?.open ?? statement.tokens[statement.tokens.length - 1];
}

/** Every statement, depth first, in source order. */
export function* walk(statements: readonly Statement[]): Generator<Statement> {
  for (const statement of statements) {
    yield statement;
    if (statement.block) yield* walk(statement.block.statements);
  }
}

export function contains(range: Range, line: number, character: number): boolean {
  if (line < range.start.line || line > range.end.line) return false;
  if (line === range.start.line && character < range.start.character) return false;
  if (line === range.end.line && character > range.end.character) return false;
  return true;
}

/** The innermost statement whose tokens or block contain the position. */
export function statementAt(statements: readonly Statement[], line: number, character: number): Statement | undefined {
  for (const statement of statements) {
    if (!contains(statement.range, line, character)) continue;
    const inner = statement.block ? statementAt(statement.block.statements, line, character) : undefined;
    return inner ?? statement;
  }
  return undefined;
}

export function tokenAt(statement: Statement, line: number, character: number): Token | undefined {
  return statement.tokens.find((token) => contains(token.range, line, character));
}

/** The block a position falls inside (between its braces), innermost first. */
export function enclosingStatement(statements: readonly Statement[], line: number, character: number): Statement | undefined {
  for (const statement of statements) {
    const block = statement.block;
    if (!block) continue;
    const inside = afterOrAt(line, character, block.open.range.end) && (!block.close || beforeOrAt(line, character, block.close.range.start));
    if (!inside) continue;
    return enclosingStatement(block.statements, line, character) ?? statement;
  }
  return undefined;
}

function afterOrAt(line: number, character: number, position: { line: number; character: number }): boolean {
  return line > position.line || (line === position.line && character >= position.character);
}

function beforeOrAt(line: number, character: number, position: { line: number; character: number }): boolean {
  return line < position.line || (line === position.line && character <= position.character);
}

export type { Block };
