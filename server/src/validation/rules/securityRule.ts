import { isIP } from 'net';
import tlds from '../../data/tlds.json';
import { Diagnostic, DiagnosticSeverity } from 'vscode-languageserver-types';
import { nameOf, Statement, Token } from '../../parser/ast';
import { walk } from '../../parser/parser';
import { Codes, diagnostic, isDynamic, Rule, RuleContext } from './shared';

/** Delegated top-level domains (IANA): only names under them can get a publicly trusted certificate. */
const TLDS: ReadonlySet<string> = new Set(tlds);
/** Reserved for documentation (RFC 2606) or local use (RFC 8375). */
const RESERVED_SUFFIXES = ['example.com', 'example.net', 'example.org', 'home.arpa'];
const HOST_PLACEHOLDERS = /\{(?:host|hostport|http\.request\.host|http\.request\.hostport|header\.host|http\.request\.header\.host)\}/i;

/**
 * Caddy misconfigurations that expose control or credentials (docs/security-lint.md).
 * Caddy is secure by default, so every rule fires only on what the file itself
 * changes; a missing hardening header is never reported.
 */
export const securityRule: Rule = (context) => {
  const { security } = context.options;
  if (!security.enabled) return [];
  const diagnostics: Diagnostic[] = [];
  const statements = [...walk(context.document.statements)];
  for (const statement of statements) {
    const { role } = context.contexts.get(statement);
    const name = nameOf(statement);
    if (role.kind === 'global-option' && name === 'admin') diagnostics.push(...adminExposed(statement));
    if (role.kind === 'directive' && (name === 'basic_auth' || name === 'basicauth')) diagnostics.push(...plaintextPasswords(statement));
    if (role.kind === 'directive' && name === 'reverse_proxy') diagnostics.push(...hostFromClient(statement));
  }
  diagnostics.push(...internalCaOnPublicNames(context), ...onDemandWithoutAsk(context, statements));
  return diagnostics.filter((d) => !security.disabledRules.includes(String(d.code)));
};

function adminExposed(statement: Statement): Diagnostic[] {
  const address = statement.tokens[1];
  if (!address || address.value === 'off' || isDynamic(address.value) || address.value.startsWith('unix/')) return [];
  const host = hostOf(address.value);
  if (isLoopback(host)) return [];
  const restricted = (statement.block?.statements ?? []).some((s) => nameOf(s) === 'origins' || nameOf(s) === 'enforce_origin');
  const where = host === '' || host === '0.0.0.0' || host === '::' ? 'on every network interface' : `on ${host}`;
  return [
    diagnostic(
      address.range,
      `The admin API listens ${where}. Anyone who reaches it can replace the whole configuration${restricted ? ' (origins limits browsers, not other clients)' : ''}. Keep it on localhost or a unix socket (admin unix//run/caddy-admin.sock), or firewall the port.`,
      Codes.secAdminExposed,
      restricted ? DiagnosticSeverity.Information : DiagnosticSeverity.Warning
    ),
  ];
}

/** `<username> <hashed_password>` lines whose password is not a bcrypt or argon2id hash. */
function plaintextPasswords(statement: Statement): Diagnostic[] {
  const algorithm = statement.tokens.slice(1).find((t) => !t.value.startsWith('@') && !t.value.startsWith('/') && t.value !== '*')?.value;
  if (algorithm !== undefined && algorithm !== 'bcrypt' && algorithm !== 'argon2id') return [];
  const diagnostics: Diagnostic[] = [];
  for (const line of statement.block?.statements ?? []) {
    const password = line.tokens[1];
    if (line.tokens.length !== 2 || !password || isDynamic(password.value) || isPasswordHash(password.value)) continue;
    diagnostics.push(
      diagnostic(
        password.range,
        `This is not a password hash: basic_auth only accepts bcrypt or argon2id hashes, so this login never succeeds and the password sits in the config in clear text. Hash it with "caddy hash-password".`,
        Codes.secBasicAuthPlaintext,
        DiagnosticSeverity.Warning
      )
    );
  }
  return diagnostics;
}

export function isPasswordHash(value: string): boolean {
  const hash = /^\$(?:2[abxy]?\$\d{2}\$[./A-Za-z0-9]{53}|argon2id\$)/;
  if (hash.test(value)) return true;
  if (!/^[A-Za-z0-9+/=_-]{20,}$/.test(value)) return false;
  return hash.test(Buffer.from(value, 'base64').toString('latin1'));
}

function hostFromClient(statement: Statement): Diagnostic[] {
  const upstreams = [...statement.tokens.slice(1), ...(statement.block?.statements ?? []).filter((s) => nameOf(s) === 'to').flatMap((s) => s.tokens.slice(1))];
  return upstreams
    .filter((token) => HOST_PLACEHOLDERS.test(token.value))
    .map((token) =>
      diagnostic(
        token.range,
        'The upstream comes from the Host header, which the client chooses: anyone can make Caddy connect to any host it can reach (internal services, cloud metadata). Proxy to fixed upstreams or check the host with a matcher first.',
        Codes.secProxyHostPlaceholder,
        DiagnosticSeverity.Warning
      )
    );
}

/** `tls internal` (or the global `local_certs`) on sites whose names look public. */
function internalCaOnPublicNames(context: RuleContext): Diagnostic[] {
  const { contexts, document } = context;
  const diagnostics: Diagnostic[] = [];
  const globalLocal = [...walk(document.statements)].find((s) => contexts.get(s).role.kind === 'global-option' && nameOf(s) === 'local_certs');
  const publicHosts: string[] = [];
  for (const site of contexts.sites()) {
    const { role } = contexts.get(site);
    if (role.kind !== 'site') continue;
    const hosts = role.addresses.map((a) => hostOf(a.value)).filter(isPublicName);
    if (hosts.length === 0) continue;
    publicHosts.push(...hosts);
    const body = contexts.shape === 'single-site' ? document.statements.slice(document.statements.indexOf(site) + 1) : (site.block?.statements ?? []);
    for (const statement of walk(body)) {
      if (contexts.get(statement).role.kind !== 'directive' || nameOf(statement) !== 'tls' || statement.tokens[1]?.value !== 'internal') continue;
      diagnostics.push(internalDiagnostic(statement.tokens[1], hosts));
    }
  }
  if (globalLocal && publicHosts.length > 0) diagnostics.push(internalDiagnostic(globalLocal.tokens[0], publicHosts));
  return diagnostics;
}

function internalDiagnostic(token: Token, hosts: readonly string[]): Diagnostic {
  const names = [...new Set(hosts)].slice(0, 3).join(', ');
  return diagnostic(
    token.range,
    `Certificates for ${names} come from Caddy's local CA, which only machines that installed its root trust; other visitors get a certificate error. For a public site remove it and Caddy gets a trusted certificate automatically.`,
    Codes.secInternalCaPublic,
    DiagnosticSeverity.Information
  );
}

/** On-demand TLS lets any hostname that points at the server trigger a certificate unless `ask` or `permission` limits it. */
function onDemandWithoutAsk(context: RuleContext, statements: readonly Statement[]): Diagnostic[] {
  const { contexts, document } = context;
  if (contexts.shape === 'fragment') return [];
  const hasGlobalBlock = document.statements.some((s) => contexts.get(s).role.kind === 'global-options');
  const importsAtTop = document.statements.some((s) => contexts.get(s).role.kind === 'import');
  if (!hasGlobalBlock && importsAtTop) return [];
  const option = statements.find((s) => contexts.get(s).role.kind === 'global-option' && nameOf(s) === 'on_demand_tls');
  if (option && (option.block?.statements ?? []).some((s) => nameOf(s) === 'ask' || nameOf(s) === 'permission' || nameOf(s) === 'import')) return [];
  return statements
    .filter((s) => {
      const classified = contexts.get(s);
      return nameOf(s) === 'on_demand' && classified.role.kind === 'subdirective' && classified.context.kind === 'subdirectives' && classified.context.directive?.name === 'tls';
    })
    .map((s) =>
      diagnostic(
        s.tokens[0].range,
        'On-demand TLS without an "ask" endpoint lets anyone who points a domain at this server make Caddy request certificates for it, which can exhaust CA rate limits and storage. Add { on_demand_tls { ask http://localhost:5555/check } } to the global options.',
        Codes.secOnDemandUnrestricted,
        DiagnosticSeverity.Warning
      )
    );
}

/** Host part of a site address or listener (`https://a.example.com:8443/path` → `a.example.com`). */
export function hostOf(address: string): string {
  let rest = address.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
  rest = rest.split('/')[0];
  if (rest.startsWith('[')) return rest.slice(1, rest.indexOf(']') === -1 ? undefined : rest.indexOf(']'));
  const colon = rest.lastIndexOf(':');
  return (colon === -1 ? rest : rest.slice(0, colon)).toLowerCase();
}

function isLoopback(host: string): boolean {
  return host === 'localhost' || host === '::1' || /^127\./.test(host);
}

/** A name a public CA could issue for: under a delegated TLD, not an IP or a reserved name. */
export function isPublicName(host: string): boolean {
  const name = host.toLowerCase();
  if (!name.includes('.') || isIP(name) || isDynamic(name)) return false;
  const labels = name.split('.');
  if (!TLDS.has(labels[labels.length - 1])) return false;
  return !RESERVED_SUFFIXES.some((suffix) => name === suffix || name.endsWith(`.${suffix}`));
}
