import * as path from 'path';
import { Diagnostic, DiagnosticSeverity } from 'vscode-languageserver-types';
import { Catalog } from '../../catalog/catalog';
import { ContextResolver } from '../../catalog/context';
import { nameOf } from '../../parser/ast';
import { parseCaddyfile, walk } from '../../parser/parser';
import { PathResolver } from '../../navigation/pathResolver';
import { readReferencedFile } from '../../navigation/workspaceFiles';
import { importTarget, looksLikeFile } from '../references';
import { Codes, diagnostic, isDynamic, Rule } from './shared';

/** Bounds for following imports and for the search of files that import this one. */
const MAX_IMPORTED_FILES = 200;
const MAX_WORKSPACE_ENTRIES = 5000;

/**
 * Snippets and named routes visible from a file: its own, those of the files it imports
 * and, for a file imported by others, those of its importers (and theirs).
 */
class Definitions {
  readonly snippets = new Set<string>();
  readonly routes = new Set<string>();
  /** False when an imported file could not be read, so names may be defined there. */
  complete = true;
  private readonly visited = new Set<string>();

  constructor(private readonly catalog: Catalog) {}

  /** Adds the definitions of a document and, recursively, of the files it imports. */
  addDocument(resolver: ContextResolver, paths: PathResolver | undefined, file?: string): void {
    if (file) this.visited.add(path.resolve(file));
    for (const statement of resolver.document.statements) {
      const { role } = resolver.get(statement);
      if (role.kind === 'snippet') this.snippets.add(role.name);
      if (role.kind === 'named-route') this.routes.add(role.name);
    }
    for (const target of importTargets(resolver)) {
      if (this.snippets.has(target)) continue;
      if (isDynamic(target) || !paths) {
        this.complete = false;
        continue;
      }
      const files = paths.resolve(target);
      if (files.length === 0 && looksLikeFile(target)) this.complete = false;
      for (const imported of files) this.addFile(imported, paths);
    }
  }

  /** Adds a file of the workspace, unless it was already added. */
  addFile(file: string, paths: PathResolver): void {
    if (this.visited.has(path.resolve(file))) return;
    if (this.visited.size >= MAX_IMPORTED_FILES) {
      this.complete = false;
      return;
    }
    const resolver = parseFile(file, paths, this.catalog);
    if (!resolver) {
      this.complete = false;
      return;
    }
    this.addDocument(resolver, paths.forFile(file), file);
  }
}

function importTargets(resolver: ContextResolver): string[] {
  return [...walk(resolver.document.statements)].map((s) => importTarget(s, resolver)?.value).filter((t): t is string => t !== undefined);
}

function parseFile(file: string, paths: PathResolver, catalog: Catalog): ContextResolver | undefined {
  const text = readReferencedFile(file, paths.workspaceRoots);
  return text === undefined ? undefined : new ContextResolver(catalog, parseCaddyfile(text, file));
}

/**
 * The workspace files that import `file`, directly or through other imported files.
 * Caddy expands an `import` in place, so the snippets of an importer are visible in the files it imports.
 */
function importersOf(file: string, paths: PathResolver, catalog: Catalog): string[] {
  const imports = new Map<string, string[]>();
  for (const candidate of paths.workspaceConfigFiles(MAX_WORKSPACE_ENTRIES)) {
    const text = readReferencedFile(candidate, paths.workspaceRoots);
    if (text === undefined || !text.includes('import')) continue;
    const resolver = new ContextResolver(catalog, parseCaddyfile(text, candidate));
    const candidatePaths = paths.forFile(candidate);
    const targets = importTargets(resolver).filter((t) => !isDynamic(t));
    imports.set(path.resolve(candidate), targets.flatMap((t) => candidatePaths.resolve(t)).map((f) => path.resolve(f)));
  }
  const importers = new Set<string>();
  const pending = [path.resolve(file)];
  while (pending.length > 0) {
    const imported = pending.pop()!;
    for (const [candidate, targets] of imports) {
      if (importers.has(candidate) || candidate === path.resolve(file) || !targets.includes(imported)) continue;
      importers.add(candidate);
      pending.push(candidate);
    }
  }
  return [...importers];
}

/**
 * `import` targets and `invoke` names: snippets and named routes defined in this
 * file or in the files it imports, and imported files that do not exist locally.
 */
export const importRule: Rule = (context) => {
  const { document, contexts, options, paths } = context;
  if (contexts.shape === 'fragment') return [];
  const definitions = new Definitions(context.catalog);
  definitions.addDocument(contexts, paths, paths?.documentPath);
  let importersAdded = false;
  /** Looks in the importers only for names this file does not define, since that walks the workspace. */
  const defined = (names: Set<string>, name: string): boolean => {
    if (names.has(name) || !paths || importersAdded) return names.has(name);
    importersAdded = true;
    for (const importer of importersOf(paths.documentPath, paths, context.catalog)) definitions.addFile(importer, paths);
    return names.has(name);
  };
  const diagnostics: Diagnostic[] = [];
  for (const statement of walk(document.statements)) {
    const target = importTarget(statement, contexts);
    if (target) {
      if (isDynamic(target.value) || definitions.snippets.has(target.value)) continue;
      const files = paths?.resolve(target.value) ?? [];
      if (files.length > 0 || target.value.includes('*')) continue;
      if (!looksLikeFile(target.value)) {
        if (paths && !defined(definitions.snippets, target.value) && definitions.complete) {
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
    if (role.kind === 'directive' && nameOf(statement) === 'invoke') {
      const name = statement.tokens.slice(1).find((t) => !t.value.startsWith('@') && t.value !== '*' && !t.value.startsWith('/'));
      if (name && !isDynamic(name.value) && !defined(definitions.routes, name.value) && definitions.complete) {
        diagnostics.push(diagnostic(name.range, `Named route "${name.value}" is not defined. Define it at the top level with &(${name.value}) { … }.`, Codes.undefinedNamedRoute));
      }
    }
  }
  return diagnostics;
};
