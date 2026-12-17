import * as path from 'path';
import { Diagnostic, DiagnosticSeverity } from 'vscode-languageserver-types';
import { Token } from '../../parser/ast';
import { expandConfig, ExpandedStatement, isParseTimePlaceholder } from '../expansion';
import { Codes, diagnostic, Rule } from './shared';

/** A site as served on one listener (bind address and port): Caddy keeps one set of TLS policies per listener. */
interface ListenerSite {
  readonly listener: string;
  /** Sorted and unique; empty when the site serves every host. */
  readonly hosts: readonly string[];
  readonly site: Site;
}

interface Site {
  readonly label: string;
  readonly addresses: readonly Address[];
  readonly clientAuths: readonly ClientAuth[];
  /** False when part of the site could not be expanded, so it may set client_auth there. */
  readonly complete: boolean;
}

interface Address {
  readonly host: string;
  readonly anchor: Token;
}

interface ClientAuth {
  readonly anchor: Token;
  /** Comparable settings, or undefined when some are unknown. */
  readonly settings?: Readonly<Record<string, string>>;
}

/**
 * mTLS settings that depend on more than one site (checked against Caddy 2.11.9):
 * - sites with the same hosts on a listener share one TLS policy, so their `client_auth` must match;
 * - a host with its own site does not inherit the `client_auth` of a wildcard that covers it.
 */
export const clientAuthRule: Rule = ({ contexts, catalog, options, paths }) => {
  const config = expandConfig(contexts, catalog, paths);
  if (!config) return [];
  const option = (name: string): ExpandedStatement | undefined => config.globalOptions.filter((o) => o.values[0] === name).pop();
  const ports = { http: option('http_port')?.values[1] ?? '80', https: option('https_port')?.values[1] ?? '443' };
  const defaultBind = config.globalOptions.filter((o) => o.values[0] === 'default_bind');
  const sites = config.sites.flatMap((site) => listenerSites(site, ports, defaultBind));

  const { security } = options;
  const checkInherited = security.enabled && !security.disabledRules.includes(Codes.secClientAuthNotInherited);
  return [...conflicts(sites), ...(checkInherited ? notInherited(sites) : [])];
};

function listenerSites(statement: ExpandedStatement, ports: { http: string; https: string }, defaultBind: readonly ExpandedStatement[]): ListenerSite[] {
  const body = statement.block ?? [];
  const tls = body.filter((s) => s.values[0] === 'tls');
  const addresses = statement.values.map((value, i) => ({ ...parseAddress(value, ports), anchor: statement.anchors[i] }));
  const site: Site = {
    label: `${statement.values.join(', ')} (${statement.file ? path.basename(statement.file) : `line ${statement.anchors[0].range.start.line + 1}`})`,
    addresses,
    clientAuths: tls.flatMap(clientAuthOf),
    complete: [...body, ...tls.flatMap((s) => s.block ?? [])].every((s) => !s.unresolved),
  };
  const ownBind = body.filter((s) => s.values[0] === 'bind');
  const binds = bindAddresses(ownBind.length > 0 ? ownBind : defaultBind);
  // Plain HTTP listeners reject TLS policies altogether.
  const tlsPorts = new Set(addresses.filter((a) => !a.plain).map((a) => a.port));
  return [...tlsPorts].flatMap((port) => {
    const hosts = addresses.filter((a) => a.port === port).map((a) => a.host);
    const served = hosts.includes('') ? [] : [...new Set(hosts)].sort();
    return binds.map((bind) => ({ listener: `${bind} ${port}`, hosts: served, site }));
  });
}

function bindAddresses(statements: readonly ExpandedStatement[]): string[] {
  // A bind block limits the protocols, which puts the site on a server of its own.
  const addresses = statements.flatMap((s) => s.values.slice(1).map((address) => address + (s.block ? canonical(s.block) : '')));
  return addresses.length > 0 ? [...new Set(addresses)] : [''];
}

/** Splits `scheme://host:port/path` as Caddy does. */
function parseAddress(address: string, ports: { http: string; https: string }): { host: string; port: string; plain: boolean } {
  const masked = maskPlaceholders(address);
  const schemeEnd = masked.indexOf('://');
  const start = schemeEnd === -1 ? 0 : schemeEnd + 3;
  const slash = masked.indexOf('/', start);
  const end = slash === -1 ? masked.length : slash;
  const colon = masked.lastIndexOf(':', end - 1);
  const hasPort = colon >= start && colon > masked.lastIndexOf(']', end - 1);
  const hostEnd = hasPort ? colon : end;
  const http = schemeEnd !== -1 && address.slice(0, schemeEnd).toLowerCase() === 'http';
  const port = (hasPort && address.slice(colon + 1, end)) || (http ? ports.http : ports.https);
  return { host: lowerCase(address.slice(start, hostEnd)), port, plain: http || port === ports.http };
}

/** Hides the separators inside placeholders such as `{$DOMAIN:localhost}`, keeping every offset. */
function maskPlaceholders(text: string): string {
  return text.replace(/\{[^}]*\}/g, (placeholder) => '_'.repeat(placeholder.length));
}

/** Host names are case-insensitive; placeholders are not. */
function lowerCase(host: string): string {
  return host.replace(/\{[^}]*\}|[^{]+/g, (part) => (part.startsWith('{') ? part : part.toLowerCase()));
}

/** The last `client_auth` of a `tls` block: it replaces the ones before. */
function clientAuthOf(tls: ExpandedStatement): ClientAuth[] {
  const statement = (tls.block ?? []).filter((s) => s.values[0] === 'client_auth').pop();
  if (!statement) return [];
  const settings = settingsOf(statement.block ?? []);
  return [{ anchor: statement.anchors[0], settings }];
}

function settingsOf(body: readonly ExpandedStatement[]): Record<string, string> | undefined {
  if (body.some((s) => s.unresolved)) return undefined;
  const named = (...names: string[]): ExpandedStatement[] => body.filter((s) => names.includes(s.values[0]));
  return {
    mode: named('mode').pop()?.values[1] ?? '',
    trustPool: trustPoolOf(named('trust_pool').pop()) ?? canonical(named('trusted_ca_cert', 'trusted_ca_cert_file')),
    leafCertificates: canonical(named('trusted_leaf_cert', 'trusted_leaf_cert_file')),
    verifiers: canonical(named('verifier')),
  };
}

/** Options that mean the same as arguments after the provider name. */
const TRUST_POOL_ARGUMENTS: ReadonlyMap<string, string> = new Map([
  ['file', 'pem_file'],
  ['inline', 'trust_der'],
  ['pki_root', 'authority'],
  ['pki_intermediate', 'authority'],
  ['storage', 'keys'],
]);

function trustPoolOf(statement: ExpandedStatement | undefined): string | undefined {
  if (!statement) return undefined;
  const [, provider, ...args] = statement.values;
  const body = statement.block ?? [];
  const isArgument = (s: ExpandedStatement): boolean => s.values[0] === TRUST_POOL_ARGUMENTS.get(provider);
  const allArguments = [...args, ...body.filter(isArgument).flatMap((s) => s.values.slice(1))];
  const rest = body.filter((s) => !isArgument(s)).map((s) => canonical([s]));
  return JSON.stringify([provider, allArguments, rest.sort()]);
}

function canonical(statements: readonly ExpandedStatement[]): string {
  return statements.length === 0 ? '' : JSON.stringify(statements.map((s) => [s.values, canonical(s.block ?? [])]));
}

/** True only when the settings differ whatever their environment variables hold. */
function differ(a: ClientAuth, b: ClientAuth): boolean {
  if (!a.settings || !b.settings) return false;
  const other = b.settings;
  return Object.entries(a.settings).some(([key, value]) => value !== other[key] && !isParseTimePlaceholder(value) && !isParseTimePlaceholder(other[key]));
}

function conflicts(sites: readonly ListenerSite[]): Diagnostic[] {
  const policies = new Map<string, { clientAuth: ClientAuth; site: Site }[]>();
  const reported = new Map<ClientAuth, Diagnostic>();
  for (const { listener, hosts, site } of sites) {
    const key = JSON.stringify([listener, hosts]);
    const previous = policies.get(key) ?? [];
    policies.set(key, previous);
    for (const clientAuth of site.clientAuths) {
      const conflict = previous.find((p) => differ(p.clientAuth, clientAuth));
      previous.push({ clientAuth, site });
      if (!conflict || reported.has(clientAuth)) continue;
      const names = hosts.length > 0 ? hosts.join(', ') : 'every host';
      reported.set(
        clientAuth,
        diagnostic(
          clientAuth.anchor.range,
          `This client_auth for ${names} differs from the one of the site ${conflict.site.label}, which has the same hosts and port. Caddy 2.11.9 and later reject the config; earlier versions keep only the first and silently drop this one. Use the same client_auth in both.`,
          Codes.clientAuthConflict
        )
      );
    }
  }
  return [...reported.values()];
}

function notInherited(sites: readonly ListenerSite[]): Diagnostic[] {
  const reported = new Map<Token, Map<string, Diagnostic>>();
  const withClientAuth = sites.filter((s) => s.site.clientAuths.length > 0);
  if (withClientAuth.length === 0) return [];
  for (const { listener, hosts, site } of sites) {
    if (site.clientAuths.length > 0 || !site.complete) continue;
    const protectedSites = withClientAuth.filter((s) => s.listener === listener);
    for (const host of hosts) {
      if (host.includes('*') || protectedSites.some((s) => s.hosts.includes(host))) continue;
      const wildcard = protectedSites.flatMap((s) => s.hosts).find((name) => wildcardCovers(name, host));
      if (!wildcard) continue;
      const { anchor } = site.addresses.find((a) => a.host === host)!;
      const byHost = reported.get(anchor) ?? new Map<string, Diagnostic>();
      reported.set(anchor, byHost);
      byHost.set(
        host,
        diagnostic(
          anchor.range,
          `${host} does not ask for client certificates: since Caddy 2.11.6 a host with its own site does not inherit client_auth from ${wildcard}. Add client_auth to this site if it needs mTLS.`,
          Codes.secClientAuthNotInherited,
          DiagnosticSeverity.Information
        )
      );
    }
  }
  return [...reported.values()].flatMap((byHost) => [...byHost.values()]);
}

/** `*.example.com` covers one label; each leading `*` stands for exactly one. */
function wildcardCovers(wildcard: string, host: string): boolean {
  const pattern = labelsOf(wildcard);
  const labels = labelsOf(host);
  if (pattern[0] !== '*' || pattern.length !== labels.length) return false;
  const fixed = pattern.findIndex((label) => label !== '*');
  return fixed === -1 || pattern.slice(fixed).every((label, i) => label === labels[fixed + i]);
}

function labelsOf(host: string): string[] {
  let start = 0;
  return maskPlaceholders(host).split('.').map((label) => {
    const text = host.slice(start, start + label.length);
    start += label.length + 1;
    return text;
  });
}
