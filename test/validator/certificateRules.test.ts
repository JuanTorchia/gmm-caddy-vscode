import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { DiagnosticSeverity } from 'vscode-languageserver-types';
import { DEFAULT_CERTIFICATE_OPTIONS } from '../../server/src/certificates/options';
import { DEFAULT_LINT_OPTIONS, LintOptions } from '../../server/src/validation/rules/shared';
import { writeTestPki } from '../helpers/certificates';
import { codes, describe_, fixturePath, lint, NOW } from '../helpers/lint';

let pki: string;
let CONF: string;
beforeAll(() => {
  pki = writeTestPki();
  CONF = path.join(pki, 'Caddyfile');
});
afterAll(() => fs.rmSync(pki, { recursive: true, force: true }));
const certOptions = (overrides: Partial<typeof DEFAULT_CERTIFICATE_OPTIONS>): Partial<LintOptions> => ({
  missingFiles: false,
  tls: { ...DEFAULT_LINT_OPTIONS.tls, enabled: false },
  certificates: { ...DEFAULT_CERTIFICATE_OPTIONS, ...overrides },
});
const quiet = certOptions({});
const lintSite = (tls: string, options: Partial<LintOptions> = quiet, now: Date = NOW, address = 'example.test, www.example.test'): ReturnType<typeof lint> =>
  lint(`${address} {\n\t${tls}\n}\n`, options, CONF, now, [pki, fixturePath('certs')]);

describe('valid certificate pairs', () => {
  it('reports nothing for a full chain, its key and covered addresses', () => {
    expect(describe_(lintSite('tls fullchain.pem leaf.key', quiet, NOW, 'example.test, https://www.example.test:443, v1.api.example.test, 192.0.2.10, :8443'))).toEqual([]);
  });
});

describe('expiry', () => {
  it('warns when the certificate expires within the configured days', () => {
    const [d] = lintSite('tls fullchain.pem leaf.key', quiet, new Date('2026-12-03T00:00:00Z'));
    expect(d).toMatchObject({ code: 'cert-expiring', severity: DiagnosticSeverity.Warning });
    expect(d.message).toBe('Certificate expires in 29 days, on 2027-01-01 (example.test). Caddy does not renew certificates it loads from files.');
    expect(lintSite('tls fullchain.pem leaf.key', certOptions({ expiryWarningDays: 10 }), new Date('2026-12-03T00:00:00Z'))).toEqual([]);
  });

  it('reports expired certificates, also in the chain', () => {
    const [d] = lintSite('tls expired-selfsigned.pem rsa.key', quiet, NOW, 'localhost');
    expect(d).toMatchObject({ code: 'cert-expired', severity: DiagnosticSeverity.Warning });
    expect(d.message).toBe('Certificate expired on 2021-01-01 (legacy.example.test).');
    expect(codes(lintSite('tls fullchain.pem leaf.key', quiet, new Date('2126-01-01T00:00:00Z')))).toEqual(['cert-expired', 'cert-expired']);
  });
});

describe('private keys', () => {
  it('reports a key that does not match its certificate', () => {
    const [d] = lintSite('tls fullchain.pem other.key');
    expect(d).toMatchObject({ code: 'cert-key-mismatch', severity: DiagnosticSeverity.Error });
    expect(d.range.start.character).toBe(19);
  });

  it('cannot verify an encrypted key and never shows key material', () => {
    expect(lintSite('tls fullchain.pem encrypted.key')[0]).toMatchObject({ code: 'cert-key-unverifiable' });
    const key = fs.readFileSync(path.join(pki, 'other.key'), 'utf8').split('\n')[1];
    const messages = lintSite('tls fullchain.pem other.key').map((d) => (typeof d.message === 'string' ? d.message : d.message.value));
    expect(messages.join('\n')).not.toContain(key.slice(0, 16));
  });
});

describe('site addresses', () => {
  it('reports addresses outside the SANs', () => {
    const diagnostics = lintSite('tls fullchain.pem leaf.key', quiet, NOW, 'example.test, shop.example.test, a.b.api.example.test');
    expect(codes(diagnostics)).toEqual(['cert-name-mismatch', 'cert-name-mismatch']);
    expect(diagnostics[0].message).toBe(
      '"shop.example.test" is not in the subject alternative names of fullchain.pem (example.test, www.example.test, *.api.example.test, 192.0.2.10); browsers will reject it.'
    );
  });
});

describe('served chain', () => {
  it('reports a leaf without its intermediate and a chain out of order', () => {
    expect(lintSite('tls leaf.pem leaf.key')[0]).toMatchObject({ code: 'cert-chain-incomplete', severity: DiagnosticSeverity.Information });
    const [d] = lintSite('tls reversed.pem leaf.key');
    expect(d).toMatchObject({ code: 'cert-chain-order' });
    expect(d.message).toContain('Expected: "example.test" → "GMM Test Intermediate CA".');
  });

  it('accepts self-signed certificates', () => {
    const diagnostics = lintSite(`tls ${fixturePath('certs/ssl/example.pem')} missing.key`, quiet, NOW, 'localhost');
    expect(codes(diagnostics)).toEqual([]);
  });
});

describe('missing files', () => {
  it('reports certificate, key and ca_root files that are not there', () => {
    const options = { ...quiet, missingFiles: true };
    expect(codes(lintSite('tls missing.pem missing.key', options))).toEqual(['missing-certificate', 'missing-certificate']);
    expect(codes(lint('example.test {\n\ttls {\n\t\tca_root /etc/caddy/ca.pem\n\t}\n}\n', options, CONF, NOW, [pki]))).toEqual(['missing-certificate']);
    expect(codes(lintSite('tls {$CERT} {$KEY}', options))).toEqual([]);
    expect(codes(lintSite('tls admin@example.test', options))).toEqual([]);
  });
});

describe('workspace boundary and switches', () => {
  it('stays silent for files outside the workspace unless allowed', () => {
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'caddy-certs-'));
    try {
      const file = path.join(outside, 'expired.pem');
      fs.copyFileSync(path.join(pki, 'expired-selfsigned.pem'), file);
      expect(lintSite(`tls ${file} rsa.key`, quiet, NOW, 'localhost')).toEqual([]);
      expect(codes(lintSite(`tls ${file} rsa.key`, certOptions({ allowOutsideWorkspace: true }), NOW, 'localhost'))).toEqual(['cert-expired']);
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });

  it('turns off with caddy.certificates.diagnostics and ignores untitled documents', () => {
    expect(lintSite('tls expired-selfsigned.pem rsa.key', certOptions({ diagnostics: false }), NOW, 'localhost')).toEqual([]);
    expect(lint('legacy.example.test {\n\ttls expired-selfsigned.pem rsa.key\n}\n', quiet)).toEqual([]);
  });

  it('honors gmm-lint-disable-next-line comments', () => {
    expect(lintSite('# gmm-lint-disable-next-line cert-expired\n\ttls expired-selfsigned.pem rsa.key', quiet, NOW, 'localhost')).toEqual([]);
  });

  it('ignores files that are not certificates or keys', () => {
    expect(lintSite('tls Caddyfile Caddyfile')).toEqual([]);
  });
});
