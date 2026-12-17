import * as path from 'path';
import { Catalog } from '../catalog/catalog';
import { ContextResolver } from '../catalog/context';
import { CaddyDocument, nameOf, Statement, Token } from '../parser/ast';
import { parseCaddyfile } from '../parser/parser';
import { PathResolver } from '../navigation/pathResolver';
import { readReferencedFile } from '../navigation/workspaceFiles';

/** Bounds the work of nested imports, which can grow exponentially. */
const MAX_EXPANDED_STATEMENTS = 20_000;
const MAX_IMPORT_DEPTH = 20;

/** A statement after replacing every `import` with what it stands for, as Caddy does before reading the config. */
export interface ExpandedStatement {
  readonly values: readonly string[];
  readonly block?: readonly ExpandedStatement[];
  /** One token of the open document per value: the value itself, or the `import` that brings it in. */
  readonly anchors: readonly Token[];
  /** The imported file the statement comes from. */
  readonly file?: string;
  /** Stands for text that cannot be known here: a missing import or an environment variable. */
  readonly unresolved?: true;
}

export interface ExpandedConfig {
  readonly globalOptions: readonly ExpandedStatement[];
  /** Site blocks: their values are the addresses. */
  readonly sites: readonly ExpandedStatement[];
}

interface Snippet {
  readonly statements: readonly Statement[];
  readonly source: Source;
}

/** Where a run of statements was written. */
interface Source {
  readonly paths?: PathResolver;
  /** Undefined for the open document. */
  readonly file?: string;
}

/** What an enclosing `import` provides to the statements it brings in. */
interface Scope extends Source {
  readonly anchor?: Token;
  readonly args: readonly string[];
  readonly block?: readonly ExpandedStatement[];
  readonly imported: boolean;
  readonly depth: number;
}

/** Text replaced while parsing: `{$ENV}`, `{args[0]}`, `{block}`, `{blocks.name}`. */
export function isParseTimePlaceholder(value: string): boolean {
  return /\{(?:\$|args\b|blocks?\b)/.test(value);
}

/** Expands the snippets and files a config imports; undefined for fragments, whose enclosing site is unknown. */
export function expandConfig(contexts: ContextResolver, catalog: Catalog, paths?: PathResolver): ExpandedConfig | undefined {
  return contexts.shape === 'fragment' ? undefined : new Expander(catalog).expand(contexts, paths);
}

class Expander {
  private readonly snippets = new Map<string, Snippet>();
  private readonly globalOptions: ExpandedStatement[] = [];
  private readonly sites: ExpandedStatement[] = [];
  private readonly parsed = new Map<string, CaddyDocument | undefined>();
  private remaining = MAX_EXPANDED_STATEMENTS;

  constructor(private readonly catalog: Catalog) {}

  expand(contexts: ContextResolver, paths: PathResolver | undefined): ExpandedConfig {
    this.addTopLevel(contexts, { paths, args: [], imported: false, depth: 0 });
    return { globalOptions: this.globalOptions, sites: this.sites };
  }

  /** Adds statements in order: a snippet is only visible after its definition. */
  private addTopLevel(contexts: ContextResolver, scope: Scope): void {
    const { statements } = contexts.document;
    for (const [index, statement] of statements.entries()) {
      const { role } = contexts.get(statement);
      if (role.kind === 'snippet') {
        if (!this.snippets.has(role.name)) this.snippets.set(role.name, { statements: statement.block!.statements, source: scope });
      } else if (role.kind === 'global-options') {
        this.globalOptions.push(...this.expandAll(statement.block?.statements ?? [], scope));
      } else if (role.kind === 'site' || (role.kind === 'other' && statement.block)) {
        // `{$DOMAIN} { … }` has no role of its own, but with a block it is a site.
        const addresses = role.kind === 'site' ? role.addresses : statement.tokens;
        const body = contexts.shape === 'single-site' ? statements.slice(index + 1) : (statement.block?.statements ?? []);
        this.addSite({ ...statementHead(addresses, scope), block: this.expandAll(body, scope) });
        if (contexts.shape === 'single-site') return;
      } else if (role.kind === 'import') {
        this.importTopLevel(statement, scope);
      }
    }
  }

  private addSite(site: ExpandedStatement): void {
    if (site.values.length > 0) this.sites.push(site);
  }

  private importTopLevel(statement: Statement, scope: Scope): void {
    const target = this.resolveImport(statement, scope);
    if (!target) return;
    for (const { statements, scope: inner, document } of target) {
      const contexts = new ContextResolver(this.catalog, document ?? documentOf(statements));
      if (contexts.shape === 'config') this.addTopLevel(contexts, inner);
    }
  }

  private expandAll(statements: readonly Statement[], scope: Scope): ExpandedStatement[] {
    return statements.flatMap((statement) => this.expandStatement(statement, scope));
  }

  private expandStatement(statement: Statement, scope: Scope): ExpandedStatement[] {
    const head = statementHead(statement.tokens, scope);
    if (--this.remaining < 0) return [{ ...head, unresolved: true }];
    const name = nameOf(statement);
    if (name === 'import') {
      const target = this.resolveImport(statement, scope);
      return target ? target.flatMap(({ statements, scope: inner }) => this.expandAll(statements, inner)) : [{ ...head, unresolved: true }];
    }
    if (name === '{block}' && statement.tokens.length === 1 && scope.imported) return [...(scope.block ?? [])];
    if (isParseTimePlaceholder(head.values[0] ?? '')) return [{ ...head, unresolved: true }];
    return [statement.block ? { ...head, block: this.expandAll(statement.block.statements, scope) } : head];
  }

  /** The statements an `import` stands for, or undefined when they cannot be found. */
  private resolveImport(statement: Statement, scope: Scope): { statements: readonly Statement[]; scope: Scope; document?: CaddyDocument }[] | undefined {
    const [target, ...args] = statementHead(statement.tokens.slice(1), scope).values;
    if (target === undefined || scope.depth >= MAX_IMPORT_DEPTH || this.remaining <= 0) return undefined;
    const inner = {
      anchor: scope.anchor ?? statement.tokens[1],
      args,
      block: statement.block && this.expandAll(statement.block.statements, scope),
      imported: true,
      depth: scope.depth + 1,
    };
    const snippet = this.snippets.get(target);
    if (snippet) return [{ statements: snippet.statements, scope: { ...inner, paths: snippet.source.paths, file: snippet.source.file } }];
    if (isParseTimePlaceholder(target) || !scope.paths) return undefined;
    const files = scope.paths.resolve(target);
    if (files.length === 0) return undefined;
    const contents = [];
    for (const file of files) {
      const document = this.parse(file, scope.paths);
      if (!document) return undefined;
      contents.push({ statements: document.statements, document, scope: { ...inner, paths: scope.paths.forFile(file), file } });
    }
    return contents;
  }

  private parse(file: string, paths: PathResolver): CaddyDocument | undefined {
    const key = path.resolve(file);
    if (!this.parsed.has(key)) {
      const text = readReferencedFile(file, paths.workspaceRoots);
      this.parsed.set(key, text === undefined ? undefined : parseCaddyfile(text, file));
    }
    return this.parsed.get(key);
  }
}

function documentOf(statements: readonly Statement[]): CaddyDocument {
  return { uri: '', statements, comments: [], errors: [], heredocs: [], lineCount: 0 };
}

function statementHead(tokens: readonly Token[], scope: Scope): ExpandedStatement {
  return {
    values: tokens.map((token) => substituteArguments(token.value, scope)),
    anchors: tokens.map((token) => scope.anchor ?? token),
    ...(scope.file === undefined ? {} : { file: scope.file }),
  };
}

function substituteArguments(value: string, scope: Scope): string {
  if (!scope.imported) return value;
  return value.replace(/\{args(?:\[(\d+)\]|\.(\d+))\}/g, (placeholder, current?: string, legacy?: string) => scope.args[Number(current ?? legacy)] ?? placeholder);
}
