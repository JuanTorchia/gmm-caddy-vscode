import { DiagnosticSeverity } from 'vscode-languageserver-types';
import { hostOf, isPasswordHash, isPublicName } from '../../server/src/validation/rules/securityRule';
import { DEFAULT_LINT_OPTIONS } from '../../server/src/validation/rules/shared';
import { codes, lint } from '../helpers/lint';

const BCRYPT = '$2a$14$Zkx19XLiW6VYouLHR5NmfOFU0z2GTNmpkT/5qqR7hx4IjWJPDhjvG';

describe('security lint', () => {
  it('reports an admin API on a public interface', () => {
    for (const address of [':2019', '0.0.0.0:2019', '203.0.113.5:2019', '[::]:2019']) {
      const [diagnostic] = lint(`{\n\tadmin ${address}\n}\n`);
      expect(diagnostic.code).toBe('sec-admin-exposed');
      expect(diagnostic.severity).toBe(DiagnosticSeverity.Warning);
    }
    expect(lint('{\n\tadmin :2019 {\n\t\torigins admin.example.com\n\t}\n}\n')[0].severity).toBe(DiagnosticSeverity.Information);
    for (const address of ['off', 'localhost:2019', '127.0.0.1:2019', '[::1]:2019', 'unix//run/caddy.sock', '{$ADMIN}']) {
      expect(codes(lint(`{\n\tadmin ${address}\n}\n`))).toEqual([]);
    }
  });

  it('reports plaintext basic_auth passwords, not hashes or placeholders', () => {
    expect(codes(lint('example.com {\n\tbasic_auth {\n\t\tbob hunter2\n\t}\n}\n'))).toEqual(['sec-basic-auth-plaintext']);
    expect(codes(lint(`example.com {\n\tbasic_auth /admin/* {\n\t\tbob ${BCRYPT}\n\t\talice {env.ALICE_HASH}\n\t}\n}\n`))).toEqual([]);
    expect(isPasswordHash(BCRYPT)).toBe(true);
    expect(isPasswordHash(Buffer.from(BCRYPT).toString('base64'))).toBe(true);
    expect(isPasswordHash('$argon2id$v=19$m=47104,t=1,p=1$c2FsdA$aGFzaA')).toBe(true);
    expect(isPasswordHash('correct horse')).toBe(false);
  });

  it('reports tls internal and local_certs on public names only', () => {
    expect(codes(lint('shop.example.dev {\n\ttls internal\n}\n'))).toEqual(['sec-internal-ca-public']);
    expect(codes(lint('{\n\tlocal_certs\n}\nshop.example.dev {\n}\n'))).toEqual(['sec-internal-ca-public']);
    expect(codes(lint('nas.lan, app.internal, example.com, localhost, 192.168.1.10 {\n\ttls internal\n}\n'))).toEqual([]);
    expect(isPublicName('shop.example.dev')).toBe(true);
    for (const host of ['pihole.home', 'printer.home.arpa', 'example.org', 'www.example.com', 'my.test', '10.0.0.1', 'localhost']) expect(isPublicName(host)).toBe(false);
  });

  it('reports on-demand TLS without an ask endpoint', () => {
    expect(codes(lint(':443 {\n\ttls {\n\t\ton_demand\n\t}\n}\n'))).toEqual(['sec-on-demand-unrestricted']);
    expect(codes(lint('{\n\ton_demand_tls {\n\t\task http://localhost:9123/ask\n\t}\n}\n:443 {\n\ttls {\n\t\ton_demand\n\t}\n}\n'))).toEqual([]);
    expect(codes(lint('import global.caddy\n:443 {\n\ttls {\n\t\ton_demand\n\t}\n}\n'))).toEqual([]);
  });

  it('reports upstreams taken from the Host header', () => {
    expect(codes(lint('example.com {\n\treverse_proxy {host}:8080\n}\n'))).toEqual(['sec-proxy-host-placeholder']);
    expect(codes(lint('example.com {\n\treverse_proxy {\n\t\tto http://{http.request.host}\n\t}\n}\n'))).toEqual(['sec-proxy-host-placeholder']);
    expect(codes(lint('example.com {\n\treverse_proxy {upstream}\n}\n'))).toEqual([]);
  });

  it('never reports missing hardening headers', () => {
    expect(codes(lint('example.com {\n\tfile_server browse\n}\n'))).toEqual([]);
  });

  it('honors the settings', () => {
    const text = '{\n\tadmin :2019\n}\n';
    expect(codes(lint(text, { security: { ...DEFAULT_LINT_OPTIONS.security, enabled: false } }))).toEqual([]);
    expect(codes(lint(text, { security: { ...DEFAULT_LINT_OPTIONS.security, disabledRules: ['sec-admin-exposed'] } }))).toEqual([]);
  });

  it('extracts hosts from addresses', () => {
    expect(hostOf('https://a.example.com:8443/path')).toBe('a.example.com');
    expect(hostOf('[::1]:2019')).toBe('::1');
    expect(hostOf(':80')).toBe('');
  });
});
