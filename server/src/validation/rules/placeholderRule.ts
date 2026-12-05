import { Diagnostic, DiagnosticSeverity } from 'vscode-languageserver-types';
import { Catalog } from '../../catalog/catalog';
import { walk } from '../../parser/parser';
import { Codes, diagnostic, Rule } from './shared';

/** Namespaces whose placeholders are all documented, so a name outside the list is a typo. */
const CHECKED_NAMESPACES = ['http.request.'];

/** `{http.request.hots}`: placeholders in a fully documented namespace that Caddy does not define. */
export const placeholderRule: Rule = ({ document, catalog, options }) => {
  if (!options.placeholders) return [];
  const diagnostics: Diagnostic[] = [];
  for (const statement of walk(document.statements)) {
    for (const token of statement.tokens) {
      if (token.range.start.line !== token.range.end.line) continue;
      for (const match of token.text.matchAll(/(?<!\\)\{([a-z][a-z0-9_.-]*)\}/g)) {
        const name = match[1];
        if (!CHECKED_NAMESPACES.some((ns) => name.startsWith(ns)) || isKnownPlaceholder(catalog, name)) continue;
        const start = token.range.start.character + match.index;
        diagnostics.push(
          diagnostic(
            { start: { line: token.range.start.line, character: start }, end: { line: token.range.start.line, character: start + match[0].length } },
            `Unknown placeholder {${name}}: Caddy replaces it with an empty value. See the placeholders of the HTTP app.`,
            Codes.unknownPlaceholder,
            DiagnosticSeverity.Warning
          )
        );
      }
    }
  }
  return diagnostics;
};

/** Exact names, `*` wildcards, and prefixes of documented names. */
export function isKnownPlaceholder(catalog: Catalog, name: string): boolean {
  if (catalog.placeholder(name)) return true;
  return catalog.placeholders.some((p) => p.name.startsWith(`${name}.`) || p.expands === name || (p.expands?.startsWith(`${name}.`) ?? false) || (p.expands?.endsWith('.*') && name.startsWith(p.expands.slice(0, -1))));
}
