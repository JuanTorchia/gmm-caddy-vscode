import { Diagnostic, DiagnosticSeverity } from 'vscode-languageserver-types';
import { ContextResolver } from '../../catalog/context';
import { nameOf } from '../../parser/ast';
import { parseCaddyfile, walk } from '../../parser/parser';
import { readReferencedFile } from '../../navigation/workspaceFiles';
import { importTarget, looksLikeFile } from '../references';
import { Codes, diagnostic, isDynamic, Rule, RuleContext } from './shared';

interface Definitions {
  readonly snippets: Set<string>;
  readonly routes: Set<string>;
  /** False when an imported file could not be read, so names may be defined there. */
  readonly complete: boolean;
}

/**
 * `import` targets and `invoke` names: snippets and named routes defined in this
 * file or in the files it imports, and imported files that do not exist locally.
 */
export const importRule: Rule = (context) => {
  const { document, contexts, options, paths } = context;
  if (contexts.shape === 'fragment') return [];
  const definitions = collectDefinitions(context);
  const diagnostics: Diagnostic[] = [];
  for (const statement of walk(document.statements)) {
    const target = importTarget(statement, contexts);
    if (target) {
      if (isDynamic(target.value) || definitions.snippets.has(target.value)) continue;
      const files = paths?.resolve(target.value) ?? [];
      if (files.length > 0 || target.value.includes('*')) continue;
      if (!looksLikeFile(target.value)) {
        if (definitions.complete && paths) {
          diagnostics.push(diagnostic(target.range, `No snippet named "${target.value}" is defined, and there is no file "${target.value}" next to this Caddyfile.`, Codes.undefinedSnippet, DiagnosticSeverity.Warning));
        }
        continue;
      }
      if (options.missingFiles && paths) {
        diagnostics.push(
          diagnostic(target.range, `File not found: ${target.value}. Searched next to this file and in the workspace. Turn off "caddy.validate.missingFiles" if it exists only on the server.`, Codes.missingImport, DiagnosticSeverity.Information)
        );
      }
      continue;
    }
    const { role } = contexts.get(statement);
    if (role.kind === 'directive' && nameOf(statement) === 'invoke' && definitions.complete) {
      const name = statement.tokens.slice(1).find((t) => !t.value.startsWith('@') && t.value !== '*' && !t.value.startsWith('/'));
      if (name && !isDynamic(name.value) && !definitions.routes.has(name.value)) {
        diagnostics.push(diagnostic(name.range, `Named route "${name.value}" is not defined. Define it at the top level with &(${name.value}) { … }.`, Codes.undefinedNamedRoute));
      }
    }
  }
  return diagnostics;
};

function collectDefinitions({ document, contexts, catalog, paths }: RuleContext): Definitions {
  const snippets = new Set<string>();
  const routes = new Set<string>();
  let complete = true;
  const add = (resolver: ContextResolver): void => {
    for (const statement of resolver.document.statements) {
      const { role } = resolver.get(statement);
      if (role.kind === 'snippet') snippets.add(role.name);
      if (role.kind === 'named-route') routes.add(role.name);
    }
  };
  add(contexts);
  for (const statement of walk(document.statements)) {
    const target = importTarget(statement, contexts);
    if (!target || snippets.has(target.value)) continue;
    if (isDynamic(target.value) || !paths) {
      complete = false;
      continue;
    }
    const files = paths.resolve(target.value);
    if (files.length === 0 && looksLikeFile(target.value)) complete = false;
    for (const file of files) {
      const text = readReferencedFile(file, paths.workspaceRoots);
      if (text === undefined) {
        complete = false;
        continue;
      }
      const imported = new ContextResolver(catalog, parseCaddyfile(text, file));
      add(imported);
      if ([...walk(imported.document.statements)].some((s) => imported.get(s).role.kind === 'import')) complete = false;
    }
  }
  return { snippets, routes, complete };
}
