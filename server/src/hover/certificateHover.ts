import * as path from 'path';
import { X509Certificate } from 'crypto';
import { pathToFileURL } from 'url';
import { Hover, MarkupKind, Position } from 'vscode-languageserver-types';
import { commonName, daysLeft, formatName, validFromDate, validToDate } from '../certificates/analysis';
import { describeKey } from '../certificates/certificateFile';
import { CertificateLoader } from '../certificates/certificateLoader';
import { OPEN_IN_CERTVIEW_COMMAND } from '../codelens/certificateLens';
import { ContextResolver } from '../catalog/context';
import { contains, statementAt } from '../parser/parser';
import { caRootReferences, certificatePair } from '../validation/references';

/**
 * Summary of the certificate or key file under the cursor: subject, SANs, issuer,
 * validity and chain. Key files only show their type and whether they match the
 * paired certificate — never their content.
 */
export function provideCertificateHover(contexts: ContextResolver, position: Position, loader: CertificateLoader, now: Date = new Date()): Hover | null {
  const { line, character } = position;
  const statement = statementAt(contexts.document.statements, line, character);
  if (!statement) return null;
  const pair = certificatePair(statement, contexts);
  let value: string | undefined;
  let range;
  if (pair && contains(pair.certificate.range, line, character)) {
    value = certificateHover(pair.certificate.value, loader, now);
    range = pair.certificate.range;
  } else if (pair && contains(pair.key.range, line, character)) {
    value = keyHover(pair.key.value, pair.certificate.value, loader);
    range = pair.key.range;
  } else {
    const caRoot = caRootReferences(contexts.document, contexts).find((t) => contains(t.range, line, character));
    if (caRoot) {
      value = certificateHover(caRoot.value, loader, now);
      range = caRoot.range;
    }
  }
  return value && range ? { contents: { kind: MarkupKind.Markdown, value }, range } : null;
}

function certificateHover(reference: string, loader: CertificateLoader, now: Date): string | undefined {
  const loaded = loader.certificates(reference);
  if (!loaded) return undefined;
  const [first, ...rest] = loaded.certificates;
  const count = loaded.certificates.length;
  const lines = [`**Certificate** \`${path.basename(loaded.file).replace(/`/g, '')}\`${count > 1 ? ` · ${count} certificates` : ''}`, '', ...summary(first, now)];
  if (rest.length > 0) lines.push('', `**Chain:** ${loaded.certificates.map((c) => escape(commonName(c))).join(' → ')}`);
  const args = encodeURIComponent(JSON.stringify([pathToFileURL(loaded.file).toString()]));
  lines.push('', `[Open in CertView](command:${OPEN_IN_CERTVIEW_COMMAND}?${args})`);
  return lines.join('\n');
}

function summary(certificate: X509Certificate, now: Date): string[] {
  const days = daysLeft(certificate, now);
  const expires = validToDate(certificate);
  const expired = expires.getTime() <= now.getTime();
  const remaining = expired ? `**expired ${-days} day${-days === 1 ? '' : 's'} ago**` : `${days} day${days === 1 ? '' : 's'} left`;
  const sans = (certificate.subjectAltName ?? '').replace(/IP Address:/g, 'IP:');
  return [
    '| | |',
    '| --- | --- |',
    `| Subject | ${escape(formatName(certificate.subject))} |`,
    `| SAN | ${sans ? escape(sans) : '—'} |`,
    `| Issuer | ${escape(formatName(certificate.issuer))} |`,
    `| Valid from | ${day(validFromDate(certificate))} |`,
    `| Expires | ${day(expires)} (${remaining}) |`,
    `| Key | ${describeKey(certificate.publicKey)} |`,
  ];
}

function keyHover(keyReference: string, certificateReference: string, loader: CertificateLoader): string | undefined {
  const key = loader.privateKey(keyReference);
  if (!key || key.kind === 'invalid') return undefined;
  if (key.kind === 'encrypted') return '**Private key** · encrypted (cannot be checked against the certificate)';
  const certificate = loader.certificates(certificateReference)?.certificates[0];
  const match =
    certificate === undefined ? '' : certificate.checkPrivateKey(key.key) ? ` · matches "${escape(commonName(certificate))}"` : ` · **does not match "${escape(commonName(certificate))}"**`;
  return `**Private key** · ${key.description}${match}`;
}

function day(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Certificate fields are attacker-controlled text inside trusted markdown: escape every markdown character. */
function escape(text: string): string {
  return text.replace(/[\\`*_{}[\]()<>#+!|~&-]/g, '\\$&').replace(/\r?\n/g, ' ');
}
