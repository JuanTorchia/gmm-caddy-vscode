import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { DiagnosticSeverity } from 'vscode-languageserver-types';
import { provideQuickFixes } from '../../server/src/codeactions/quickFixProvider';
import { codes, describe_, lint } from '../helpers/lint';

const site = (body: string): string => `example.com {\n${body}\n}\n`;
const lintCodes = (text: string): string[] => codes(lint(text));

describe('structure', () => {
  it('reports unbalanced braces and broken heredocs as syntax errors', () => {
    expect(lintCodes('example.com {\n\trespond hi\n')).toEqual(['syntax']);
    expect(lintCodes(site('\trespond <<END!\nx\nEND!'))).toContain('syntax');
  });

  it('requires the global options block to come first', () => {
    expect(lintCodes('example.com {\n}\n{\n\temail a@b.c\n}\n')).toEqual(['global-options-not-first']);
    expect(lintCodes('&(r) {\n\trespond hi\n}\n{\n\temail a@b.c\n}\n')).toEqual(['global-options-not-first']);
  });

  it('accepts snippets before the global options block', () => {
    const snippet = (name: string): string => `(${name}) {\n\tencode gzip\n}\n`;
    const globals = '{\n\temail a@b.c\n}\n';
    expect(lintCodes(`${snippet('a')}${snippet('b')}${globals}${site('\timport a')}`)).toEqual([]);
    expect(lintCodes(`${snippet('a')}${site('\timport a')}${globals}`)).toEqual(['global-options-not-first']);
    expect(lintCodes(`${snippet('a')}${globals}${globals}${site('\timport a')}`)).toEqual(['global-options-not-first']);
  });

  it('reports addresses that Caddy cannot parse', () => {
    expect(lintCodes('example.com{\n}\n')).toEqual(['syntax', 'site-address']);
    expect(lintCodes('a.com,b.com {\n}\n')).toEqual(['site-address']);
  });

  it('reports a second site outside braces', () => {
    expect(lintCodes('a.example.com {\n}\nb.example.com\n')).toEqual(['site-address']);
  });

  it('accepts environment placeholders in site addresses and matcher definitions', () => {
    expect(lintCodes('{$DOMAIN:localhost}, {$ALT}:443 {\n\t@host host {$DOMAIN}\n\t@cel expression `{path}.startsWith("/a")`\n\treverse_proxy @host app:80\n\trespond @cel 200\n}\n')).toEqual([]);
  });

  it('reports duplicate site addresses, unless bind separates them', () => {
    const diagnostics = lint('example.com {\n}\nwww.example.com, example.com {\n}\n');
    expect(describe_(diagnostics)).toEqual(['3:18 [duplicate-site-address] Ambiguous site definition: "example.com" is already the address of the site on line 1.']);
    expect(lintCodes('example.com {\n\tbind 10.0.0.1\n}\nexample.com {\n\tbind 10.0.0.2\n}\n')).toEqual([]);
  });

  it('reports snippets and named routes defined twice', () => {
    expect(lintCodes('(a) {\n}\n(a) {\n}\n&(r) {\n}\n&(r) {\n}\n')).toEqual(['duplicate-snippet', 'duplicate-named-route']);
  });

  it('reports a directive used as a site address', () => {
    expect(lintCodes('example.com {\n}\nhandle {\n}\n')).toEqual(['site-address']);
  });
});

describe('directives and options in the wrong place', () => {
  it('accepts a typical site', () => {
    const text = `{
	email admin@example.com
	servers {
		trusted_proxies static private_ranges
	}
}

(common) {
	encode zstd gzip
	header -Server
}

example.com, www.example.com {
	import common
	@api path /api/*
	handle @api {
		reverse_proxy app:8080 {
			header_up X-Real-IP {remote_host}
			transport http {
				dial_timeout 5s
			}
		}
	}
	handle {
		root * /srv
		try_files {path} /index.html
		file_server
	}
	log {
		output file /var/log/caddy/access.log
	}
}
`;
    expect(describe_(lint(text))).toEqual([]);
  });

  it('reports global options inside a site', () => {
    expect(describe_(lint(site('\temail admin@example.com')))).toEqual([
      '2:2 [not-allowed-here] "email" is a global option: move it to the global options block at the top of the Caddyfile ({ email … }).',
    ]);
  });

  it('reports directives inside the global options block', () => {
    expect(lintCodes('{\n\treverse_proxy app:8080\n}\n')).toEqual(['not-allowed-here']);
    expect(lintCodes('{\n\t@api path /api\n}\n')).toEqual(['not-allowed-here']);
  });

  it('reports site-only directives inside handle and route', () => {
    for (const name of ['tls internal', 'log', 'bind 127.0.0.1', 'handle_errors {\n\t\trespond hi\n\t}']) {
      expect(lintCodes(site(`\thandle {\n\t\t${name}\n\t}`))).toEqual(['not-allowed-here']);
    }
    expect(lintCodes(site('\troute {\n\t\troot * /srv\n\t\tfile_server\n\t}'))).toEqual([]);
  });

  it('reports copy_response outside handle_response', () => {
    expect(lintCodes(site('\tcopy_response'))).toEqual(['not-allowed-here']);
    expect(lintCodes(site('\treverse_proxy app {\n\t\t@err status 5xx\n\t\thandle_response @err {\n\t\t\tcopy_response 503\n\t\t}\n\t}'))).toEqual([]);
  });

  it('warns about unknown directives, options and subdirectives, as possible plugins', () => {
    const diagnostics = lint(`{\n\tmy_option\n}\n${site('\tmy_handler\n\tfile_server {\n\t\tbrowze\n\t}')}`);
    expect(codes(diagnostics)).toEqual(['unknown-global-option', 'unknown-directive', 'unknown-subdirective']);
    expect(diagnostics.every((d) => d.severity === DiagnosticSeverity.Warning)).toBe(true);
    expect(codes(lint(site('\tmy_handler'), { ignoredDirectives: ['my_handler'] }))).toEqual([]);
    expect(codes(lint(site('\tmy_handler'), { unknownDirectives: false }))).toEqual([]);
  });

  it('suggests one close directive and replaces only its token', () => {
    const [diagnostic] = lint(site('\treverse_proxi app:8080 # keep'));
    expect(diagnostic.message).toContain('Did you mean "reverse_proxy"?');
    expect(diagnostic.data).toMatchObject({
      title: 'Replace with reverse_proxy',
      newText: 'reverse_proxy',
      range: { start: { line: 1, character: 1 }, end: { line: 1, character: 14 } },
    });
    expect(provideQuickFixes('untitled:Caddyfile', [diagnostic])).toMatchObject([{
      edit: { changes: { 'untitled:Caddyfile': [{ newText: 'reverse_proxy' }] } },
    }]);
  });

  it('accepts transpositions but suppresses weak or ambiguous suggestions', () => {
    expect(lint(site('\tresopnd ok'))[0].message).toContain('Did you mean "respond"?');
    expect(lint(site('\treveres_proxi app'))[0].message).toContain('Did you mean "reverse_proxy"?');
    for (const name of ['rout', 'rse', 'tlss', 'respond-plugin', 'respónd', 'my_handler']) {
      const [diagnostic] = lint(site(`\t${name}`));
      expect(diagnostic.message).not.toContain('Did you mean');
      expect(diagnostic.data).toBeUndefined();
    }
  });

  it('suggests only directives valid in the current block and skips configured plugins', () => {
    const [invalidHere] = lint(site('\thandle {\n\t\ttlsx\n\t}'));
    expect(invalidHere.message).not.toContain('Did you mean');
    expect(lint(site('\tphp_serve'))[0].message).not.toContain('Did you mean');
    expect(lintCodes(site('\tphp_server'))).toEqual([]);
    expect(codes(lint(site('\tcustom_handler'), { ignoredDirectives: ['custom_handler'] }))).toEqual([]);
  });

  it('accepts the directives and global options of common plugins', () => {
    const text = `{\n\tfrankenphp {\n\t\tnum_threads 4\n\t}\n\tcrowdsec {\n\t\tapi_key x\n\t}\n\torder rate_limit before basic_auth\n}\n${site(
      '\tcrowdsec\n\trate_limit {\n\t\tzone api {\n\t\t\tkey {remote_host}\n\t\t}\n\t}\n\tmercure {\n\t\tanonymous\n\t}\n\tvulcain\n\tphp_server'
    )}`;
    expect(describe_(lint(text))).toEqual([]);
    expect(lintCodes(site('\t@php path *.php\n\tphp @php'))).toEqual([]);
    expect(lintCodes('{\n\trate_limit\n}\n')).toEqual(['unknown-global-option']);
  });

  it('accepts subdirectives the Caddy source parses but the docs do not list', () => {
    expect(lintCodes(site('\tfile_server {\n\t\tetag_file_extensions .json\n\t}'))).toEqual([]);
    expect(lintCodes(site('\tforward_auth authelia:9091 {\n\t\turi /api/verify\n\t\ttrusted_proxies private_ranges\n\t}'))).toEqual([]);
    expect(lintCodes(site('\tphp_fastcgi php:9000 {\n\t\tlb_policy first\n\t}'))).toEqual([]);
  });

  it('offers to rename deprecated directives', () => {
    const [diagnostic] = lint(site('\tbasicauth {\n\t\tbob $2a$14$Zkx19XLiW6VYouLHR5NmfOFU0z2GTNmpkT/5qqR7hx4IjWJPDhjvG\n\t}'));
    expect(diagnostic.code).toBe('deprecated-directive');
    expect(diagnostic.data).toMatchObject({ newText: 'basic_auth' });
  });

  it('checks fragments and snippets only when their content is clearly directives', () => {
    expect(lintCodes('encode gzip\nheader -Server\nmy_handler\n')).toEqual(['unknown-directive']);
    expect(lintCodes('header_up X-Real-IP {remote_host}\nlb_policy first\n')).toEqual([]);
    expect(lintCodes('(proxy) {\n\theader_up Host {host}\n\tlb_policy first\n}\n')).toEqual([]);
  });

  it('reads a single site without braces', () => {
    expect(lintCodes('localhost\n\nrespond "Hello"\n')).toEqual([]);
    expect(lintCodes('{\n\tauto_https off\n}\n\nlocalhost\n\nreverse_proxy app:8080 {\n\tlb_policy first\n}\n')).toEqual([]);
  });

  it('ignores lines built from {$ENV} and {block} placeholders', () => {
    expect(lintCodes('{$EXTRA_CONFIG}\nexample.com {\n}\n')).toEqual([]);
    expect(lintCodes('(s) {\n\treverse_proxy app {\n\t\t{blocks.options}\n\t}\n}\n')).toEqual([]);
  });

  it('checks a site whose address is only an {$ENV} placeholder', () => {
    const text = '{$EXTRA_CONFIG}\n\n{$SERVER_NAME:localhost} {\n\t{$SERVER_EXTRA_DIRECTIVES}\n\tmy_handler\n\temail admin@example.com\n\trespond @missing 404\n}\n';
    expect(lintCodes(text)).toEqual(['unknown-directive', 'not-allowed-here', 'undefined-matcher']);
    expect(lintCodes('{$SERVER_NAME} {\n\tfile_server\n}\n')).toEqual([]);
  });
});

describe('matchers', () => {
  it('accepts single-line, block, expression and option forms', () => {
    const body = [
      '\t@post method POST',
      '\t@ws {',
      '\t\theader Connection *Upgrade*',
      '\t\tnot path /admin/*',
      '\t}',
      '\t@expr `{method} == "GET"`',
      '\t@books url_pattern /books/:id {',
      '\t\tignore_case',
      '\t}',
      '\treverse_proxy @post app',
      '\treverse_proxy @ws app',
      '\trespond @expr 200',
      '\trespond @books 200',
    ].join('\n');
    expect(describe_(lint(site(body)))).toEqual([]);
  });

  it('reports unknown matcher names and paths used as matcher names', () => {
    expect(lintCodes(site('\t@a pathh /x\n\trespond @a 200'))).toEqual(['unknown-matcher']);
    expect(lintCodes(site('\t@a /x\n\trespond @a 200'))).toEqual(['matcher-syntax']);
    expect(lintCodes(site('\t@a {\n\t\tnot pth /x\n\t}\n\trespond @a 200'))).toEqual(['unknown-matcher']);
    expect(lintCodes(site('\t@a {\n\t\tnot pth {\n\t\t\tx\n\t\t}\n\t}\n\trespond @a 200'))).toEqual(['unknown-matcher']);
    expect(lintCodes(site('\t@a\n\trespond @a 200'))).toEqual(['matcher-syntax']);
  });

  it('accepts not around a matcher with its own block', () => {
    const body = '\t@spa {\n\t\tnot file {\n\t\t\ttry_files {path} {path}/\n\t\t}\n\t}\n\t@static not file {\n\t\troot /srv\n\t}\n\trewrite @spa /index.html\n\trespond @static 404';
    expect(describe_(lint(site(body)))).toEqual([]);
  });

  it('reports matchers used but not defined, and defined twice', () => {
    expect(lintCodes(site('\trespond @missing 404'))).toEqual(['undefined-matcher']);
    expect(lintCodes(site('\t@a path /a\n\t@a path /b\n\trespond @a 200'))).toEqual(['duplicate-matcher']);
  });

  it('sees definitions of enclosing blocks, in any order', () => {
    expect(lintCodes(site('\thandle {\n\t\trespond @late 200\n\t}\n\t@late path /late'))).toEqual([]);
    expect(lintCodes(site('\thandle {\n\t\t@inner path /x\n\t}\n\trespond @inner 200'))).toEqual(['undefined-matcher']);
  });

  it('does not check sites that import snippets, which may define matchers', () => {
    expect(lintCodes(`(m) {\n\t@api path /api\n}\n${site('\timport m\n\trespond @api 200')}`)).toEqual([]);
  });

  it('reports matchers outside a site', () => {
    expect(lintCodes('@a path /x\n')).toEqual([]);
    expect(lintCodes('example.com @a {\n}\n')).toEqual(['not-allowed-here']);
  });
});

describe('imports and named routes', () => {
  let dir: string;
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'caddy-import-'));
    fs.mkdirSync(path.join(dir, 'sites'));
    fs.writeFileSync(path.join(dir, 'snippets.caddy'), '(security) {\n\theader -Server\n}\n&(api) {\n\treverse_proxy app\n}\n');
    fs.writeFileSync(path.join(dir, 'sites', 'a.caddy'), 'a.example.com {\n\timport security\n}\n');
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
  const lintIn = (text: string): string[] => codes(lint(text, {}, path.join(dir, 'Caddyfile'), undefined, [dir]));

  it('resolves snippets and named routes from imported files', () => {
    expect(lintIn('import snippets.caddy\nimport sites/*.caddy\nexample.com {\n\timport security\n\tinvoke api\n}\n')).toEqual([]);
  });

  it('reports snippets and named routes that are not defined anywhere', () => {
    expect(lintIn('import snippets.caddy\nexample.com {\n\timport securty\n\tinvoke apii\n}\n')).toEqual(['undefined-snippet', 'undefined-named-route']);
  });

  it('reports missing imported files, but not empty globs', () => {
    const diagnostics = lint('import missing.caddy\nimport conf.d/*.caddy\n', {}, path.join(dir, 'Caddyfile'), undefined, [dir]);
    expect(codes(diagnostics)).toEqual(['missing-import']);
    expect(diagnostics[0].severity).toBe(DiagnosticSeverity.Information);
    expect(codes(lint('import missing.caddy\n', { missingFiles: false }, path.join(dir, 'Caddyfile'), undefined, [dir]))).toEqual([]);
  });

  it('resolves snippets defined by the files that import this one', () => {
    const siteFile = path.join(dir, 'sites', 'a.caddy');
    expect(codes(lint(fs.readFileSync(siteFile, 'utf8'), {}, siteFile, undefined, [dir]))).toEqual(['undefined-snippet']);
    fs.writeFileSync(path.join(dir, 'Caddyfile'), 'import snippets.caddy\nimport sites/*\n');
    try {
      expect(codes(lint(fs.readFileSync(siteFile, 'utf8'), {}, siteFile, undefined, [dir]))).toEqual([]);
      expect(codes(lint('b.example.com {\n\timport securty\n\tinvoke api\n}\n', {}, siteFile, undefined, [dir]))).toEqual(['undefined-snippet']);
    } finally {
      fs.rmSync(path.join(dir, 'Caddyfile'));
    }
  });

  it('follows importers up the chain', () => {
    const nested = path.join(dir, 'sites', 'nested');
    fs.mkdirSync(nested);
    fs.writeFileSync(path.join(dir, 'Caddyfile'), 'import snippets.caddy\nimport sites/hub.caddy\n');
    fs.writeFileSync(path.join(dir, 'sites', 'hub.caddy'), 'import nested/*.caddy\n');
    const leaf = path.join(nested, 'leaf.caddy');
    fs.writeFileSync(leaf, 'c.example.com {\n\timport security\n}\n');
    try {
      expect(codes(lint(fs.readFileSync(leaf, 'utf8'), {}, leaf, undefined, [dir]))).toEqual([]);
    } finally {
      fs.rmSync(path.join(dir, 'Caddyfile'));
      fs.rmSync(path.join(dir, 'sites', 'hub.caddy'));
      fs.rmSync(nested, { recursive: true });
    }
  });

  it('stays silent when an import cannot be read', () => {
    expect(lintIn('import missing.caddy\nexample.com {\n\timport security\n}\n')).toEqual(['missing-import']);
  });
});

describe('placeholders', () => {
  it('reports unknown {http.request.*} placeholders only', () => {
    const diagnostics = lint(site('\trespond "{http.request.hots} {http.request.header.X-Id} {http.request.uri.path.0} {http.vars.x} {foo} {env.HOME}"'));
    expect(describe_(diagnostics)).toEqual(['2:11 [unknown-placeholder] Unknown placeholder {http.request.hots}: Caddy replaces it with an empty value. See the placeholders of the HTTP app.']);
    expect(codes(lint(site('\trespond {http.request.hots}'), { placeholders: false }))).toEqual([]);
  });

  it('ignores escaped braces', () => {
    expect(lintCodes(site('\trespond "\\{http.request.hots}"'))).toEqual([]);
  });
});

describe('suppression comments', () => {
  it('silences the next line or the same line', () => {
    expect(lintCodes(site('\t# gmm-lint-disable-next-line unknown-directive\n\tmy_handler'))).toEqual([]);
    expect(lintCodes(site('\tmy_handler # gmm-lint-disable-line'))).toEqual([]);
    expect(lintCodes(site('\t# gmm-lint-disable-next-line sec-admin-exposed\n\tmy_handler'))).toEqual(['unknown-directive']);
  });
});
