import { X509Certificate } from 'crypto';
import { Diagnostic, DiagnosticSeverity } from 'vscode-languageserver-types';
import { chainProblem, commonName, daysLeft, sanCoversName, serverNameHosts, subjectAltNames, validToDate } from '../../certificates/analysis';
import { CertificateLoader } from '../../certificates/certificateLoader';
import { ContextResolver } from '../../catalog/context';
import { Statement, Token } from '../../parser/ast';
import { CertificatePair, certificatePairs } from '../references';
import { hostOf } from './securityRule';
import { Codes, diagnostic, Rule, RuleContext } from './shared';

/**
 * Inspects the certificate and key of `tls <cert_file> <key_file>` (inside the
 * workspace only, unless allowed): expiry, key match, served chain and the site
 * addresses the certificate must cover.
 */
export const certificateRule: Rule = (context) => {
  const { options, paths, document, contexts } = context;
  if (!options.certificates.diagnostics || !paths) return [];
  const loader = new CertificateLoader(paths, options.certificates);
  const diagnostics: Diagnostic[] = [];
  for (const pair of certificatePairs(document, contexts)) {
    const loaded = loader.certificates(pair.certificate.value);
    if (!loaded) continue;
    const [leaf, ...rest] = loaded.certificates;
    diagnostics.push(...expiry(context, pair.certificate, leaf, 'Certificate'));
    for (const other of rest) diagnostics.push(...expiry(context, pair.certificate, other, `Chain certificate "${commonName(other)}"`));
    diagnostics.push(...chain(pair.certificate, loaded.certificates), ...keyMatch(loader, pair.key, leaf), ...siteNames(contexts, pair, leaf));
  }
  return diagnostics;
};

function expiry({ now, options }: RuleContext, arg: Token, certificate: X509Certificate, label: string): Diagnostic[] {
  const days = daysLeft(certificate, now);
  const expires = validToDate(certificate);
  const date = expires.toISOString().slice(0, 10);
  const who = `(${commonName(certificate)})`;
  if (expires.getTime() <= now.getTime()) {
    return [diagnostic(arg.range, `${label} expired on ${date} ${who}.`, Codes.certExpired, DiagnosticSeverity.Warning)];
  }
  if (days > options.certificates.expiryWarningDays) return [];
  const when = days === 0 ? 'today' : `in ${days} day${days === 1 ? '' : 's'}`;
  return [diagnostic(arg.range, `${label} expires ${when}, on ${date} ${who}. Caddy does not renew certificates it loads from files.`, Codes.certExpiring, DiagnosticSeverity.Warning)];
}

function chain(arg: Token, certificates: readonly X509Certificate[]): Diagnostic[] {
  const problem = chainProblem(certificates);
  if (!problem) return [];
  if (problem.kind === 'order') {
    const expected = problem.expected.map((c) => `"${commonName(c)}"`).join(' → ');
    return [diagnostic(arg.range, `The certificates are out of order; Caddy sends them as written. Expected: ${expected}.`, Codes.certChainOrder, DiagnosticSeverity.Information)];
  }
  return [
    diagnostic(
      arg.range,
      `The issuer "${problem.missingIssuer}" is not in this file, so clients that do not already have the intermediate certificate cannot build the chain. Use the full chain (leaf first, then intermediates), e.g. fullchain.pem.`,
      Codes.certChainIncomplete,
      DiagnosticSeverity.Information
    ),
  ];
}

function keyMatch(loader: CertificateLoader, keyArg: Token, leaf: X509Certificate): Diagnostic[] {
  const key = loader.privateKey(keyArg.value);
  if (!key || key.kind === 'invalid') return [];
  if (key.kind === 'encrypted') {
    return [diagnostic(keyArg.range, 'The private key is encrypted, so it cannot be checked against the certificate (Caddy cannot load encrypted keys either).', Codes.certKeyUnverifiable, DiagnosticSeverity.Information)];
  }
  if (leaf.checkPrivateKey(key.key)) return [];
  return [diagnostic(keyArg.range, `This private key does not belong to the certificate "${commonName(leaf)}"; Caddy fails to load the pair ("private key does not match public key").`, Codes.certKeyMismatch, DiagnosticSeverity.Error)];
}

/** Addresses of the site holding the `tls` directive that the certificate does not cover. */
function siteNames(contexts: ContextResolver, pair: CertificatePair, leaf: X509Certificate): Diagnostic[] {
  const site = siteOf(contexts, pair.statement);
  if (!site) return [];
  const { role } = contexts.get(site);
  if (role.kind !== 'site') return [];
  const sans = subjectAltNames(leaf);
  const diagnostics: Diagnostic[] = [];
  for (const address of role.addresses) {
    const hosts = serverNameHosts(hostOf(address.value));
    if (!hosts || hosts.every((host) => sanCoversName(sans, host))) continue;
    const names = [...sans.dns, ...sans.ip];
    diagnostics.push(
      diagnostic(
        address.range,
        `"${address.value}" is not in the subject alternative names of ${pair.certificate.value} (${names.length > 0 ? names.join(', ') : 'none'}); browsers will reject it.`,
        Codes.certNameMismatch,
        DiagnosticSeverity.Warning
      )
    );
  }
  return diagnostics;
}

function siteOf(contexts: ContextResolver, statement: Statement): Statement | undefined {
  if (contexts.shape === 'single-site') return contexts.sites()[0];
  let root: Statement = statement;
  while (root.parent) root = root.parent;
  return root;
}
