import * as zlib from 'zlib';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const generator = require('../../scripts/generate-catalog.cjs');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const tlds = require('../../scripts/generate-tlds.cjs');

describe('catalog generator', () => {
  it('turns a documented syntax block into a tree of subdirectives', () => {
    const tree = generator.parseSyntaxTree('reverse_proxy [<matcher>] [<upstreams...>] {\n\t# load balancing\n\tlb_policy <name>\n\ttransport <name> {\n\t\t...\n\t}\n\thandle_response {\n\t\t<directives...>\n\t}\n}');
    const block = generator.blockOf(tree.children[0].node);
    expect(block.kind).toBe('keys');
    expect(block.subdirectives.map((s: { name: string }) => s.name)).toEqual(['lb_policy', 'transport', 'handle_response']);
    expect(block.subdirectives[1].block).toEqual({ kind: 'open' });
    expect(block.subdirectives[2].block).toEqual({ kind: 'directives' });
  });

  it('marks blocks of free-form keys as open and records inherited subdirectives', () => {
    const open = generator.blockOf(generator.parseSyntaxTree('basic_auth {\n\t<username> <hashed_password>\n\t...\n}').children[0].node);
    expect(open).toEqual({ kind: 'open' });
    const inherited = generator.blockOf(generator.parseSyntaxTree('php_fastcgi {\n\tsplit <x>\n\t<any other reverse_proxy subdirectives...>\n}').children[0].node);
    expect(inherited).toMatchObject({ kind: 'keys', inherits: 'reverse_proxy' });
  });

  it('reads names of syntax lines', () => {
    expect(generator.lineName('lb_policy <name>')).toBe('lb_policy');
    expect(generator.lineName('@name {')).toBe('@');
    expect(generator.lineName('<field> <value>')).toBeUndefined();
    expect(generator.lineName('0rtt off')).toBe('0rtt');
  });

  it('reads the directive table and placeholder tables', () => {
    expect([...generator.parseDirectiveTable('**[abort](/docs/caddyfile/directives/abort)** | Aborts the HTTP request\n').entries()]).toEqual([['abort', 'Aborts the HTTP request']]);
    expect(generator.placeholderTable('// `{http.request.host}` | The host\n// `{http.vars.*}` | Vars\n')).toEqual([
      { name: 'http.request.host', description: 'The host' },
      { name: 'http.vars.*', description: 'Vars' },
    ]);
    expect(generator.markdownPlaceholders('`{env.*}` | Environment variable\n')).toEqual([{ name: 'env.*', description: 'Environment variable' }]);
  });

  it('cleans site Markdown into hover Markdown with absolute links', () => {
    const page = 'https://caddyserver.com/docs/caddyfile/directives/header';
    expect(generator.cleanMarkdown('See [x](request_header) <span id="a"/>and [y](#ex) and [z](/docs/api).\n\n```caddy-d\nfoo\n```', page)).toBe(
      'See [x](https://caddyserver.com/docs/caddyfile/directives/request_header) and [y](https://caddyserver.com/docs/caddyfile/directives/header#ex) and [z](https://caddyserver.com/docs/api).\n\n```caddyfile\nfoo\n```'
    );
    expect(generator.summaryOf('Enables **logging** of requests. More text.')).toBe('Enables logging of requests.');
  });

  it('reads Go sources from a tarball, skipping tests', () => {
    const entry = (name: string, body: string): Buffer => {
      const header = Buffer.alloc(512);
      header.write(name, 0);
      header.write(body.length.toString(8).padStart(11, '0'), 124);
      header.write('0', 156);
      const data = Buffer.alloc(Math.ceil(body.length / 512) * 512);
      data.write(body);
      return Buffer.concat([header, data]);
    };
    const tar = Buffer.concat([entry('caddy-2/a.go', 'package a'), entry('caddy-2/a_test.go', 'package a'), entry('caddy-2/README.md', '#'), Buffer.alloc(1024)]);
    expect([...generator.goSources(zlib.gzipSync(tar)).keys()]).toEqual(['a.go']);
  });
});

describe('TLD generator', () => {
  it('lowercases and sorts the IANA list without its header', () => {
    expect(tlds.parseTlds('# Version 1\nCOM\nAAA\nXN--P1AI\n')).toEqual(['aaa', 'com', 'xn--p1ai']);
  });
});
