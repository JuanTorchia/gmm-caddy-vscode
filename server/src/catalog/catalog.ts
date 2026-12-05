import catalogJson from '../data/caddy.json';

/**
 * What a block may contain, as documented:
 * - `keys`: the listed subdirectives (plus those the Caddy source accepts),
 * - `directives`: HTTP handler directives, like `handle` and `route`,
 * - `open`: anything (user names, module options), never checked.
 */
export interface BlockInfo {
  readonly kind: 'keys' | 'directives' | 'open';
  readonly subdirectives?: readonly SubdirectiveInfo[];
  /** `php_fastcgi` also takes every `reverse_proxy` subdirective. */
  readonly inherits?: string;
}

export interface SubdirectiveInfo {
  readonly name: string;
  readonly syntax: string;
  readonly description?: string;
  readonly block?: BlockInfo;
}

interface DocumentedEntry {
  readonly name: string;
  readonly summary: string;
  readonly syntax: string;
  readonly url: string;
  readonly description: string;
}

export interface DirectiveInfo extends DocumentedEntry {
  /** Accepts a matcher token as its first argument. */
  readonly matcher: boolean;
  /** In Caddy's directive order, so it may be used inside `route`, `handle`, … */
  readonly ordered: boolean;
  readonly block?: BlockInfo;
  /** Every subdirective name the Caddy source parses for this directive. */
  readonly accepts: readonly string[];
  /** Renamed: the current name. */
  readonly deprecated?: string;
  /** Only valid inside this subdirective (`copy_response` in `handle_response`). */
  readonly only?: string;
}

export interface GlobalOptionInfo extends DocumentedEntry {
  readonly block?: BlockInfo;
}

export type MatcherInfo = DocumentedEntry;

export interface PlaceholderInfo {
  /** Without braces; may end in `*`. */
  readonly name: string;
  readonly description: string;
  readonly scope: 'global' | 'http' | 'shorthand';
  /** For Caddyfile shorthands: the placeholder it stands for. */
  readonly expands?: string;
}

interface CatalogJson {
  readonly source: { readonly caddy: string; readonly website: string };
  readonly order: readonly string[];
  readonly directives: readonly DirectiveInfo[];
  readonly globalOptions: readonly GlobalOptionInfo[];
  readonly globalOptionAccepts: readonly string[];
  readonly nestedAccepts: readonly string[];
  readonly matchers: readonly MatcherInfo[];
  readonly placeholders: readonly PlaceholderInfo[];
}

/** Read-only index over the catalog generated from the Caddy docs and source. */
export class Catalog {
  private readonly directiveMap: ReadonlyMap<string, DirectiveInfo>;
  private readonly optionMap: ReadonlyMap<string, GlobalOptionInfo>;
  private readonly matcherMap: ReadonlyMap<string, MatcherInfo>;
  readonly globalOptionAccepts: ReadonlySet<string>;
  /**
   * Every subdirective name any Caddyfile parser of the release accepts. Nested
   * blocks (`client_auth` in `tls`, `transport http`) are parsed by other modules,
   * so their names are checked against this list.
   */
  readonly nestedAccepts: ReadonlySet<string>;
  readonly placeholders: readonly PlaceholderInfo[];
  readonly caddyVersion: string;

  constructor(json: CatalogJson) {
    this.directiveMap = new Map(json.directives.map((d) => [d.name, d]));
    this.optionMap = new Map(json.globalOptions.map((o) => [o.name, o]));
    this.matcherMap = new Map(json.matchers.map((m) => [m.name, m]));
    this.globalOptionAccepts = new Set(json.globalOptionAccepts);
    this.nestedAccepts = new Set(json.nestedAccepts);
    this.placeholders = json.placeholders;
    this.caddyVersion = json.source.caddy;
  }

  directive(name: string): DirectiveInfo | undefined {
    return this.directiveMap.get(name);
  }

  globalOption(name: string): GlobalOptionInfo | undefined {
    return this.optionMap.get(name);
  }

  matcher(name: string): MatcherInfo | undefined {
    return this.matcherMap.get(name);
  }

  directives(): readonly DirectiveInfo[] {
    return [...this.directiveMap.values()];
  }

  globalOptions(): readonly GlobalOptionInfo[] {
    return [...this.optionMap.values()];
  }

  matchers(): readonly MatcherInfo[] {
    return [...this.matcherMap.values()];
  }

  /** Subdirectives of a block, with those inherited from another directive (`php_fastcgi` → `reverse_proxy`). */
  subdirectives(block: BlockInfo | undefined): readonly SubdirectiveInfo[] {
    if (!block) return [];
    const own = block.subdirectives ?? [];
    const inherited = block.inherits ? (this.directive(block.inherits)?.block?.subdirectives ?? []) : [];
    return [...own, ...inherited.filter((sub) => !own.some((o) => o.name === sub.name))];
  }

  /** Subdirective names a directive's parser accepts, including an inherited directive's. */
  accepted(directive: DirectiveInfo): ReadonlySet<string> {
    const inherits = directive.block?.inherits ? this.directive(directive.block.inherits) : undefined;
    return new Set([...directive.accepts, ...(inherits?.accepts ?? [])]);
  }

  /** Documentation for a placeholder name (without braces), matching `*` wildcards. */
  placeholder(name: string): PlaceholderInfo | undefined {
    const exact = this.placeholders.find((p) => p.name === name);
    if (exact) return exact;
    return this.placeholders
      .filter((p) => p.name.endsWith('.*') && name.startsWith(p.name.slice(0, -1)) && name.length > p.name.length - 1)
      .sort((a, b) => b.name.length - a.name.length)[0];
  }
}

let shared: Catalog | undefined;

/** The catalog bundled with the extension, built once on first use. */
export function getCatalog(): Catalog {
  shared ??= new Catalog(catalogJson as unknown as CatalogJson);
  return shared;
}
