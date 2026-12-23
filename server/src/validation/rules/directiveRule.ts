import { Diagnostic, DiagnosticSeverity } from 'vscode-languageserver-types';
import { BlockContext } from '../../catalog/context';
import { isPluginDirective, isPluginGlobalOption, isPluginSubdirective } from '../../catalog/plugins';
import { nameOf, Statement } from '../../parser/ast';
import { walk } from '../../parser/parser';
import { suggestDirective } from '../directiveSuggestion';
import { Codes, diagnostic, Rule, RuleContext, withQuickFix } from './shared';

/**
 * Names in the wrong place, the way `caddy adapt` rejects them: global options in a
 * site, directives in the global options block, site-only directives (`tls`, `log`,
 * `bind`, `handle_errors`) inside `route`/`handle`, unknown subdirectives. Names
 * outside the standard distribution are warnings: they may come from a plugin.
 */
export const directiveRule: Rule = (context) => {
  const { document, contexts } = context;
  const diagnostics: Diagnostic[] = [];
  for (const statement of walk(document.statements)) {
    const classified = contexts.get(statement);
    const { role } = classified;
    const name = nameOf(statement);
    const range = statement.tokens[0]?.range;
    if (!range) continue;
    switch (role.kind) {
      case 'directive':
        diagnostics.push(...checkDirective(context, statement, classified.context));
        break;
      case 'global-option':
        if (role.info) break;
        if (context.catalog.directive(name)) {
          diagnostics.push(diagnostic(range, `"${name}" is a directive, not a global option: it belongs in a site block.`, Codes.notAllowedHere));
        } else if (!name.startsWith('@') && !isPluginGlobalOption(name) && reportUnknown(context, name)) {
          diagnostics.push(
            diagnostic(range, `Unknown global option "${name}". It is not part of Caddy ${context.catalog.caddyVersion}; ignore this if a plugin provides it.`, Codes.unknownGlobalOption, DiagnosticSeverity.Warning)
          );
        } else if (name.startsWith('@')) {
          diagnostics.push(diagnostic(range, 'Matchers cannot be defined in the global options block; define them in the site block that uses them.', Codes.notAllowedHere));
        }
        break;
      case 'subdirective': {
        if (role.info || classified.context.kind !== 'subdirectives') break;
        const { directive, owner } = classified.context;
        const nested = directive ? owner !== directive.name : context.catalog.globalOption(owner) === undefined;
        const accepted = directive ? context.catalog.accepted(directive) : context.catalog.globalOptionAccepts;
        if (accepted.has(name) || (nested && context.catalog.nestedAccepts.has(name)) || isPluginSubdirective(owner, name) || !reportUnknown(context, name)) break;
        diagnostics.push(
          diagnostic(range, `Unknown subdirective "${name}" in ${owner}. Caddy ${context.catalog.caddyVersion} would reject it unless a plugin adds it.`, Codes.unknownSubdirective, DiagnosticSeverity.Warning)
        );
        break;
      }
    }
  }
  return diagnostics;
};

function checkDirective(context: RuleContext, statement: Statement, where: BlockContext): Diagnostic[] {
  const name = nameOf(statement);
  const range = statement.tokens[0].range;
  const info = context.catalog.directive(name);
  if (!info) {
    const option = context.catalog.globalOption(name);
    if (option) {
      return [diagnostic(range, `"${name}" is a global option: move it to the global options block at the top of the Caddyfile ({ ${name} … }).`, Codes.notAllowedHere)];
    }
    if (isPluginDirective(name) || !reportUnknown(context, name)) return [];
    const suggestion = suggestDirective(name, context.catalog, where);
    const message = suggestion
      ? `Unknown directive "${name}". Did you mean "${suggestion}"? It is not part of Caddy ${context.catalog.caddyVersion}; ignore this if a plugin provides it.`
      : `Unknown directive "${name}". It is not part of Caddy ${context.catalog.caddyVersion}; ignore this if a plugin provides it.`;
    const unknown = diagnostic(range, message, Codes.unknownDirective, DiagnosticSeverity.Warning);
    return suggestion
      ? [withQuickFix(unknown, { title: `Replace with ${suggestion}`, range, newText: suggestion })]
      : [unknown];
  }
  const diagnostics: Diagnostic[] = [];
  if (info.deprecated) {
    diagnostics.push(
      withQuickFix(diagnostic(range, `"${name}" was renamed to "${info.deprecated}".`, Codes.deprecatedDirective, DiagnosticSeverity.Information), {
        title: `Rename to ${info.deprecated}`,
        range,
        newText: info.deprecated,
      })
    );
  }
  if ((where.kind === 'route' || where.kind === 'handle_response') && !info.ordered) {
    const owner = where.kind === 'route' ? where.owner : 'handle_response';
    diagnostics.push(diagnostic(range, `"${name}" is not an HTTP handler, so it cannot be used inside ${owner}; move it to the site block.`, Codes.notAllowedHere));
  }
  if (info.only && where.kind !== 'handle_response') {
    diagnostics.push(diagnostic(range, `"${name}" only works inside a handle_response block of reverse_proxy.`, Codes.notAllowedHere));
  }
  return diagnostics;
}

function reportUnknown({ options }: RuleContext, name: string): boolean {
  return options.unknownDirectives && !options.ignoredDirectives.includes(name);
}
