import { getCatalog } from '../../server/src/catalog/catalog';
import catalogJson from '../../server/src/data/caddy.json';

const catalog = getCatalog();

describe('catalog', () => {
  it('holds every standard directive, global option, matcher and placeholder', () => {
    expect(catalog.caddyVersion).toMatch(/^v2\.\d+\.\d+$/);
    expect(catalog.directives().length).toBeGreaterThanOrEqual(45);
    expect(catalog.globalOptions().length).toBeGreaterThanOrEqual(40);
    expect(catalog.matchers().map((m) => m.name)).toEqual(expect.arrayContaining(['path', 'header', 'not', 'expression', 'remote_ip', 'client_ip']));
    expect(catalog.placeholders.length).toBeGreaterThan(100);
  });

  it('knows which directives may be used inside route blocks', () => {
    expect(catalog.directive('reverse_proxy')).toMatchObject({ ordered: true, matcher: true });
    for (const name of ['tls', 'bind', 'log', 'handle_errors']) expect(catalog.directive(name)?.ordered).toBe(false);
    expect(catalog.directive('handle')?.block?.kind).toBe('directives');
  });

  it('documents every directive with a summary, syntax and caddyserver.com link', () => {
    for (const directive of catalog.directives()) {
      expect(directive.url).toMatch(/^https:\/\/caddyserver\.com\/docs\//);
      expect(directive.syntax.length).toBeGreaterThan(0);
      expect(directive.summary.length).toBeGreaterThan(0);
    }
  });

  it('keeps renamed directives with a pointer to the new name', () => {
    expect(catalog.directive('basicauth')?.deprecated).toBe('basic_auth');
    expect(catalog.directive('skip_log')?.deprecated).toBe('log_skip');
  });

  it('merges subdirectives inherited from reverse_proxy', () => {
    const php = catalog.directive('php_fastcgi')!;
    const names = catalog.subdirectives(php.block).map((s) => s.name);
    expect(names).toEqual(expect.arrayContaining(['split', 'env', 'lb_policy', 'transport']));
    expect(catalog.accepted(php).has('health_uri')).toBe(true);
    expect(catalog.subdirectives(undefined)).toEqual([]);
  });

  it('looks up placeholders with wildcards, most specific first', () => {
    expect(catalog.placeholder('http.request.host')?.description).toContain('Host header');
    expect(catalog.placeholder('http.request.header.X-Id')?.name).toBe('http.request.header.*');
    expect(catalog.placeholder('http.request.uri.path.file')?.name).toBe('http.request.uri.path.file');
    expect(catalog.placeholder('nope')).toBeUndefined();
  });

  it('records the pinned sources', () => {
    expect(catalogJson.source.website).toMatch(/^[0-9a-f]{40}$/);
  });
});
