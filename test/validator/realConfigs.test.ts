import * as fs from 'fs';
import * as path from 'path';
import { DiagnosticSeverity } from 'vscode-languageserver-types';
import { DEFAULT_LINT_OPTIONS } from '../../server/src/validation/rules/shared';
import { codes, describe_, FIXTURES, lintFixture } from '../helpers/lint';

function filesUnder(relative: string): string[] {
  return fs
    .readdirSync(path.join(FIXTURES, relative), { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('Caddyfile'))
    .map((entry) => path.relative(FIXTURES, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
    .sort();
}

/**
 * Every file here is accepted by `caddy adapt` of the caddy:2 image (scripts/check-with-caddy.sh):
 * - valid/adapt: the Caddyfile half of Caddy's own adapter tests (caddytest/integration/caddyfile_adapt),
 * - valid/docs: every complete Caddyfile example of the caddyserver.com docs,
 * - valid/projects: Caddyfiles shipped by popular projects (Hoppscotch, Authelia, authentik, caddyserver.com, Pi-hole),
 * - valid/arguments: the accepted side of the block, upstream and argument rules (caddyParity.test.ts).
 * Only the documented deprecation and the TLS and security settings these files test on
 * purpose may produce diagnostics.
 */
const VALID = [...filesUnder('valid/adapt'), ...filesUnder('valid/docs'), ...filesUnder('valid/projects'), ...filesUnder('valid/arguments')];

const LEGACY_ARGS = 'valid/adapt/import_inside_named_route_args.Caddyfile';

describe('real-world Caddyfiles produce no unexpected diagnostics', () => {
  it('covers the adapter tests, the docs examples and real projects', () => {
    expect(VALID.length).toBeGreaterThan(380);
  });

  it.each(VALID)('%s', (fixture) => {
    const quiet = { missingFiles: false, tls: { ...DEFAULT_LINT_OPTIONS.tls, enabled: false }, security: { ...DEFAULT_LINT_OPTIONS.security, enabled: false } };
    const expected = fixture === LEGACY_ARGS ? ['2:11 [deprecated-snippet-argument] {args.0} is deprecated. Use {args[0]} instead.'] : [];
    expect(describe_(lintFixture(fixture, quiet))).toEqual(expected);
  });
});

/** Every expected finding in the valid corpus with all lints enabled. */
const EXPECTED: Record<string, string[]> = {
  [LEGACY_ARGS]: ['deprecated-snippet-argument'],
  'valid/adapt/enable_tls_for_catch_all_site.Caddyfile': ['sec-on-demand-unrestricted'],
  'valid/adapt/reverse_proxy_port_range.Caddyfile': ['sec-proxy-host-placeholder'],
  'valid/adapt/tls_automation_policies_1.Caddyfile': ['sec-on-demand-unrestricted'],
  'valid/adapt/tls_automation_policies_2.Caddyfile': ['sec-on-demand-unrestricted'],
  'valid/adapt/tls_automation_policies_5.Caddyfile': ['sec-on-demand-unrestricted'],
  'valid/adapt/tls_automation_wildcard_shadowing_merge_reverse.Caddyfile': ['sec-internal-ca-public'],
  'valid/adapt/tls_client_auth_wildcard_not_inherited_by_specific_host.Caddyfile': ['sec-client-auth-not-inherited'],
  'valid/adapt/tls_client_auth_wildcard_shield_preserves_other_settings.Caddyfile': ['sec-client-auth-not-inherited'],
  'valid/adapt/tls_client_auth_wildcards_shield_each_covering_policy.Caddyfile': ['sec-client-auth-not-inherited', 'sec-client-auth-not-inherited'],
  'valid/docs/options-10.Caddyfile': ['sec-admin-exposed'],
  'valid/docs/options-7.Caddyfile': ['sec-admin-exposed'],
  'valid/docs/reverse_proxy-6.Caddyfile': ['tls-insecure-skip-verify'],
  'valid/docs/tls-2.Caddyfile': ['sec-on-demand-unrestricted'],
  'valid/projects/authelia-suite.Caddyfile': ['tls-insecure-skip-verify'],
};

describe('a config split across imported files produces no diagnostics', () => {
  // Caddyfile imports snippets.caddy and sites/*; sites/example.caddy uses the snippet of snippets.caddy.
  const files = ['Caddyfile', 'snippets.caddy', 'sites/example.caddy'].map((file) => `valid/projects/split-config/${file}`);
  it.each(files)('%s', (fixture) => {
    expect(describe_(lintFixture(fixture))).toEqual([]);
  });
});

describe('all lints on the real-world corpus', () => {
  it.each(VALID)('%s', (fixture) => {
    expect(codes(lintFixture(fixture, { missingFiles: false }))).toEqual(EXPECTED[fixture] ?? []);
  });
});

describe('Caddyfiles that need plugins', () => {
  const KNOWN_PLUGINS = ['plugins/frankenphp.Caddyfile', 'plugins/symfony-docker-frankenphp.Caddyfile'];

  it.each(KNOWN_PLUGINS)('%s, built on common plugins, is fully checked without diagnostics', (fixture) => {
    expect(describe_(lintFixture(fixture, { missingFiles: false }))).toEqual([]);
  });

  it.each(filesUnder('plugins').filter((fixture) => !KNOWN_PLUGINS.includes(fixture)))('%s only gets plugin warnings', (fixture) => {
    const diagnostics = lintFixture(fixture, { missingFiles: false });
    expect(diagnostics.length).toBeGreaterThan(0);
    expect(diagnostics.filter((d) => d.severity === DiagnosticSeverity.Error).map((d) => d.message)).toEqual([]);
  });
});
