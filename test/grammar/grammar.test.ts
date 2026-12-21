import * as fs from 'fs';
import * as path from 'path';
import { tokenize, type Token } from '../helpers/tokenize';

const ROOT = path.resolve(__dirname, '../..');
const grammar = JSON.parse(fs.readFileSync(path.join(ROOT, 'syntaxes/caddyfile.tmLanguage.json'), 'utf8'));
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

function collect(node: unknown, key: string, out: string[] = []): string[] {
  if (Array.isArray(node)) node.forEach((child) => collect(child, key, out));
  else if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      if (k === key && typeof v === 'string') out.push(v);
      else collect(v, key, out);
    }
  }
  return out;
}

describe('TextMate grammar', () => {
  it('is registered for the caddyfile language', () => {
    expect(grammar.scopeName).toBe('source.caddyfile');
    expect(manifest.contributes.grammars[0]).toMatchObject({ language: 'caddyfile', scopeName: 'source.caddyfile' });
  });

  it('only includes repository rules that exist', () => {
    const keys = new Set(Object.keys(grammar.repository));
    for (const include of collect(grammar, 'include')) {
      if (include.startsWith('#')) expect(keys).toContain(include.slice(1));
    }
  });

  it('compiles every pattern as a JavaScript regular expression', () => {
    const patterns = [...collect(grammar, 'match'), ...collect(grammar, 'begin'), ...collect(grammar, 'end')];
    expect(patterns.length).toBeGreaterThan(10);
    for (const pattern of patterns) expect(() => new RegExp(pattern)).not.toThrow();
  });

  it('highlights directives, sites, snippets, matchers, placeholders, strings, heredocs and comments', () => {
    const scopes = collect(grammar, 'name');
    for (const scope of [
      'keyword.other.directive.caddyfile',
      'entity.name.section.site.caddyfile',
      'entity.name.function.snippet.caddyfile',
      'entity.name.tag.matcher.caddyfile',
      'variable.other.placeholder.caddyfile',
      'variable.other.environment.caddyfile',
      'string.quoted.double.caddyfile',
      'string.quoted.other.backtick.caddyfile',
      'comment.line.number-sign.caddyfile',
      'keyword.control.import.caddyfile',
    ]) {
      expect(scopes).toContain(scope);
    }
    expect(collect(grammar, 'contentName')).toContain('string.unquoted.heredoc.caddyfile');
  });

  it('matches sites, snippets, statements, placeholders and comments', () => {
    const { repository } = grammar;
    expect(new RegExp(repository.site.begin).exec('example.com, www.example.com {')![1]).toBe('example.com, www.example.com');
    expect(new RegExp(repository.site.begin).test('\thandle {')).toBe(false);
    expect(new RegExp(repository.snippet.begin).exec('(common) {')![2]).toBe('common');
    expect(new RegExp(repository['named-route'].begin).exec('&(api) {')![2]).toBe('api');
    expect(new RegExp(repository['global-options'].begin).test('{')).toBe(true);
    expect(new RegExp(repository.statement.begin).exec('\treverse_proxy app:8080')![1]).toBe('reverse_proxy');
    expect(new RegExp(repository['matcher-definition'].begin).exec('\t@api path /api/*')!.slice(1, 3)).toEqual(['@api', 'path']);
    const placeholder = new RegExp(repository.placeholder.patterns[1].match);
    expect(placeholder.exec('respond {http.request.header.X-Id}')![0]).toBe('{http.request.header.X-Id}');
    expect(placeholder.test('\\{escaped}')).toBe(false);
    expect(new RegExp(repository.placeholder.patterns[0].match).test('{$DOMAIN:localhost}')).toBe(true);
    const comment = new RegExp(repository.comment.match);
    expect(comment.test('  # comment')).toBe(true);
    expect(comment.test('respond /a#b')).toBe(false);
  });
});

describe('file detection', () => {
  const language = manifest.contributes.languages[0];
  it('recognizes Caddyfile, Caddyfile.* and *.caddyfile names', () => {
    expect(language.filenames).toEqual(['Caddyfile']);
    expect(language.filenamePatterns).toEqual(expect.arrayContaining(['Caddyfile.*', '*.caddyfile', '*.Caddyfile']));
    expect(language.extensions).toEqual(expect.arrayContaining(['.caddyfile', '.caddy']));
  });

  it('uses tabs like caddy fmt', () => {
    expect(manifest.contributes.configurationDefaults['[caddyfile]']['editor.insertSpaces']).toBe(false);
  });
});

describe('tokenized highlighting', () => {
  const scopeOf = (line: Token[], text: string): string[] => line.find((token) => token.text === text)!.scopes;
  const SITE = 'meta.block.site.caddyfile';
  const BLOCK_END = 'punctuation.section.block.end.caddyfile';

  it('keeps a placeholder in a matcher definition from closing the site block', async () => {
    const lines = await tokenize('example.com {\n\t@host host {$DOMAIN}\n\treverse_proxy @host app:80\n}\n');
    expect(scopeOf(lines[1], '{$DOMAIN}')).toEqual(['source.caddyfile', SITE, 'variable.other.environment.caddyfile']);
    expect(scopeOf(lines[2], 'reverse_proxy')).toEqual(['source.caddyfile', SITE, 'keyword.other.directive.caddyfile']);
    expect(scopeOf(lines[3], '}')).toEqual(['source.caddyfile', SITE, BLOCK_END]);
  });

  it('keeps placeholders inside expression and quoted matcher arguments', async () => {
    const lines = await tokenize('example.com {\n\t@cel expression `{path}.startsWith("/a")`\n\t@hdr header X-A "}"\n\trespond hi\n}\n');
    expect(scopeOf(lines[1], '{path}')).toContain('variable.other.placeholder.caddyfile');
    expect(scopeOf(lines[2], '}')).toContain('string.quoted.double.caddyfile');
    expect(scopeOf(lines[3], 'respond')).toEqual(['source.caddyfile', SITE, 'keyword.other.directive.caddyfile']);
    expect(scopeOf(lines[4], '}')).toEqual(['source.caddyfile', SITE, BLOCK_END]);
  });

  it('recognizes environment placeholders as site addresses', async () => {
    const lines = await tokenize('{$DOMAIN:localhost}, {$ALT}:443 {\n\trespond hi\n}\n');
    expect(scopeOf(lines[0], '{$DOMAIN:localhost}')).toEqual([
      'source.caddyfile',
      SITE,
      'entity.name.section.site.caddyfile',
      'variable.other.environment.caddyfile',
    ]);
    expect(scopeOf(lines[0], '{')).toEqual(['source.caddyfile', SITE, 'punctuation.section.block.begin.caddyfile']);
    expect(scopeOf(lines[2], '}')).toEqual(['source.caddyfile', SITE, BLOCK_END]);
  });

  it('highlights site addresses continued on the next line after a comma', async () => {
    const lines = await tokenize('a.com,\nb.com {\n\trespond hi\n}\n');
    expect(scopeOf(lines[0], 'a.com,')).toContain('entity.name.section.site.caddyfile');
    expect(scopeOf(lines[1], 'b.com')).toContain('entity.name.section.site.caddyfile');
    expect(scopeOf(lines[2], 'respond')).toEqual(['source.caddyfile', SITE, 'keyword.other.directive.caddyfile']);
  });

  it('still opens the global options block with a bare brace', async () => {
    const lines = await tokenize('{\n\temail a@b.c\n}\n');
    expect(scopeOf(lines[0], '{')).toContain('meta.block.global-options.caddyfile');
  });

  it.each([
    ['@br path_regexp ^/a{2}$', '{2}'],
    ['@id header_regexp X-Id ^[a-f0-9]{8}$', '{8}'],
    ['@br path_regexp ^/a{2,3}$', '{2,3}'],
    ['@br path_regexp ^/a{2,}$', '{2,}'],
    ['path_regexp ^/a{2}$', '{2}'],
  ])('keeps the regex quantifier in %s from closing the site block', async (line, quantifier) => {
    const lines = await tokenize(`example.com {\n\t${line}\n\trespond hi\n}\n`);
    expect(scopeOf(lines[1], quantifier)).toEqual(['source.caddyfile', SITE, 'keyword.operator.quantifier.regexp.caddyfile']);
    expect(scopeOf(lines[1], '$')).toEqual(['source.caddyfile', SITE]);
    expect(scopeOf(lines[2], 'respond')).toEqual(['source.caddyfile', SITE, 'keyword.other.directive.caddyfile']);
    expect(scopeOf(lines[3], '}')).toEqual(['source.caddyfile', SITE, BLOCK_END]);
  });

  it('keeps a glued closing brace inside the token and still closes on a standalone one', async () => {
    const lines = await tokenize('example.com {\n\thandle {\n\t\t@x path_regexp ^[}]$\n\t\trespond hi }\n\trespond bye\n}\n');
    expect(lines[2].flatMap((token) => token.scopes)).not.toContain(BLOCK_END);
    expect(scopeOf(lines[3], '}')).toEqual(['source.caddyfile', SITE, BLOCK_END]);
    expect(scopeOf(lines[4], 'respond')).toEqual(['source.caddyfile', SITE, 'keyword.other.directive.caddyfile']);
    expect(scopeOf(lines[5], '}')).toEqual(['source.caddyfile', SITE, BLOCK_END]);
  });

  it('highlights the directive that opens a nested block', async () => {
    const lines = await tokenize('example.com {\n\thandle @api {\n\t\trespond hi\n\t}\n}\n');
    expect(scopeOf(lines[1], 'handle')).toContain('keyword.other.directive.caddyfile');
    expect(scopeOf(lines[1], '@api')).toContain('entity.name.tag.matcher.caddyfile');
  });
});
