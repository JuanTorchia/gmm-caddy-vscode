import { CompletionItem, CompletionItemKind, InsertTextFormat, MarkupKind, Position } from 'vscode-languageserver-types';
import { Catalog } from '../catalog/catalog';
import { BlockContext, ContextResolver } from '../catalog/context';
import { nameOf, Statement } from '../parser/ast';
import { enclosingStatement, walk } from '../parser/parser';

/**
 * Context-aware completion: global options in the global block, directives in
 * sites and routes, subdirectives in directive blocks, matchers in matcher sets,
 * `@name` matchers, snippet names after `import` and `{placeholders}` anywhere.
 */
export function provideCompletions(contexts: ContextResolver, catalog: Catalog, position: Position, textBefore: string): CompletionItem[] {
  const placeholder = /(?<!\\)\{([A-Za-z0-9_.$-]*)$/.exec(textBefore);
  if (placeholder) return placeholders(catalog, placeholder[1]);

  const words = textBefore.trimStart().split(/\s+/);
  const owner = enclosingStatement(contexts.document.statements, position.line, position.character);
  const context = owner ? (contexts.get(owner).inner ?? { kind: 'opaque' }) : topContext(contexts);

  if (words.length <= 1) return names(contexts, catalog, context, owner);

  const [first] = words;
  const current = words[words.length - 1];
  if (first === 'import' && words.length === 2) return snippetNames(contexts);
  if (current.startsWith('@') && isHandlerContext(context)) return matcherNames(contexts, owner);
  if (first.startsWith('@') && words.length === 2 && isHandlerContext(context)) return catalog.matchers().map((m) => item(m.name, CompletionItemKind.Function, m.summary, m.description, m.url));
  if (first === 'not' && words.length === 2 && context.kind === 'matchers') return catalog.matchers().map((m) => item(m.name, CompletionItemKind.Function, m.summary, m.description, m.url));
  if (first === 'tls' && words.length === 2 && isHandlerContext(context)) return [item('internal', CompletionItemKind.Keyword, "Use Caddy's locally-trusted CA")];
  return [];
}

function topContext(contexts: ContextResolver): BlockContext {
  if (contexts.shape === 'config') return { kind: 'top' };
  return { kind: 'site' };
}

function isHandlerContext(context: BlockContext): boolean {
  return context.kind === 'site' || context.kind === 'route' || context.kind === 'handle_response';
}

function names(contexts: ContextResolver, catalog: Catalog, context: BlockContext, owner: Statement | undefined): CompletionItem[] {
  switch (context.kind) {
    case 'site':
    case 'route':
    case 'handle_response': {
      const directives = catalog
        .directives()
        .filter((d) => !d.deprecated && (d.only === undefined || context.kind === 'handle_response') && (context.kind === 'site' || d.ordered || d.name === 'import'))
        .map((d) => item(d.name, CompletionItemKind.Keyword, d.summary, d.description, d.url, d.syntax));
      return [...directives, ...matcherNames(contexts, owner).map((m) => ({ ...m, detail: 'named matcher (redefine to extend)' }))].filter(unique);
    }
    case 'global':
      return catalog.globalOptions().map((o) => item(o.name, CompletionItemKind.Property, o.summary, o.description, o.url, o.syntax));
    case 'subdirectives':
      return catalog
        .subdirectives(context.block)
        .filter((s) => s.name !== '@')
        .map((s) => item(s.name, CompletionItemKind.Property, `${context.owner} subdirective`, s.description, context.directive?.url, s.syntax));
    case 'matchers':
      return catalog.matchers().map((m) => item(m.name, CompletionItemKind.Function, m.summary, m.description, m.url, m.syntax));
    default:
      return [];
  }
}

/** Matchers defined in the enclosing blocks, nearest first. */
function matcherNames(contexts: ContextResolver, owner: Statement | undefined): CompletionItem[] {
  const result: CompletionItem[] = [];
  const seen = new Set<string>();
  for (let block = owner; ; block = block.parent) {
    const statements = block ? (block.block?.statements ?? []) : contexts.document.statements;
    for (const statement of statements) {
      const name = nameOf(statement);
      if (contexts.get(statement).role.kind !== 'matcher-definition' || seen.has(name)) continue;
      seen.add(name);
      result.push(item(name, CompletionItemKind.Variable, 'named matcher'));
    }
    if (!block) break;
  }
  return result;
}

function snippetNames(contexts: ContextResolver): CompletionItem[] {
  const result: CompletionItem[] = [];
  for (const statement of walk(contexts.document.statements)) {
    const { role } = contexts.get(statement);
    if (role.kind === 'snippet') result.push(item(role.name, CompletionItemKind.Module, 'snippet'));
  }
  return result;
}

function placeholders(catalog: Catalog, typed: string): CompletionItem[] {
  if (typed.startsWith('$')) return [];
  return catalog.placeholders
    .filter((p) => p.name.startsWith(typed) || typed === '')
    .map((p) => {
      const wildcard = p.name.endsWith('*');
      const base = wildcard ? p.name.slice(0, -1) : p.name;
      const completion: CompletionItem = {
        label: `{${p.name}}`,
        kind: CompletionItemKind.Variable,
        detail: p.expands ? `shorthand for {${p.expands}}` : p.scope === 'global' ? 'global placeholder' : 'HTTP placeholder',
        documentation: { kind: MarkupKind.Markdown, value: p.description },
        filterText: p.name,
        insertText: wildcard ? `${base}\${1:name}}` : `${p.name}}`,
        insertTextFormat: wildcard ? InsertTextFormat.Snippet : InsertTextFormat.PlainText,
      };
      return completion;
    });
}

function item(label: string, kind: CompletionItemKind, detail?: string, documentation?: string, url?: string, syntax?: string): CompletionItem {
  const docs = [syntax ? '```caddyfile\n' + syntax + '\n```' : '', documentation ?? '', url ? `[Caddy documentation](${url})` : ''].filter(Boolean).join('\n\n');
  return { label, kind, ...(detail ? { detail } : {}), ...(docs ? { documentation: { kind: MarkupKind.Markdown, value: docs } } : {}) };
}

function unique(value: CompletionItem, index: number, all: CompletionItem[]): boolean {
  return all.findIndex((other) => other.label === value.label) === index;
}
