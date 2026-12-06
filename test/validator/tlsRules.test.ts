import { DiagnosticSeverity } from 'vscode-languageserver-types';
import { DEFAULT_LINT_OPTIONS, LintOptions } from '../../server/src/validation/rules/shared';
import { codes, describe_, lint, lintFixture } from '../helpers/lint';

const site = (body: string): string => `example.com {\n${body}\n}\n`;
const tlsBlock = (body: string): string => site(`\ttls {\n${body}\n\t}`);
const modern: Partial<LintOptions> = { tls: { ...DEFAULT_LINT_OPTIONS.tls, profile: 'modern' } };

describe('TLS lint', () => {
  it('is silent on Caddy defaults and profile-compliant settings', () => {
    expect(codes(lint(site('\ttls admin@example.com')))).toEqual([]);
    expect(codes(lint(tlsBlock('\t\tprotocols tls1.2 tls1.3\n\t\tciphers TLS_ECDHE_ECDSA_WITH_AES_128_GCM_SHA256 TLS_AES_128_GCM_SHA256')))).toEqual([]);
  });

  it('is silent on Caddyfiles that follow each Mozilla profile', () => {
    expect(describe_(lintFixture('mozilla/intermediate.Caddyfile'))).toEqual([]);
    expect(describe_(lintFixture('mozilla/modern.Caddyfile', modern))).toEqual([]);
  });

  it('reports deprecated protocols with a quick fix to the profile minimum', () => {
    const [diagnostic] = lint(tlsBlock('\t\tprotocols tls1.0'));
    expect(diagnostic.code).toBe('tls-weak-protocol');
    expect(diagnostic.severity).toBe(DiagnosticSeverity.Warning);
    expect(diagnostic.message).toContain('tls1.0 and tls1.1');
    expect(diagnostic.data).toMatchObject({ newText: 'tls1.2' });
    expect(codes(lint(tlsBlock('\t\tprotocols tls1.1 tls1.1')))).toEqual(['tls-weak-protocol']);
  });

  it('reports TLS 1.2 under the modern profile', () => {
    const [diagnostic] = lint(tlsBlock('\t\tprotocols tls1.2'), modern);
    expect(diagnostic.code).toBe('tls-protocol-not-in-profile');
    expect(diagnostic.data).toMatchObject({ newText: 'tls1.3' });
  });

  it('reports weak cipher suites and suites outside the profile', () => {
    const diagnostics = lint(tlsBlock('\t\tciphers TLS_ECDHE_RSA_WITH_3DES_EDE_CBC_SHA TLS_ECDHE_RSA_WITH_AES_128_CBC_SHA TLS_RSA_WITH_AES_128_GCM_SHA256'));
    expect(describe_(diagnostics)[0]).toContain('[tls-weak-cipher] Weak cipher suites enabled: TLS_ECDHE_RSA_WITH_3DES_EDE_CBC_SHA (3DES), TLS_ECDHE_RSA_WITH_AES_128_CBC_SHA (CBC with SHA-1), TLS_RSA_WITH_AES_128_GCM_SHA256');
    expect(codes(lint(tlsBlock('\t\tciphers TLS_ECDHE_RSA_WITH_AES_128_GCM_SHA256'), modern))).toEqual(['tls-cipher-not-in-profile']);
  });

  it('reports NULL cipher suites whether NULL ends the name or precedes another component', () => {
    const diagnostics = lint(tlsBlock('\t\tciphers TLS_ECDH_ANON_WITH_NULL TLS_ECDH_ANON_WITH_NULL_SHA'));
    expect(describe_(diagnostics)[0]).toContain('TLS_ECDH_ANON_WITH_NULL (NULL), TLS_ECDH_ANON_WITH_NULL_SHA (NULL)');
  });

  it('reports the TLS key log and skipped upstream verification', () => {
    expect(codes(lint(tlsBlock('\t\tinsecure_secrets_log /tmp/keys.log')))).toEqual(['tls-secrets-log']);
    expect(codes(lint(site('\treverse_proxy https://app {\n\t\ttransport http {\n\t\t\ttls_insecure_skip_verify\n\t\t}\n\t}')))).toEqual(['tls-insecure-skip-verify']);
  });

  it('reports a short HSTS max-age, inline or in a header block, with a quick fix', () => {
    const [inline] = lint(site('\theader Strict-Transport-Security "max-age=31536000"'));
    expect(inline.code).toBe('tls-hsts-short-max-age');
    expect(inline.data).toMatchObject({ newText: '63072000' });
    expect(codes(lint(site('\theader {\n\t\tStrict-Transport-Security max-age=3600\n\t}')))).toEqual(['tls-hsts-short-max-age']);
    expect(codes(lint(site('\theader /api/* >Strict-Transport-Security "max-age=63072000; includeSubDomains"')))).toEqual([]);
  });

  it('never reports a missing HSTS header', () => {
    expect(codes(lint(site('\treverse_proxy app:8080')))).toEqual([]);
  });

  it('skips placeholders and honors the settings', () => {
    expect(codes(lint(tlsBlock('\t\tprotocols {$TLS_MIN}')))).toEqual([]);
    expect(codes(lint(tlsBlock('\t\tprotocols tls1.0'), { tls: { ...DEFAULT_LINT_OPTIONS.tls, enabled: false } }))).toEqual([]);
    expect(codes(lint(tlsBlock('\t\tprotocols tls1.0'), { tls: { ...DEFAULT_LINT_OPTIONS.tls, disabledRules: ['tls-weak-protocol'] } }))).toEqual([]);
  });
});
