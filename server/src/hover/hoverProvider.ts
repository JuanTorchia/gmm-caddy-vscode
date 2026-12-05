import { Hover, MarkupKind, Position, Range } from 'vscode-languageserver-types';
import { Catalog } from '../catalog/catalog';
import { ContextResolver } from '../catalog/context';
import { nameOf, Statement, Token } from '../parser/ast';
import { statementAt, tokenAt, walk } from '../parser/parser';

/** Docs for the directive, option, subdirective, matcher or placeholder under the cursor. */
export function provideHover(contexts: ContextResolver, catalog: Catalog, position: Position): Hover | null {
  const statement = statementAt(contexts.document.statements, position.line, position.character);
  if (!statement) return null;
  const token = tokenAt(statement, position.line, position.character);
  if (!token) return null;
  const placeholder = placeholderAt(token, position);
  if (placeholder) {
    const info = catalog.placeholder(placeholder.name);
    if (!info) return null;
    const expands = info.expands ? `\n\nShorthand for \`{${info.expands}}\`.` : '';
    return markdown(`\`{${placeholder.name}}\`\n\n${info.description}${expands}`, placeholder.range);
  }
  const { role } = contexts.get(statement);
  const index = statement.tokens.indexOf(token);
  if (index === 0) return nameHover(contexts, catalog, statement, token);
  if (role.kind === 'matcher-definition' && index === 1) return matcherHover(catalog, token);
  if (role.kind === 'matcher' && nameOf(statement) === 'not' && index === 1) return matcherHover(catalog, token);
  if (role.kind === 'directive' && index === 1 && token.value.startsWith('@')) return definitionHover(contexts, statement, token);
  return null;
}

function nameHover(contexts: ContextResolver, catalog: Catalog, statement: Statement, token: Token): Hover | null {
  const { role, context } = contexts.get(statement);
  switch (role.kind) {
    case 'directive':
      return role.info ? docs(role.info.name, 'directive', role.info.syntax, role.info.description, role.info.url, token.range) : null;
    case 'global-option':
      return role.info ? docs(role.info.name, 'global option', role.info.syntax, role.info.description, role.info.url, token.range) : null;
    case 'subdirective': {
      if (!role.info || context.kind !== 'subdirectives') return null;
      const url = context.directive?.url ?? catalog.globalOption(context.owner)?.url;
      return docs(role.info.name, `subdirective of ${context.owner}`, role.info.syntax, role.info.description ?? '', url, token.range);
    }
    case 'matcher':
      return matcherHover(catalog, token);
    case 'import':
      return docs('import', 'directive', catalog.directive('import')?.syntax ?? 'import', catalog.directive('import')?.description ?? '', catalog.directive('import')?.url, token.range);
    default:
      return null;
  }
}

function matcherHover(catalog: Catalog, token: Token): Hover | null {
  const info = catalog.matcher(token.value);
  return info ? docs(info.name, 'request matcher', info.syntax, info.description, info.url, token.range) : null;
}

/** `reverse_proxy @api …`: the definition of `@api` in an enclosing block. */
function definitionHover(contexts: ContextResolver, statement: Statement, token: Token): Hover | null {
  for (let parent = statement.parent; ; parent = parent.parent) {
    const statements = parent ? (parent.block?.statements ?? []) : contexts.document.statements;
    const definition = statements.find((s) => contexts.get(s).role.kind === 'matcher-definition' && nameOf(s) === token.value);
    if (definition) {
      const lines = [...walk([definition])].map((s) => s.tokens.map((t) => t.text).join(' '));
      const body = definition.block ? `${lines[0]} {\n${lines.slice(1).map((l) => `\t${l}`).join('\n')}\n}` : lines[0];
      return markdown(`Named matcher \`${token.value}\`\n\n\`\`\`caddyfile\n${body}\n\`\`\``, token.range);
    }
    if (!parent) return null;
  }
}

function docs(name: string, kind: string, syntax: string, description: string, url: string | undefined, range: Range): Hover {
  const parts = [`**${name}** — ${kind}`, '```caddyfile\n' + syntax + '\n```', description];
  if (url) parts.push(`[Caddy documentation](${url})`);
  return markdown(parts.filter(Boolean).join('\n\n'), range);
}

function markdown(value: string, range: Range): Hover {
  return { contents: { kind: MarkupKind.Markdown, value }, range };
}

/** The `{placeholder}` of a single-line token that contains the position. */
export function placeholderAt(token: Token, position: Position): { name: string; range: Range } | undefined {
  if (token.range.start.line !== token.range.end.line || position.line !== token.range.start.line) return undefined;
  const offset = position.character - token.range.start.character;
  for (const match of token.text.matchAll(/(?<!\\)\{([^{}\s]+)\}/g)) {
    if (offset < match.index || offset > match.index + match[0].length) continue;
    const start = token.range.start.character + match.index;
    return { name: match[1], range: { start: { line: position.line, character: start }, end: { line: position.line, character: start + match[0].length } } };
  }
  return undefined;
}
