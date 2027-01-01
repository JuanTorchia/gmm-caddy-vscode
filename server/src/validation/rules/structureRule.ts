import { Diagnostic } from 'vscode-languageserver-types';
import { ContextResolver } from '../../catalog/context';
import { nameOf, Statement } from '../../parser/ast';
import { isParseTimePlaceholder } from '../expansion';
import { isEmptyBracePair } from './blockRule';
import { Codes, diagnostic, Rule } from './shared';

/**
 * Braces, quotes and heredocs, then the top-level layout Caddy requires: the global
 * options block before any site or named route, site addresses that parse, and no site, snippet or named
 * route defined twice.
 */
export const structureRule: Rule = ({ document, contexts, catalog }) => {
  const diagnostics: Diagnostic[] = document.errors.map((error) => diagnostic(error.range, error.message, Codes.syntax));
  if (contexts.shape === 'fragment') return diagnostics;

  let seenBlock = false;
  const ports = listenerPorts(contexts);
  const siteKeys = new Map<string, Statement>();
  const snippets = new Set<string>();
  const routes = new Set<string>();
  for (const statement of document.statements) {
    const { role } = contexts.get(statement);
    switch (role.kind) {
      case 'global-options':
        if (seenBlock) {
          diagnostics.push(
            diagnostic(statement.block!.open.range, 'The global options block (a block without a site address) must be the first block of the Caddyfile. Only snippets may come before it.', Codes.globalOptionsNotFirst)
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
        diagnostics.push(...checkSite(statement, role.addresses, siteKeys, contexts.shape === 'config', ports));
        if (statement.tokens.length === 1 && catalog.directive(nameOf(statement)) && contexts.shape === 'config') {
          diagnostics.push(diagnostic(statement.tokens[0].range, `"${nameOf(statement)}" is a directive, not a site address: directives must be inside a site block.`, Codes.siteAddress));
        }
        break;
    }
    // Caddy takes snippets out of the file before it looks for the global options.
    if (statement.block && role.kind !== 'import' && role.kind !== 'snippet') seenBlock = true;
  }
  return diagnostics;
};

function checkSite(
  statement: Statement,
  addresses: readonly Statement['tokens'][number][],
  siteKeys: Map<string, Statement>,
  needsBlock: boolean,
  ports: ListenerPorts | undefined
): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  for (const token of statement.tokens) {
    if (token.quote !== undefined) continue;
    if (isEmptyBracePair(token)) {
      diagnostics.push(diagnostic(token.range, 'Caddy reads "{}" as a site address, not as an empty block: put "{" and "}" on separate lines.', Codes.siteAddress));
    } else if (token.value.startsWith('@')) {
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
  for (const address of ports ? addresses : []) {
    const [, scheme, port] = /^(https?):\/\/[^/{]*:(\d+)(?:\/|$)/.exec(address.value) ?? [];
    if (scheme && port === (scheme === 'http' ? ports?.https : ports?.http)) {
      const other = scheme === 'http' ? 'HTTPS' : 'HTTP';
      diagnostics.push(diagnostic(address.range, `"${address.value}" mixes ${scheme}:// with port ${port}, the ${other} port, and Caddy rejects it.`, Codes.siteAddress));
    }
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

interface ListenerPorts {
  readonly http: string;
  readonly https: string;
}

/** The `http_port` and `https_port` in use, or undefined when an import or the environment may set them. */
function listenerPorts(contexts: ContextResolver): ListenerPorts | undefined {
  const { statements } = contexts.document;
  const globals = statements.find((statement) => contexts.get(statement).role.kind === 'global-options');
  if ((globals?.block?.statements ?? statements).some((statement) => nameOf(statement) === 'import' || isParseTimePlaceholder(nameOf(statement)))) return undefined;
  const port = (option: string, fallback: string): string => globals?.block?.statements.find((statement) => nameOf(statement) === option)?.tokens[1]?.value ?? fallback;
  return { http: port('http_port', '80'), https: port('https_port', '443') };
}
