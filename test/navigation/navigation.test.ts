import * as path from 'path';
import { pathToFileURL } from 'url';
import { getCatalog } from '../../server/src/catalog/catalog';
import { ContextResolver } from '../../server/src/catalog/context';
import { provideDefinition } from '../../server/src/navigation/definitionProvider';
import { provideDocumentLinks } from '../../server/src/navigation/documentLinkProvider';
import { createPathResolver, globToRegExp, PathResolver, uriToPath } from '../../server/src/navigation/pathResolver';
import { parseCaddyfile } from '../../server/src/parser/parser';
import { fixturePath, readFixture } from '../helpers/lint';

const WS = fixturePath('workspace');
const CADDY = path.join(WS, 'etc/caddy');
const CADDYFILE = path.join(CADDY, 'Caddyfile');
const rel = (file: string): string => path.relative(WS, file).split(path.sep).join('/');
const contexts = (): ContextResolver => new ContextResolver(getCatalog(), parseCaddyfile(readFixture('workspace/etc/caddy/Caddyfile'), pathToFileURL(CADDYFILE).toString()));

describe('path resolution', () => {
  const resolver = new PathResolver(CADDYFILE, [WS]);

  it('resolves paths and globs next to the Caddyfile', () => {
    expect(resolver.prefixDirectory()).toBe(CADDY);
    expect(resolver.resolve('snippets/*.caddy').map(rel)).toEqual(['etc/caddy/snippets/security.caddy']);
    expect(resolver.resolve('sites/app.caddy').map(rel)).toEqual(['etc/caddy/sites/app.caddy']);
    expect(resolver.resolve('missing/*.caddy')).toEqual([]);
  });

  it('maps absolute production paths into the workspace', () => {
    expect(resolver.resolve('/etc/caddy/certs/example.pem').map(rel)).toEqual(['etc/caddy/certs/example.pem']);
    const nested = new PathResolver(path.join(CADDY, 'sites/app.caddy'), [WS]);
    expect(nested.resolve('../certs/example.pem').map(rel)).toEqual(['etc/caddy/certs/example.pem']);
  });

  it('converts URIs and globs', () => {
    expect(uriToPath('untitled:Caddyfile')).toBeUndefined();
    expect(createPathResolver('untitled:Caddyfile', [WS])).toBeUndefined();
    expect(globToRegExp('*.caddy').test('a.caddy')).toBe(true);
    expect(globToRegExp('[!a]*').test('b')).toBe(true);
  });
});

describe('definition', () => {
  const definitionAt = (line: number, character: number): string[] =>
    provideDefinition(contexts(), { line, character }, new PathResolver(CADDYFILE, [WS])).map((l) => `${rel(uriToPath(l.uri)!)}:${l.range.start.line}`);

  it('jumps to local snippets, imported files and named routes', () => {
    expect(definitionAt(12, 10)).toEqual(['etc/caddy/Caddyfile:3']);
    expect(definitionAt(0, 10)).toEqual(['etc/caddy/snippets/security.caddy:0']);
    expect(definitionAt(17, 10)).toEqual(['etc/caddy/Caddyfile:7']);
  });

  it('jumps to named matchers and certificate files', () => {
    expect(definitionAt(16, 10)).toEqual(['etc/caddy/Caddyfile:15']);
    expect(definitionAt(14, 8)).toEqual(['etc/caddy/certs/example.pem:0']);
    expect(definitionAt(14, 1)).toEqual([]);
  });
});

describe('document links', () => {
  it('links imported files and certificates, not globs or missing files', () => {
    const links = provideDocumentLinks(contexts(), new PathResolver(CADDYFILE, [WS]));
    expect(links.map((l) => `${l.range.start.line}:${rel(uriToPath(l.target!)!)}`)).toEqual(['14:etc/caddy/certs/example.pem']);
    expect(provideDocumentLinks(contexts(), undefined)).toEqual([]);
  });
});
