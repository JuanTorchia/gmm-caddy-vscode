import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { pathToFileURL } from 'url';
import { getCatalog } from '../../server/src/catalog/catalog';
import { ContextResolver } from '../../server/src/catalog/context';
import { provideDefinition } from '../../server/src/navigation/definitionProvider';
import { provideDocumentLinks } from '../../server/src/navigation/documentLinkProvider';
import { createPathResolver, globToRegExp, nodeFileSystem, PathResolver, uriToPath } from '../../server/src/navigation/pathResolver';
import { parseCaddyfile } from '../../server/src/parser/parser';
import { fixturePath, lint, NOW, readFixture } from '../helpers/lint';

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

// Permissions do not restrict root, and Windows ignores the mode bits chmod sets.
const permissionsApply = process.platform !== 'win32' && process.getuid?.() !== 0;

(permissionsApply ? describe : describe.skip)('paths below a directory without permissions', () => {
  let dir: string;
  let locked: string;
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'caddy-locked-'));
    locked = path.join(dir, 'private');
    fs.mkdirSync(locked);
    fs.chmodSync(locked, 0o000);
  });
  afterAll(() => {
    fs.chmodSync(locked, 0o700);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('are treated as missing instead of throwing', () => {
    expect(nodeFileSystem.isFile(path.join(locked, 'site.key'))).toBe(false);
    expect(nodeFileSystem.isDirectory(path.join(locked, 'sites'))).toBe(false);
    expect(new PathResolver(path.join(dir, 'Caddyfile'), [dir]).resolve(`${locked}/sites/*.caddy`)).toEqual([]);
  });

  it('do not stop validation of the Caddyfile that references them', () => {
    const text = `import ${locked}/sites/app.caddy\n\nexample.com {\n\ttls ${locked}/site.crt ${locked}/site.key\n}\n`;
    expect(lint(text, {}, path.join(dir, 'Caddyfile'), NOW, [dir]).map((d) => String(d.code))).toEqual(['missing-import', 'missing-certificate', 'missing-certificate']);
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
