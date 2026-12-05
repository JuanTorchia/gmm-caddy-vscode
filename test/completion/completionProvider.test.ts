import { getCatalog } from '../../server/src/catalog/catalog';
import { provideCompletions } from '../../server/src/completion/completionProvider';
import { contextsOf, withCursor } from '../helpers/caddy';

const labels = (template: string): string[] => {
  const { text, line, character } = withCursor(template);
  const textBefore = text.split('\n')[line].slice(0, character);
  return provideCompletions(contextsOf(text), getCatalog(), { line, character }, textBefore).map((item) => String(item.label));
};

describe('completion', () => {
  it('offers directives in a site block', () => {
    const items = labels('example.com {\n\t|\n}');
    expect(items).toEqual(expect.arrayContaining(['reverse_proxy', 'file_server', 'tls', 'log', 'import', 'handle_errors']));
    expect(items).not.toContain('basicauth');
    expect(items).not.toContain('email');
  });

  it('offers only handler directives inside route blocks', () => {
    const items = labels('example.com {\n\thandle /api/* {\n\t\t|\n\t}\n}');
    expect(items).toContain('reverse_proxy');
    expect(items).not.toContain('tls');
    expect(items).not.toContain('copy_response');
    expect(labels('example.com {\n\treverse_proxy app {\n\t\thandle_response {\n\t\t\t|\n\t\t}\n\t}\n}')).toContain('copy_response');
  });

  it('offers global options in the global block', () => {
    const items = labels('{\n\t|\n}\n');
    expect(items).toEqual(expect.arrayContaining(['email', 'admin', 'servers', 'on_demand_tls']));
    expect(items).not.toContain('reverse_proxy');
  });

  it('offers subdirectives, including nested and inherited ones', () => {
    expect(labels('example.com {\n\treverse_proxy app {\n\t\t|\n\t}\n}')).toEqual(expect.arrayContaining(['lb_policy', 'header_up', 'transport', 'handle_response']));
    expect(labels('example.com {\n\ttls {\n\t\tclient_auth {\n\t\t\t|\n\t\t}\n\t}\n}')).toEqual(['mode', 'trust_pool', 'verifier']);
    expect(labels('example.com {\n\tphp_fastcgi php:9000 {\n\t\t|\n\t}\n}')).toEqual(expect.arrayContaining(['split', 'lb_policy']));
  });

  it('offers matchers in matcher sets and after @name', () => {
    expect(labels('example.com {\n\t@api {\n\t\t|\n\t}\n}')).toEqual(expect.arrayContaining(['path', 'header', 'not', 'expression']));
    expect(labels('example.com {\n\t@api |\n}')).toContain('path');
  });

  it('offers named matchers defined in enclosing blocks', () => {
    expect(labels('example.com {\n\t@api path /api/*\n\thandle {\n\t\t@inner method GET\n\t\treverse_proxy @|\n\t}\n}')).toEqual(['@inner', '@api']);
  });

  it('offers snippet names after import', () => {
    expect(labels('(security) {\n}\n(logging) {\n}\nexample.com {\n\timport |\n}')).toEqual(['security', 'logging']);
  });

  it('offers placeholders after {', () => {
    const items = labels('example.com {\n\trespond "{http.request.he|');
    expect(items).toContain('{http.request.header.*}');
    expect(items).not.toContain('{host}');
    expect(labels('example.com {\n\treverse_proxy {|')).toContain('{upstream_hostport}');
    expect(labels('example.com {\n\treverse_proxy {$|')).toEqual([]);
  });

  it('offers directives at the top of a single-site Caddyfile', () => {
    expect(labels('localhost\n\n|')).toContain('respond');
    expect(labels('example.com {\n}\n|')).toEqual([]);
  });
});
