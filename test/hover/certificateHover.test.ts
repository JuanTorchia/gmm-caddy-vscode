import * as fs from 'fs';
import * as path from 'path';
import { pathToFileURL } from 'url';
import { generateKeyPairSync } from 'crypto';
import { getCatalog } from '../../server/src/catalog/catalog';
import { ContextResolver } from '../../server/src/catalog/context';
import { CertificateLoader } from '../../server/src/certificates/certificateLoader';
import { DEFAULT_CERTIFICATE_OPTIONS } from '../../server/src/certificates/options';
import { provideCertificateLenses } from '../../server/src/codelens/certificateLens';
import { provideCertificateHover } from '../../server/src/hover/certificateHover';
import { PathResolver } from '../../server/src/navigation/pathResolver';
import { parseCaddyfile } from '../../server/src/parser/parser';
import { createCertificate, writeTestPki } from '../helpers/certificates';
import { NOW } from '../helpers/lint';

let pki: string;
let CONF: string;
let loader: CertificateLoader;
beforeAll(() => {
  pki = writeTestPki();
  CONF = path.join(pki, 'Caddyfile');
  loader = new CertificateLoader(new PathResolver(CONF, [pki]), DEFAULT_CERTIFICATE_OPTIONS);
});
afterAll(() => fs.rmSync(pki, { recursive: true, force: true }));

const contextsOf = (text: string): ContextResolver => new ContextResolver(getCatalog(), parseCaddyfile(text, pathToFileURL(CONF).toString()));
const site = (tls: string): string => `example.test {\n\t${tls}\n}\n`;

/** Hover over the given word of line 1 of a site whose second line is `tls …`. */
const hoverAt = (tls: string, word: string): string | undefined => {
  const character = `\t${tls}`.indexOf(word) + 1;
  const hover = provideCertificateHover(contextsOf(site(tls)), { line: 1, character }, loader, NOW);
  return hover ? (hover.contents as { value: string }).value : undefined;
};

describe('certificate hover', () => {
  it('summarizes the served certificate and its chain', () => {
    const value = hoverAt('tls fullchain.pem leaf.key', 'fullchain')!;
    expect(value).toContain('**Certificate** `fullchain.pem` · 2 certificates');
    expect(value).toContain('| Subject | CN=example.test, O=GMM Test |');
    expect(value).toContain('| SAN | DNS:example.test, DNS:www.example.test, DNS:\\*.api.example.test, IP:192.0.2.10 |');
    expect(value).toContain('| Issuer | CN=GMM Test Intermediate CA, O=GMM Test |');
    expect(value).toContain('| Expires | 2027-01-01 (214 days left) |');
    expect(value).toContain('| Key | EC P-256 |');
    expect(value).toContain('**Chain:** example.test → GMM Test Intermediate CA');
    expect(value).toMatch(/\[Open in CertView\]\(command:caddy\.openInCertView\?%5B%22file%3A.*fullchain\.pem%22%5D\)/);
  });

  it('escapes certificate fields so they cannot inject links into the trusted hover', () => {
    const key = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey;
    const evil = '[x](command:workbench.action.terminal.new) <img> # `y`';
    fs.writeFileSync(path.join(pki, 'evil.pem'), createCertificate({ commonName: evil, key, notBefore: '2026-01-01', notAfter: '2027-01-01', sans: ['a.test'] }));
    const value = hoverAt('tls evil.pem leaf.key', 'evil')!;
    expect(value).toContain('| Subject | CN=\\[x\\]\\(command:workbench.action.terminal.new\\) ');
    expect(value).not.toContain('](command:workbench');
  });

  it('flags expired certificates', () => {
    expect(hoverAt('tls expired-selfsigned.pem rsa.key', 'expired')).toContain('**expired 1977 days ago**');
  });

  it('describes keys and whether they match, never their content', () => {
    expect(hoverAt('tls fullchain.pem leaf.key', 'leaf.key')).toBe('**Private key** · EC P-256 · matches "example.test"');
    expect(hoverAt('tls fullchain.pem other.key', 'other.key')).toBe('**Private key** · EC P-256 · **does not match "example.test"**');
    expect(hoverAt('tls fullchain.pem encrypted.key', 'encrypted')).toBe('**Private key** · encrypted (cannot be checked against the certificate)');
    expect(hoverAt('tls missing.pem rsa.key', 'rsa')).toBe('**Private key** · RSA 2048-bit');
    const material = fs.readFileSync(path.join(pki, 'leaf.key'), 'utf8').split('\n')[1].slice(0, 16);
    expect(hoverAt('tls fullchain.pem leaf.key', 'leaf.key')).not.toContain(material);
  });

  it('covers ca_root and stays silent elsewhere', () => {
    const text = 'example.test {\n\ttls {\n\t\tca_root intermediate.pem\n\t}\n}\n';
    const hover = provideCertificateHover(contextsOf(text), { line: 2, character: 12 }, loader, NOW);
    expect((hover!.contents as { value: string }).value).toContain('GMM Test Intermediate CA');
    expect(hoverAt('tls missing.pem leaf.key', 'missing')).toBeUndefined();
    expect(hoverAt('tls admin@example.test', 'admin')).toBeUndefined();
    expect(provideCertificateHover(contextsOf(site('tls fullchain.pem leaf.key')), { line: 1, character: 2 }, loader)).toBeNull();
  });
});

describe('certificate CodeLens', () => {
  const lensTitles = (text: string, now = NOW): string[] =>
    provideCertificateLenses(contextsOf(text), new PathResolver(CONF, [pki]), loader, now).map((lens) => lens.command!.title);

  it('adds the expiry of served certificates', () => {
    expect(lensTitles('example.test {\n\ttls fullchain.pem leaf.key {\n\t\tca_root intermediate.pem\n\t}\n}\n')).toEqual([
      '$(shield) Open in CertView · expires in 214 days',
      '$(shield) Open in CertView',
    ]);
    expect(lensTitles(site('tls expired-selfsigned.pem rsa.key'))).toEqual(['$(shield) Open in CertView · expired']);
    expect(lensTitles(site('tls fullchain.pem leaf.key'), new Date('2026-12-31T00:00:00Z'))).toEqual(['$(shield) Open in CertView · expires in 1 day']);
    expect(lensTitles(site('tls fullchain.pem leaf.key'), new Date('2026-12-31T12:00:00Z'))).toEqual(['$(shield) Open in CertView · expires today']);
    expect(lensTitles(site('tls missing.pem leaf.key'))).toEqual([]);
  });
});
