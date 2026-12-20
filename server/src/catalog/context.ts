import { CaddyDocument, nameOf, Statement, Token } from '../parser/ast';
import { BlockInfo, Catalog, DirectiveInfo, GlobalOptionInfo, MatcherInfo, SubdirectiveInfo } from './catalog';

/** What the statements of a block are expected to be. */
export type BlockContext =
  | { readonly kind: 'top' }
  | { readonly kind: 'global' }
  | { readonly kind: 'site' }
  /** `handle`, `route`, `handle_path`, `handle_errors` and named routes: ordered handler directives. */
  | { readonly kind: 'route'; readonly owner: string }
  /** Like `route`, plus `copy_response` and `copy_response_headers`. */
  | { readonly kind: 'handle_response' }
  | { readonly kind: 'subdirectives'; readonly block: BlockInfo; readonly directive?: DirectiveInfo; readonly owner: string }
  | { readonly kind: 'matchers' }
  /** Snippets and imported fragments whose host block is unknown: nothing is reported as unknown. */
  | { readonly kind: 'opaque' };

export type Role =
  | { readonly kind: 'global-options' }
  | { readonly kind: 'snippet'; readonly name: string }
  | { readonly kind: 'named-route'; readonly name: string }
  | { readonly kind: 'site'; readonly addresses: readonly Token[] }
  | { readonly kind: 'import' }
  | { readonly kind: 'directive'; readonly info?: DirectiveInfo }
  | { readonly kind: 'global-option'; readonly info?: GlobalOptionInfo }
  | { readonly kind: 'matcher-definition'; readonly name: string }
  | { readonly kind: 'response-matcher-definition'; readonly name: string }
  | { readonly kind: 'matcher'; readonly info?: MatcherInfo }
  | { readonly kind: 'subdirective'; readonly info?: SubdirectiveInfo }
  | { readonly kind: 'other' };

export interface Classified {
  readonly role: Role;
  /** The context the statement sits in. */
  readonly context: BlockContext;
  /** The context of its block, when it has one. */
  readonly inner?: BlockContext;
}

/** `config`: site blocks; `single-site`: one site without braces; `fragment`: an imported file of directives. */
export type DocumentShape = 'config' | 'single-site' | 'fragment';

const SNIPPET = /^\((.+)\)$/;
const NAMED_ROUTE = /^&\((.+)\)$/;

/**
 * Decides what every statement of a Caddyfile is (site, global option, directive,
 * subdirective, matcher, …) from where it sits, the way the Caddyfile adapter reads it.
 */
export class ContextResolver {
  readonly shape: DocumentShape;
  private readonly classified = new Map<Statement, Classified>();

  constructor(
    private readonly catalog: Catalog,
    readonly document: CaddyDocument
  ) {
    this.shape = this.detectShape();
    this.classifyTop();
  }

  get(statement: Statement): Classified {
    return this.classified.get(statement) ?? { role: { kind: 'other' }, context: { kind: 'opaque' } };
  }

  /** Top-level site statements, in order. */
  sites(): Statement[] {
    return this.document.statements.filter((s) => this.get(s).role.kind === 'site');
  }

  /** Caddy decides from the first site: without braces, the rest of the file is its body. */
  private detectShape(): DocumentShape {
    const first = this.firstSite();
    if (!first) return 'config';
    const name = nameOf(first);
    // Directives, matchers, options or subdirectives at the top: a file meant to be imported.
    if (this.isDirectiveName(name) || name.startsWith('@') || this.catalog.globalOption(name) || this.catalog.nestedAccepts.has(name)) return 'fragment';
    if (!first.block && !SNIPPET.test(nameOf(first)) && !NAMED_ROUTE.test(nameOf(first))) return 'single-site';
    return 'config';
  }

  /** The first top-level statement that is not the global options, an import, a snippet or a named route. */
  private firstSite(): Statement | undefined {
    return this.document.statements.find(
      (s) => s.tokens.length > 0 && nameOf(s) !== 'import' && !isEnvironmentOnly(s) && !(s.block && (SNIPPET.test(nameOf(s)) || NAMED_ROUTE.test(nameOf(s))))
    );
  }

  private isDirectiveName(name: string): boolean {
    return this.catalog.directive(name) !== undefined && name !== 'import';
  }

  private classifyTop(): void {
    const { statements } = this.document;
    const top: BlockContext = { kind: 'top' };
    if (this.shape === 'fragment') {
      this.classifyBlock(statements, this.mixedContext(statements));
      return;
    }
    if (this.shape === 'single-site') {
      const site = this.firstSite()!;
      const index = statements.indexOf(site);
      statements.slice(0, index).forEach((s) => this.classifyTopStatement(s));
      this.set(site, { kind: 'site', addresses: addressTokens(site.tokens) }, top);
      this.classifyBlock(statements.slice(index + 1), { kind: 'site' });
      return;
    }
    statements.forEach((s) => this.classifyTopStatement(s));
  }

  private classifyTopStatement(statement: Statement): void {
    const top: BlockContext = { kind: 'top' };
    const name = nameOf(statement);
    if (statement.tokens.length === 0) {
      this.set(statement, { kind: 'global-options' }, top, { kind: 'global' });
    } else if (name === 'import') {
      this.set(statement, { kind: 'import' }, top);
    } else if (isEnvironmentOnly(statement)) {
      this.set(statement, { kind: 'other' }, top, { kind: 'opaque' });
    } else if (statement.tokens.length === 1 && SNIPPET.test(name) && statement.block) {
      this.set(statement, { kind: 'snippet', name: SNIPPET.exec(name)![1] }, top, this.mixedContext(statement.block.statements));
    } else if (statement.tokens.length === 1 && NAMED_ROUTE.test(name) && statement.block) {
      this.set(statement, { kind: 'named-route', name: NAMED_ROUTE.exec(name)![1] }, top, { kind: 'route', owner: 'named route' });
    } else {
      this.set(statement, { kind: 'site', addresses: addressTokens(statement.tokens) }, top, { kind: 'site' });
    }
  }

  /**
   * A snippet or fragment holds directives (names that are directives, or unknown
   * names taken as plugin directives), global options, or something else such as
   * the subdirectives of a `reverse_proxy` block, which is never checked.
   */
  private mixedContext(statements: readonly Statement[]): BlockContext {
    const names = statements.filter((s) => s.tokens.length > 0 && nameOf(s) !== 'import' && !nameOf(s).startsWith('@') && !nameOf(s).includes('{')).map(nameOf);
    if (names.length > 0 && names.every((name) => this.catalog.globalOption(name))) return { kind: 'global' };
    const directive = (name: string): boolean => this.catalog.directive(name) !== undefined;
    const other = (name: string): boolean => this.catalog.globalOption(name) !== undefined || this.catalog.nestedAccepts.has(name);
    if (names.every((name) => directive(name) || !other(name)) && (names.length === 0 || names.some(directive))) return { kind: 'site' };
    return { kind: 'opaque' };
  }

  private set(statement: Statement, role: Role, context: BlockContext, inner?: BlockContext): void {
    this.classified.set(statement, { role, context, ...(statement.block && inner ? { inner } : {}) });
    if (statement.block && inner) this.classifyBlock(statement.block.statements, inner);
  }

  private classifyBlock(statements: readonly Statement[], context: BlockContext): void {
    for (const statement of statements) {
      const { role, inner } = this.classifyIn(statement, context);
      this.set(statement, role, context, inner ?? { kind: 'opaque' });
    }
  }

  private classifyIn(statement: Statement, context: BlockContext): { role: Role; inner?: BlockContext } {
    const name = nameOf(statement);
    if (statement.tokens.length === 0) return { role: { kind: 'other' } };
    if (name === 'import') return { role: { kind: 'import' } };
    // `{blocks.name}`, `{args[0]}`, `{$ENV}`: replaced before Caddy reads the block.
    if (name.includes('{')) return { role: { kind: 'other' } };
    switch (context.kind) {
      case 'site':
      case 'route':
      case 'handle_response':
        return this.classifyHandler(statement, name);
      case 'global': {
        const info = this.catalog.globalOption(name);
        return { role: { kind: 'global-option', info }, inner: info?.block?.kind === 'keys' ? { kind: 'subdirectives', block: info.block, owner: name } : undefined };
      }
      case 'subdirectives':
        return this.classifySubdirective(name, context);
      case 'matchers': {
        const info = this.catalog.matcher(name);
        // `not { … }` negates a block of matchers; in `not file { … }` the block belongs to `file`.
        return { role: { kind: 'matcher', info }, inner: name === 'not' && statement.tokens.length === 1 ? { kind: 'matchers' } : undefined };
      }
      default:
        return { role: { kind: 'other' } };
    }
  }

  private classifyHandler(statement: Statement, name: string): { role: Role; inner?: BlockContext } {
    // `@name url_pattern /x { options }`: the block belongs to the matcher.
    if (name.startsWith('@')) return { role: { kind: 'matcher-definition', name }, inner: statement.tokens.length > 1 ? undefined : { kind: 'matchers' } };
    const info = this.catalog.directive(name);
    return { role: { kind: 'directive', info }, inner: info ? innerOfDirective(info) : undefined };
  }

  private classifySubdirective(name: string, context: Extract<BlockContext, { kind: 'subdirectives' }>): { role: Role; inner?: BlockContext } {
    const subdirectives = this.catalog.subdirectives(context.block);
    if (name.startsWith('@') && subdirectives.some((s) => s.name === '@')) return { role: { kind: 'response-matcher-definition', name } };
    const info = subdirectives.find((s) => s.name === name);
    if (!info) return { role: { kind: 'subdirective' } };
    const block = info.block;
    let inner: BlockContext | undefined;
    if (block?.kind === 'keys') inner = { kind: 'subdirectives', block, directive: context.directive, owner: name };
    else if (block?.kind === 'directives') inner = name === 'handle_response' ? { kind: 'handle_response' } : { kind: 'route', owner: name };
    return { role: { kind: 'subdirective', info }, inner };
  }
}

function innerOfDirective(info: DirectiveInfo): BlockContext | undefined {
  const block = info.block;
  if (block?.kind === 'directives') return { kind: 'route', owner: info.name };
  if (block?.kind === 'keys') return { kind: 'subdirectives', block, directive: info, owner: info.name };
  return undefined;
}

/**
 * A line made only of `{$ENV}` placeholders, replaced by arbitrary Caddyfile text at parse time.
 * With a block (`{$SERVER_NAME:localhost} { … }`) it is a site whose address comes from the environment.
 */
function isEnvironmentOnly(statement: Statement): boolean {
  return !statement.block && statement.tokens.length > 0 && statement.tokens.every((t) => /^\{\$[^}]*\}$/.test(t.value));
}

/** Site address tokens without the commas that separate them. */
export function addressTokens(tokens: readonly Token[]): Token[] {
  return tokens
    .map((token) => (token.quote === undefined && token.value.endsWith(',') ? { ...token, value: token.value.slice(0, -1) } : token))
    .filter((token) => token.value !== '');
}
