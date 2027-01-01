import * as fs from 'fs';
import { DEFAULT_LINT_OPTIONS } from '../../server/src/validation/rules/shared';
import { describe_, fixturePath, lint, lintFixture } from '../helpers/lint';

/**
 * Files that Caddy 2.11.9 does not serve, each with one mistake. scripts/check-with-caddy.sh
 * runs the same files through Caddy: `caddy adapt` rejects every file of `rejected`, and
 * accepts those of `bad-gateway`, which then answer 502. The accepted side of these
 * rules is in valid/arguments, checked by realConfigs.test.ts.
 */
const REJECTED: Record<string, string> = {
  'address-http-443': '1:1 [site-address]',
  'address-https-80': '1:1 [site-address]',
  'address-https-port-option': '5:1 [site-address]',
  'block-closing-brace': '2:13 [syntax]',
  'block-directive-one-line': '2:12 [syntax]',
  'block-empty-pair-site': '1:7 [site-address]',
  'block-empty-pair': '2:12 [syntax]',
  'block-global-one-line': '1:13 [syntax]',
  'block-in-snippet': '2:12 [syntax]',
  'block-matcher-one-line': '2:7 [syntax]',
  'block-site-one-line': '1:20 [syntax]',
  'encode-unknown': '2:14 [unknown-module]',
  'flush-interval': '3:18 [invalid-argument]',
  'global-after-named-route': '5:1 [global-options-not-first]',
  'global-after-site': '9:1 [global-options-not-first]',
  'global-email-missing': '2:2 [missing-argument]',
  'global-grace-period-unit': '2:15 [invalid-argument]',
  'global-http-port': '2:12 [invalid-argument]',
  'global-log-format': '3:10 [unknown-module]',
  'global-twice': '9:1 [global-options-not-first]',
  'handle-errors-status': '2:16 [invalid-argument]',
  'handle-not-a-matcher': '2:9 [invalid-argument]',
  'handle-path-missing': '2:2 [missing-argument]',
  'handle-path-relative': '2:14 [invalid-argument]',
  'handle-path-two-paths': '2:19 [invalid-argument]',
  'handle-two-paths': '2:14 [invalid-argument]',
  'header-up-missing': '3:3 [missing-argument]',
  'header-up-too-many': '3:24 [invalid-argument]',
  'health-interval-unit': '3:19 [invalid-argument]',
  'health-status': '3:17 [invalid-argument]',
  'lb-policy-argument': '3:13 [missing-argument]',
  'lb-policy-missing': '3:3 [missing-argument]',
  'lb-policy-unknown': '3:13 [unknown-module]',
  'lb-try-duration-unit': '3:19 [invalid-argument]',
  'log-format-unknown': '3:10 [unknown-module]',
  'log-level-missing': '3:3 [missing-argument]',
  'log-output-file': '3:10 [missing-argument]',
  'log-output-missing': '3:3 [missing-argument]',
  'max-fails': '3:13 [invalid-argument]',
  'redir-code-range': '2:28 [invalid-argument]',
  'redir-code': '2:33 [invalid-argument]',
  'redir-missing': '2:2 [missing-argument]',
  'redir-only-path': '2:8 [missing-argument]',
  'root-missing': '2:2 [missing-argument]',
  'route-two-matchers': '2:10 [invalid-argument]',
  'upstream-forward-auth-path': '2:15 [invalid-upstream]',
  'upstream-mixed-schemes': '2:28 [invalid-upstream]',
  'upstream-mixed-to': '3:6 [invalid-upstream]',
  'upstream-php-fastcgi-mixed': '2:28 [invalid-upstream]',
  'upstream-port-name': '2:16 [invalid-upstream]',
  'upstream-scheme-port': '2:16 [invalid-upstream]',
  'upstream-semicolon': '2:16 [invalid-upstream]',
  'upstream-unix-url': '2:16 [invalid-upstream]',
  'upstream-unknown-scheme': '2:16 [invalid-upstream]',
  'upstream-url-path': '2:16 [invalid-upstream]',
  'upstream-url-placeholder': '2:16 [invalid-upstream]',
  'upstream-url-slash': '2:16 [invalid-upstream]',
  'upstream-websocket': '2:16 [invalid-upstream]',
};

const BAD_GATEWAY: Record<string, string> = {
  'forward-auth': '2:15 [invalid-upstream]',
  'host-path': '2:16 [invalid-upstream]',
  'path': '2:16 [invalid-upstream]',
  'php-fastcgi': '2:14 [invalid-upstream]',
  'trailing-slash': '2:16 [invalid-upstream]',
  'unix-colon': '2:16 [invalid-upstream]',
};

const quiet = { security: { ...DEFAULT_LINT_OPTIONS.security, enabled: false } };

function findings(fixture: string): string[] {
  return describe_(lintFixture(fixture, quiet)).map((line) => line.slice(0, line.indexOf(']') + 1));
}

describe.each([
  ['rejected', REJECTED],
  ['bad-gateway', BAD_GATEWAY],
])('%s', (directory, expected) => {
  it('lists every file', () => {
    const files = fs.readdirSync(fixturePath(directory)).map((file) => file.replace(/\.Caddyfile$/, ''));
    expect(files.sort()).toEqual(Object.keys(expected).sort());
  });

  it.each(Object.entries(expected))('%s', (name, finding) => {
    expect(findings(`${directory}/${name}.Caddyfile`)).toEqual([finding]);
  });
});

describe('advice', () => {
  const messages = (body: string, options = {}): string[] =>
    lint(`:8080 {\n${body}\n}\n`, { ...quiet, ...options }).map((d) => (typeof d.message === 'string' ? d.message : d.message.value));

  it('says where the path of an upstream goes', () => {
    expect(messages('reverse_proxy localhost:9000/api')[0]).toContain('Use "localhost:9000" and add the path with "rewrite * /api{uri}".');
    expect(messages('forward_auth auth:9091/verify {\nuri /\n}')[0]).toContain('Use "auth:9091" and add the path with "uri /verify".');
    expect(messages('reverse_proxy unix:/run/app.sock')[0]).toContain('unix//run/app.sock');
    expect(messages('reverse_proxy /a/* /b/* app:80')[0]).toContain('only one matcher is allowed');
  });

  it('suggests a named matcher for several paths', () => {
    expect(messages('handle /a/* /b/* {\n}')[0]).toContain('(@name path /a/* /b/*)');
    expect(messages('handle * /b/* {\n}')[0]).toContain('(@name { … })');
  });

  it('leaves room for plugins', () => {
    expect(messages('reverse_proxy node/app:80 {\ntransport custom\n}')).toEqual([]);
    expect(messages('encode br gzip')).toEqual([]);
    expect(messages('encode brotli')[0]).toContain('ignore this if a plugin provides it');
    expect(messages('encode brotli', { ignoredDirectives: ['brotli'] })).toEqual([]);
    expect(messages('encode brotli', { unknownDirectives: false })).toEqual([]);
  });

  it('does not guess ports or arguments set elsewhere', () => {
    expect(lint('{\n\timport options\n}\nhttp://example.com:443 {\n}\n', { ...quiet, missingFiles: false }).map((d) => d.code)).not.toContain('site-address');
    expect(messages('handle {$MATCHERS} /b {\n}\nreverse_proxy {$UPSTREAM}/api')).toEqual([]);
  });
});
