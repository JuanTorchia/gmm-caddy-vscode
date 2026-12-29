import { Diagnostic } from 'vscode-languageserver-types';
import { ContextResolver } from '../../catalog/context';
import { Block, Statement, Token } from '../../parser/ast';
import { Codes, diagnostic, Rule } from './shared';

/**
 * Blocks written on one line. Caddy needs a line break after the `{` of a directive
 * (caddyfile/parse.go, `directive`), and reads a `}` on the line of a site's last
 * directive as part of that directive. Named routes and the blocks passed to an
 * `import` are read by another function that accepts them.
 */
export const blockRule: Rule = ({ document, contexts }) =>
  document.statements.flatMap((statement) => {
    const { role, context } = contexts.get(statement);
    if (context.kind !== 'top') return checkDirective(statement, contexts);
    const { block } = statement;
    if (!block || role.kind === 'named-route' || role.kind === 'import') return [];
    const body = block.statements.flatMap((inner) => checkDirective(inner, contexts));
    return role.kind === 'snippet' ? body : [...body, ...checkClosingBrace(block)];
  });

/** `{}` is one word to Caddy, not an empty block. */
export function isEmptyBracePair(token: Token | undefined): boolean {
  return token?.quote === undefined && token?.text === '{}';
}

function checkDirective(statement: Statement, contexts: ContextResolver): Diagnostic[] {
  const { block, tokens } = statement;
  if (contexts.get(statement).role.kind === 'import') return [];
  if (!block) {
    const last = tokens[tokens.length - 1];
    return last && isEmptyBracePair(last) ? [diagnostic(last.range, 'Caddy does not read "{}" as an empty block: remove it, or put "{" and "}" on separate lines.', Codes.syntax)] : [];
  }
  const next = firstToken(block);
  if (next?.line === block.open.endLine) {
    return [diagnostic(block.open.range, 'Caddy does not accept a block on one line: put a line break after "{".', Codes.syntax)];
  }
  return block.statements.flatMap((inner) => checkDirective(inner, contexts));
}

function checkClosingBrace({ statements, close }: Block): Diagnostic[] {
  const last = statements[statements.length - 1];
  const previous = last?.block ? last.block.close : last?.tokens[last.tokens.length - 1];
  if (!close || previous?.endLine !== close.line) return [];
  return [diagnostic(close.range, 'Caddy does not close the block here: put "}" on its own line.', Codes.syntax)];
}

function firstToken({ statements, close }: Block): Token | undefined {
  const first = statements[0];
  return first ? (first.tokens[0] ?? first.block?.open) : close;
}
