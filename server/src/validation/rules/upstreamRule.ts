import { Diagnostic } from 'vscode-languageserver-types';
import { nameOf, Statement, Token } from '../../parser/ast';
import { walk } from '../../parser/parser';
import { isParseTimePlaceholder } from '../expansion';
import { argumentsOf, Codes, diagnostic, Rule, withoutMatcher } from './shared';

const PROXIES: ReadonlySet<string> = new Set(['reverse_proxy', 'php_fastcgi', 'forward_auth']);
const SCHEMES: ReadonlySet<string> = new Set(['http', 'https', 'h2c']);
/** Transports of the standard distribution; one from a plugin may dial addresses its own way. */
const TRANSPORTS: ReadonlySet<string> = new Set(['http', 'fastcgi']);
/** What may come before the `/` of an upstream without a scheme. */
const NETWORK = /^(?:(?:tcp|udp|ip)[46]?|unix|unixgram|unixpacket|unix\+h2c|fd|fdgram)$/i;
const MAX_PORT = 65535;

interface Upstream {
  readonly scheme: string;
  readonly problem?: string;
}

/**
 * Upstream addresses of `reverse_proxy` and the directives built on it, read as
 * Caddy does (reverseproxy/addresses.go): URLs take only scheme, host and port, and
 * every upstream must use the same scheme. `host:port/path` is worse: Caddy accepts
 * it, takes `host:port` for a network type and answers 502 to every request.
 */
export const upstreamRule: Rule = ({ document, contexts }) => {
  const diagnostics: Diagnostic[] = [];
  for (const statement of walk(document.statements)) {
    if (contexts.get(statement).role.kind === 'directive' && PROXIES.has(nameOf(statement))) diagnostics.push(...checkProxy(statement));
  }
  return diagnostics;
};

function checkProxy(proxy: Statement): Diagnostic[] {
  const options = proxy.block?.statements ?? [];
  const pluginTransport = options.some((option) => nameOf(option) === 'transport' && option.tokens.length > 1 && !TRANSPORTS.has(option.tokens[1].value));
  const tokens = [...withoutMatcher(argumentsOf(proxy)), ...options.filter((option) => nameOf(option) === 'to').flatMap(argumentsOf)];
  const diagnostics: Diagnostic[] = [];
  let common = '';
  for (const token of tokens) {
    if (isParseTimePlaceholder(token.value)) continue;
    const { scheme, problem } = parseUpstream(token, nameOf(proxy), pluginTransport);
    if (problem) {
      diagnostics.push(diagnostic(token.range, problem, Codes.invalidUpstream));
    } else if (common !== '' && scheme !== common) {
      const found = scheme === '' ? 'has no scheme' : `uses ${scheme}://`;
      diagnostics.push(diagnostic(token.range, `All upstreams of a proxy must use the same scheme: "${token.value}" ${found}, but the previous ones use ${common}://.`, Codes.invalidUpstream));
    } else common = scheme;
  }
  return diagnostics;
}

function parseUpstream({ value }: Pick<Token, 'value'>, directive: string, pluginTransport: boolean): Upstream {
  const url = /^([^:/]+):\/\/([^/?#]*)(.*)$/s.exec(value);
  if (url) return parseUrl(value, directive, url[1].toLowerCase(), url[2], url[3]);
  if (value.includes('{')) return { scheme: '' };
  // An empty network is the default one: `//host:port` is `host:port`.
  if (value.startsWith('//')) return parseUpstream({ value: value.slice(2) }, directive, pluginTransport);
  const slash = value.indexOf('/');
  if (slash === -1) return { scheme: '', problem: portProblem(value, portOf(value)) };
  const network = value.slice(0, slash).toLowerCase();
  if (network === 'unix+h2c') return { scheme: 'h2c' };
  if (!NETWORK.test(network)) return { scheme: '', problem: pluginTransport ? undefined : networkProblem(value, directive, network, value.slice(slash)) };
  if (/^(?:unix|fd)/.test(network)) return { scheme: '' };
  return { scheme: '', problem: portProblem(value, portOf(value.slice(slash + 1))) };
}

function parseUrl(value: string, directive: string, scheme: string, authority: string, rest: string): Upstream {
  const problem = (text: string): Upstream => ({ scheme, problem: text });
  if (value.includes('{')) return problem(`"${value}": Caddy does not accept placeholders in an upstream with a scheme. Use host:port, and "transport http { tls }" on separate lines for HTTPS.`);
  if (scheme === 'unix') return problem(`"${value}" is not an upstream address: write a Unix socket as unix//path/to/socket.`);
  if (scheme === 'ws' || scheme === 'wss') return problem(`Caddy does not accept ${scheme}:// upstreams: use ${scheme === 'ws' ? 'http' : 'https'}://, which also proxies WebSockets.`);
  if (!SCHEMES.has(scheme)) return problem(`Caddy does not accept ${scheme}:// upstreams: use http://, https:// or h2c://.`);
  if (rest !== '') return problem(`An upstream URL can only have a scheme, a host and a port. ${pathAdvice(directive, `${scheme}://${authority}`, rest)}`);
  const port = portOf(authority);
  if (scheme === 'https' ? port === '80' : port === '443') return problem(`"${value}" mixes ${scheme}:// with port ${port}, and Caddy rejects it.`);
  return { scheme, problem: portProblem(value, port) };
}

function networkProblem(value: string, directive: string, network: string, path: string): string {
  if (network === '') return `"${value}" is read as an upstream, not as a matcher: only one matcher is allowed. Define a named matcher (@name path …) for several paths.`;
  if (network === 'unix:') return `Caddy answers 502 to every request with "${value}": write a Unix socket as unix/${path}.`;
  const advice = network.endsWith(':') || path.includes(':') ? '' : ` ${pathAdvice(directive, value.slice(0, value.length - path.length), path)}`;
  return `Caddy accepts "${value}" but answers 502 to every request: an upstream is host:port, without a path.${advice}`;
}

function pathAdvice(directive: string, address: string, path: string): string {
  if (!/^\/[^?#]/.test(path) || directive === 'php_fastcgi') return `Use "${address}".`;
  const option = directive === 'forward_auth' ? `uri ${path}` : `rewrite * ${path.replace(/\/$/, '')}{uri}`;
  return `Use "${address}" and add the path with "${option}".`;
}

/** The port of `host:port` or `[ipv6]:port`; '' without one. An IPv6 address without brackets has none. */
function portOf(address: string): string {
  return /^(?:\[[^\]]*\]|[^:]*):([^:]*)$/.exec(address)?.[1] ?? '';
}

function portProblem(value: string, port: string): string | undefined {
  if (port === '') return undefined;
  const [start, end = start, ...extra] = port.split('-');
  if (extra.length === 0 && isPort(start) && isPort(end) && Number(start) <= Number(end)) return undefined;
  const advice = /^\d+[;,]$/.test(port) ? ` Remove the "${port.slice(-1)}": arguments are separated by spaces and lines end without punctuation.` : '';
  return `Invalid port "${port}" in upstream "${value}".${advice}`;
}

function isPort(text: string): boolean {
  return /^\d+$/.test(text) && Number(text) <= MAX_PORT;
}
