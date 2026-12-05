import { Diagnostic, DiagnosticSeverity } from 'vscode-languageserver-types';
import { nameOf, Statement, Token } from '../../parser/ast';
import { walk } from '../../parser/parser';
import { Codes, diagnostic, Rule, RuleContext } from './shared';

/**
 * Named matchers: their definitions (`@name matcher args` or `@name { … }`), the
 * matcher names they use, duplicates in one block, and `@name` tokens that refer
 * to a matcher no enclosing block defines.
 */
export const matcherRule: Rule = (context) => {
  const { document, contexts } = context;
  const diagnostics: Diagnostic[] = [];
  const seen = new Map<Statement | undefined, Set<string>>();
  for (const statement of walk(document.statements)) {
    const { role } = contexts.get(statement);
    if (role.kind === 'matcher-definition') {
      diagnostics.push(...checkDefinition(context, statement));
      const names = seen.get(statement.parent) ?? new Set<string>();
      if (names.has(role.name)) diagnostics.push(diagnostic(statement.tokens[0].range, `Matcher ${role.name} is defined more than once in this block.`, Codes.duplicateMatcher));
      names.add(role.name);
      seen.set(statement.parent, names);
    } else if (role.kind === 'matcher') {
      if (!role.info) diagnostics.push(...unknownMatcher(context, statement.tokens[0]));
      if (nameOf(statement) === 'not' && !statement.block && statement.tokens[1]) diagnostics.push(...matcherName(context, statement.tokens[1]));
    } else if (role.kind === 'directive' && role.info?.matcher) {
      const first = statement.tokens[1];
      if (first?.quote === undefined && first?.value.startsWith('@')) diagnostics.push(...checkReference(context, statement, first));
    }
  }
  return diagnostics;
};

function checkDefinition(context: RuleContext, statement: Statement): Diagnostic[] {
  const [name, first, ...rest] = statement.tokens;
  if (name.value === '@') return [diagnostic(name.range, 'A matcher needs a name: @name.', Codes.matcherSyntax)];
  if (statement.block && !first) return [];
  if (!first) return [diagnostic(name.range, `Matcher ${name.value} has no condition: add one (${name.value} path /api/*) or a block.`, Codes.matcherSyntax)];
  // `@name "expression"`: a quoted CEL expression on its own.
  if (first.quote !== undefined && first.quote !== 'heredoc' && rest.length === 0) return [];
  return matcherName(context, first);
}

function matcherName(context: RuleContext, token: Token): Diagnostic[] {
  if (token.quote !== undefined || context.catalog.matcher(token.value)) return [];
  if (token.value.startsWith('/') || token.value === '*') {
    return [diagnostic(token.range, `"${token.value}" is a path, not a matcher name: write "path ${token.value}".`, Codes.matcherSyntax)];
  }
  return unknownMatcher(context, token);
}

function unknownMatcher({ catalog, options }: RuleContext, token: Token): Diagnostic[] {
  if (!options.unknownDirectives || options.ignoredDirectives.includes(token.value) || token.value === 'import') return [];
  return [
    diagnostic(
      token.range,
      `Unknown matcher "${token.value}". Caddy ${catalog.caddyVersion} has ${catalog.matchers().map((m) => m.name).join(', ')}; ignore this if a plugin provides it.`,
      Codes.unknownMatcher,
      DiagnosticSeverity.Warning
    ),
  ];
}

/**
 * Definitions are visible in their block and every block nested in it. Snippets and
 * imports may define matchers this file cannot see, so sites that import anything
 * are not checked.
 */
function checkReference(context: RuleContext, statement: Statement, reference: Token): Diagnostic[] {
  const { contexts, document } = context;
  if (contexts.shape === 'fragment') return [];
  let root: Statement | undefined = statement;
  while (root?.parent) root = root.parent;
  const rootRole = root ? contexts.get(root).role.kind : undefined;
  const scope = contexts.shape === 'single-site' ? document.statements : root?.block?.statements;
  if (!scope || (contexts.shape === 'config' && rootRole !== 'site' && rootRole !== 'named-route')) return [];
  if ([...walk(scope)].some((s) => contexts.get(s).role.kind === 'import')) return [];
  for (let block: Statement | undefined = statement.parent; ; block = block.parent) {
    const statements = block ? (block.block?.statements ?? []) : document.statements;
    if (statements.some((s) => contexts.get(s).role.kind === 'matcher-definition' && nameOf(s) === reference.value)) return [];
    if (!block || (block === root && contexts.shape === 'config')) break;
  }
  return [diagnostic(reference.range, `Matcher ${reference.value} is not defined in this site. Define it with ${reference.value} { … } in the same block or an enclosing one.`, Codes.undefinedMatcher)];
}
