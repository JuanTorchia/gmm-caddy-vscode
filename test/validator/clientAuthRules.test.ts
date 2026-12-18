import { DiagnosticSeverity, Range } from 'vscode-languageserver-types';
import { DEFAULT_LINT_OPTIONS } from '../../server/src/validation/rules/shared';
import { codes, lint, lintFixture } from '../helpers/lint';

const CONFLICT = 'client-auth-conflict';
const NOT_INHERITED = 'sec-client-auth-not-inherited';

const auth = (body: string): string => `\ttls {\n\t\tclient_auth {\n\t\t\t${body}\n\t\t}\n\t}\n`;
const REQUEST = auth('mode request');
const VERIFY = auth('mode require_and_verify\n\t\t\ttrust_pool file /ca.pem');
const site = (addresses: string, body = ''): string => `${addresses} {\n${body}\trespond ok\n}\n`;
const lintCodes = (...parts: string[]): string[] => codes(lint(parts.join('')));

// The expected results were checked with `caddy adapt` of Caddy 2.11.4 and 2.11.9.
describe('conflicting client_auth', () => {
  it.each(['conflict-paths', 'conflict-implicit-port', 'conflict-implicit-port-strict-first'])('reports %s', (fixture) => {
    expect(lintFixture(`client-auth/${fixture}.Caddyfile`)).toMatchObject([{ code: CONFLICT, severity: DiagnosticSeverity.Error }]);
  });

  it.each(['valid-only-first', 'valid-only-second', 'valid-identical'])('accepts %s', (fixture) => {
    expect(lintFixture(`client-auth/${fixture}.Caddyfile`)).toEqual([]);
  });

  it('points at the second client_auth and names the first', () => {
    expect(lint(site('example.com', REQUEST) + site('example.com:443', VERIFY))).toMatchObject([
      { range: Range.create(10, 2, 10, 13), message: expect.stringMatching(/example\.com \(line 1\).*2\.11\.9/) },
    ]);
  });

  it.each([
    ['https scheme', 'https://example.com', 'example.com:443'],
    ['host case', 'EXAMPLE.com', 'example.com:443'],
    ['the same hosts in another order', 'a.com, b.com', 'b.com:443, a.com:443'],
    ['one shared port of several', 'example.com, example.com:8443', 'example.com:8443/a*'],
    ['a site for every host', ':8443', 'https://:8443'],
    ['a wildcard', '*.example.com', '*.example.com:443'],
    ['a variable port', 'example.com:{$PORT:8443}', 'https://example.com:{$PORT:8443}/a'],
    ['IPv6', '[::1]', '[::1]:443'],
    ['an environment variable', '{$DOMAIN:example.com}', '{$DOMAIN:example.com}:443'],
  ])('matches sites by %s', (_name, first, second) => {
    expect(lintCodes(site(first, REQUEST), site(second, VERIFY))).toEqual([CONFLICT]);
  });

  it.each([
    ['another port', 'example.com', 'example.com:8443'],
    ['another host', 'example.com', 'www.example.com'],
    ['only some hosts in common', 'a.com, b.com', 'a.com:443'],
    ['a host and every host', 'example.com', ':443'],
    ['plain HTTP', 'http://example.com', 'http://example.com/a*'],
  ])('does not match sites with %s', (_name, first, second) => {
    expect(lintCodes(site(first, REQUEST), site(second, VERIFY))).toEqual([]);
  });

  it('follows https_port', () => {
    const options = '{\n\thttps_port 8443\n}\n';
    expect(lintCodes(options, site('example.com', REQUEST), site('example.com:8443', VERIFY))).toEqual([CONFLICT]);
    expect(lintCodes(options, site('example.com', REQUEST), site('example.com:443', VERIFY))).toEqual([]);
  });

  it('compares only sites that share a bind address', () => {
    const second = site('example.com:443', `\tbind 127.0.0.2\n${VERIFY}`);
    expect(lintCodes(site('example.com', `\tbind 127.0.0.1\n${REQUEST}`), second)).toEqual([]);
    expect(lintCodes(site('example.com', `\tbind 127.0.0.1 127.0.0.2\n${REQUEST}`), second)).toEqual([CONFLICT]);
    expect(lintCodes('{\n\tdefault_bind 127.0.0.2\n}\n', site('example.com', REQUEST), second)).toEqual([CONFLICT]);
  });

  it('compares settings, not their layout', () => {
    const block = auth('trust_pool file {\n\t\t\t\tpem_file /ca.pem\n\t\t\t}\n\t\t\tmode require_and_verify');
    expect(lintCodes(site('example.com', VERIFY), site('example.com:443', block))).toEqual([]);
  });

  it.each([
    ['the CA file', auth('mode require_and_verify\n\t\t\ttrust_pool file /other.pem')],
    ['an implicit mode', auth('trust_pool file /ca.pem')],
    ['a verifier', auth('mode require_and_verify\n\t\t\ttrust_pool file /ca.pem\n\t\t\tverifier leaf file /leaf.pem')],
    ['a leaf certificate', auth('mode require_and_verify\n\t\t\ttrust_pool file /ca.pem\n\t\t\ttrusted_leaf_cert_file /leaf.pem')],
  ])('detects a difference in %s', (_name, second) => {
    expect(lintCodes(site('example.com', VERIFY), site('example.com:443', second))).toEqual([CONFLICT]);
  });

  it('does not guess the value of environment variables', () => {
    const env = auth('mode require_and_verify\n\t\t\ttrust_pool file {$CA}');
    expect(lintCodes(site('example.com', VERIFY), site('example.com:443', env))).toEqual([]);
    expect(lintCodes(site('example.com', REQUEST), site('example.com:443', env))).toEqual([CONFLICT]);
    expect(lintCodes(site('example.com', VERIFY), site('example.com:443', auth('{$CLIENT_AUTH}')))).toEqual([]);
  });

  it('compares two tls directives of one site', () => {
    expect(lintCodes(site('example.com', REQUEST + VERIFY))).toEqual([CONFLICT]);
  });

  it('reads hosts of an address list that spans lines', () => {
    expect(lintCodes(site('a.com,\nb.com', REQUEST), site('b.com:443, a.com:443', VERIFY))).toEqual([CONFLICT]);
  });

  it('reports each conflicting site once', () => {
    expect(lintCodes(site('a.com, a.com:8443', REQUEST), site('a.com:443, a.com:8443/x', VERIFY), site('a.com/y', VERIFY))).toEqual([CONFLICT, CONFLICT]);
  });
});

describe('client_auth from snippets and imported files', () => {
  const SNIPPETS = `(request) {\n${REQUEST}}\n(verify) {\n${VERIFY}}\n`;

  it('expands snippets and reports at the import', () => {
    expect(lint(SNIPPETS + site('example.com', '\timport request\n') + site('example.com:443', '\timport verify\n'))).toMatchObject([
      { code: CONFLICT, range: Range.create(20, 8, 20, 14) },
    ]);
    expect(lintCodes(SNIPPETS, site('example.com', '\timport verify\n'), site('example.com:443', VERIFY))).toEqual([]);
  });

  it('expands snippets inside tls and client_auth, with arguments', () => {
    const snippets = '(auth) {\n\tclient_auth {\n\t\timport mode {args[0]}\n\t}\n}\n(mode) {\n\tmode {args[0]}\n}\n';
    const use = (mode: string): string => `\ttls {\n\t\timport auth ${mode}\n\t}\n`;
    // (mode) is defined after the snippet that uses it but before the sites that expand it.
    expect(lintCodes(snippets, site('example.com', use('request')), site('example.com:443', use('require')))).toEqual([CONFLICT]);
    expect(lintCodes(snippets, site('example.com', use('request')), site('example.com:443', use('request')))).toEqual([]);
  });

  it('expands {block} and whole sites', () => {
    const snippet = '(site) {\n\t{args[0]} {\n\t\ttls {\n\t\t\tclient_auth {\n\t\t\t\t{block}\n\t\t\t}\n\t\t}\n\t}\n}\n';
    const use = (address: string, mode: string): string => `import site ${address} {\n\tmode ${mode}\n}\n`;
    expect(lintCodes(snippet, use('example.com', 'request'), use('example.com:443', 'require'))).toEqual([CONFLICT]);
    expect(lintCodes(snippet, use('example.com', 'request'), use('example.com:443', 'request'))).toEqual([]);
  });

  it('survives snippets that import themselves', () => {
    expect(lintCodes('(loop) {\n\timport loop\n\timport loop\n}\n', site('*.example.com', VERIFY), site('public.example.com', '\timport loop\n'))).toEqual([]);
  });

  it('reads snippets and sites of imported files', () => {
    const diagnostics = lintFixture('client-auth/split/Caddyfile');
    expect(codes(diagnostics).sort()).toEqual([CONFLICT, NOT_INHERITED]);
    expect(diagnostics.find((d) => d.code === NOT_INHERITED)).toMatchObject({ range: Range.create(1, 7, 1, 14) });
    expect(diagnostics.find((d) => d.code === CONFLICT)).toMatchObject({ range: Range.create(4, 8, 4, 12), message: expect.stringContaining('admin.caddy') });
  });
});

describe('client_auth that a wildcard does not pass on', () => {
  const WILDCARD = site('*.example.com', VERIFY);

  it('reports the host with its own site', () => {
    const expected = [{ code: NOT_INHERITED, severity: DiagnosticSeverity.Information, message: expect.stringMatching(/public\.example\.com.*\*\.example\.com/) }];
    expect(lint(WILDCARD + site('public.example.com'))).toMatchObject([{ ...expected[0], range: Range.create(9, 0, 9, 18) }]);
    expect(lint(site('public.example.com') + WILDCARD)).toMatchObject(expected);
    expect(lint(WILDCARD + site('public.example.com', '\ttls internal\n'))).toMatchObject(expected);
    expect(lintCodes(site('*.{$DOMAIN:example.com}', VERIFY), site('public.{$DOMAIN:example.com}'))).toEqual([NOT_INHERITED]);
  });

  it('reports every covered host of a site', () => {
    expect(lintCodes(WILDCARD, site('*.other.com', REQUEST), site('public.example.com, public.other.com, else.org'))).toEqual([NOT_INHERITED, NOT_INHERITED]);
  });

  it.each([
    ['a host two levels below', 'a.b.example.com'],
    ['another port', 'public.example.com:8443'],
    ['plain HTTP', 'http://public.example.com'],
    ['a narrower wildcard', '*.a.example.com'],
    ['the parent domain', 'example.com'],
  ])('ignores %s', (_name, address) => {
    expect(lintCodes(WILDCARD, site(address))).toEqual([]);
  });

  it('ignores hosts that set client_auth in any of their sites', () => {
    expect(lintCodes(WILDCARD, site('public.example.com', REQUEST))).toEqual([]);
    expect(lintCodes(WILDCARD, site('public.example.com'), site('public.example.com/a*', VERIFY))).toEqual([]);
    expect(lintCodes(`(mtls) {\n${VERIFY}}\n`, WILDCARD, site('public.example.com', '\timport mtls\n'))).toEqual([]);
  });

  it('ignores a catch-all site, whose client_auth is inherited', () => {
    expect(lintCodes(site(':443', VERIFY), site('public.example.com'))).toEqual([]);
  });

  it('stays quiet when part of the site is unknown', () => {
    for (const body of ['\timport *.missing\n', '\t{$EXTRA}\n', '\ttls {\n\t\t{$TLS}\n\t}\n']) {
      expect(lintCodes(WILDCARD, site('public.example.com', body))).toEqual([]);
    }
  });

  it('follows the security lint settings and suppression comments', () => {
    const text = WILDCARD + site('public.example.com');
    expect(lint(text, { security: { ...DEFAULT_LINT_OPTIONS.security, enabled: false } })).toEqual([]);
    expect(lint(text, { security: { enabled: true, disabledRules: [NOT_INHERITED] } })).toEqual([]);
    expect(lintCodes(WILDCARD, `# gmm-lint-disable-next-line ${NOT_INHERITED}\n`, site('public.example.com'))).toEqual([]);
  });
});
