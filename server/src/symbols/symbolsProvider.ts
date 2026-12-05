import { DocumentSymbol, SymbolKind } from 'vscode-languageserver-types';
import { ContextResolver } from '../catalog/context';
import { nameOf, Statement } from '../parser/ast';

/**
 * Outline: the global options block, snippets, named routes and site blocks at the
 * top, then each block's directives, named matchers and nested blocks.
 */
export function provideSymbols(contexts: ContextResolver): DocumentSymbol[] {
  const { document } = contexts;
  if (contexts.shape === 'single-site') {
    const [site] = contexts.sites();
    const index = document.statements.indexOf(site);
    const children = document.statements.slice(index + 1).flatMap((s) => symbol(contexts, s));
    const end = document.statements[document.statements.length - 1].range.end;
    return [{ name: label(site), kind: SymbolKind.Namespace, range: { start: site.range.start, end }, selectionRange: site.tokens[0].range, children }];
  }
  return document.statements.flatMap((s) => symbol(contexts, s));
}

function symbol(contexts: ContextResolver, statement: Statement): DocumentSymbol[] {
  const { role } = contexts.get(statement);
  const children = (statement.block?.statements ?? []).flatMap((child) => symbol(contexts, child));
  const selectionRange = statement.tokens[0]?.range ?? statement.block?.open.range ?? statement.range;
  const make = (name: string, kind: SymbolKind, detail?: string): DocumentSymbol[] => [
    { name, kind, range: statement.range, selectionRange, ...(detail ? { detail } : {}), ...(children.length > 0 ? { children } : {}) },
  ];
  switch (role.kind) {
    case 'global-options':
      return make('Global options', SymbolKind.Module);
    case 'snippet':
      return make(`(${role.name})`, SymbolKind.Function, 'snippet');
    case 'named-route':
      return make(`&(${role.name})`, SymbolKind.Function, 'named route');
    case 'site':
      return make(label(statement), SymbolKind.Namespace);
    case 'matcher-definition':
      return make(nameOf(statement), SymbolKind.Variable, statement.tokens.slice(1).map((t) => t.text).join(' ') || undefined);
    case 'import':
      return make(`import ${statement.tokens[1]?.value ?? ''}`.trim(), SymbolKind.File);
    case 'directive':
    case 'global-option':
    case 'subdirective':
      if (!statement.block) return role.kind === 'subdirective' ? [] : make(nameOf(statement), SymbolKind.Property, args(statement));
      return make(nameOf(statement), SymbolKind.Object, args(statement));
    default:
      return children;
  }
}

function label(site: Statement): string {
  return site.tokens.map((t) => t.value).join(' ');
}

function args(statement: Statement): string | undefined {
  const text = statement.tokens
    .slice(1)
    .map((t) => (t.quote === 'heredoc' ? '<<…' : t.text))
    .join(' ');
  return text.length > 60 ? `${text.slice(0, 57)}...` : text || undefined;
}
