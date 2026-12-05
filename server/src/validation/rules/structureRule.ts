import { Diagnostic } from 'vscode-languageserver-types';
import { nameOf, Statement } from '../../parser/ast';
import { Codes, diagnostic, Rule } from './shared';

/**
 * Braces, quotes and heredocs, then the top-level layout Caddy requires: the global
 * options block first, site addresses that parse, and no site, snippet or named
 * route defined twice.
 */
export const structureRule: Rule = ({ document, contexts, catalog }) => {
  const diagnostics: Diagnostic[] = document.errors.map((error) => diagnostic(error.range, error.message, Codes.syntax));
  if (contexts.shape === 'fragment') return diagnostics;

  let seenBlock = false;
  const siteKeys = new Map<string, Statement>();
  const snippets = new Set<string>();
  const routes = new Set<string>();
  for (const statement of document.statements) {
    const { role } = contexts.get(statement);
    switch (role.kind) {
      case 'global-options':
        if (seenBlock) {
          diagnostics.push(
            diagnostic(statement.block!.open.range, 'The global options block (a block without a site address) must be the first block of the Caddyfile.', Codes.globalOptionsNotFirst)
          );
        }
        break;
      case 'snippet':
        if (snippets.has(role.name)) diagnostics.push(diagnostic(statement.tokens[0].range, `Snippet (${role.name}) is already defined.`, Codes.duplicateSnippet));
        snippets.add(role.name);
        break;
      case 'named-route':
        if (routes.has(role.name)) diagnostics.push(diagnostic(statement.tokens[0].range, `Named route &(${role.name}) is already defined.`, Codes.duplicateNamedRoute));
        routes.add(role.name);
        break;
      case 'site':
        diagnostics.push(...checkSite(statement, role.addresses, siteKeys, contexts.shape === 'config'));
        if (statement.tokens.length === 1 && catalog.directive(nameOf(statement)) && contexts.shape === 'config') {
          diagnostics.push(diagnostic(statement.tokens[0].range, `"${nameOf(statement)}" is a directive, not a site address: directives must be inside a site block.`, Codes.siteAddress));
        }
        break;
    }
    if (statement.block && role.kind !== 'import') seenBlock = true;
  }
  return diagnostics;
};

function checkSite(
  statement: Statement,
  addresses: readonly Statement['tokens'][number][],
  siteKeys: Map<string, Statement>,
  needsBlock: boolean
): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  for (const token of statement.tokens) {
    if (token.quote !== undefined) continue;
    if (token.value.startsWith('@')) {
      diagnostics.push(diagnostic(token.range, `Matchers must be defined inside a site block; "${token.value}" is outside any site.`, Codes.notAllowedHere));
    } else if (token.value.length > 1 && token.value.endsWith('{')) {
      diagnostics.push(diagnostic(token.range, `Site addresses cannot end with a curly brace: put a space before the "{".`, Codes.siteAddress));
    } else if (/,./.test(token.value)) {
      diagnostics.push(diagnostic(token.range, 'Site addresses cannot contain a comma: put a space after the comma to separate them.', Codes.siteAddress));
    }
  }
  if (diagnostics.length > 0) return diagnostics;
  if (needsBlock && !statement.block) {
    diagnostics.push(
      diagnostic(
        statement.range,
        `"${nameOf(statement)}" is outside any block. Put each site's directives in braces: ${nameOf(statement)} { … }`,
        Codes.siteAddress
      )
    );
    return diagnostics;
  }
  // Sites bound to different interfaces may share an address.
  const bound = (statement.block?.statements ?? []).some((s) => nameOf(s) === 'bind');
  for (const address of bound ? [] : addresses) {
    const previous = siteKeys.get(address.value);
    if (previous && previous !== statement) {
      diagnostics.push(
        diagnostic(address.range, `Ambiguous site definition: "${address.value}" is already the address of the site on line ${previous.range.start.line + 1}.`, Codes.duplicateSite)
      );
    } else siteKeys.set(address.value, statement);
  }
  return diagnostics;
}


