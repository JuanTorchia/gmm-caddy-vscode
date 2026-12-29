import { Diagnostic, DiagnosticSeverity } from 'vscode-languageserver-types';
import { isPluginSubdirective } from '../../catalog/plugins';
import { nameOf, Statement, Token } from '../../parser/ast';
import { walk } from '../../parser/parser';
import { isParseTimePlaceholder } from '../expansion';
import { isEmptyBracePair } from './blockRule';
import { argumentsOf, Codes, diagnostic, Rule, RuleContext, withoutMatcher } from './shared';

/** Reads one argument; `expected` completes "expected …". */
interface ValueType {
  readonly expected: string;
  readonly accepts: (value: string) => boolean;
}

interface ArgumentSpec {
  readonly min: number;
  readonly max?: number;
  /** Type of the first argument, or of all of them with `every`. */
  readonly type?: ValueType;
  readonly every?: boolean;
}

/** One number and unit of Go's time.ParseDuration, plus the `d` unit of Caddy. */
const DURATION_PART = /[\d.]+(?:ns|us|µs|μs|ms|s|m|h|d)/g;
const INTEGER = /^[+-]?\d+$/;

const isInteger = (value: string): boolean => INTEGER.test(value);
const isDuration = (value: string): boolean => {
  const unsigned = value.replace(/^[+-]/, '');
  return unsigned === '0' || (unsigned !== '' && unsigned.replace(DURATION_PART, '') === '');
};
const isStatus = (value: string): boolean => /^\dxx$/.test(value) || isInteger(value);

const duration: ValueType = { expected: 'a duration with a unit, such as 10s or 1m30s', accepts: isDuration };
const durationOrInteger: ValueType = { expected: 'a duration with a unit, such as 10s, or -1', accepts: (value) => isDuration(value) || isInteger(value) };
const integer: ValueType = { expected: 'a whole number', accepts: isInteger };
const status: ValueType = { expected: 'a status code such as 200, or a class such as 2xx', accepts: isStatus };

function specs(groups: readonly (readonly [names: string, spec: ArgumentSpec])[]): ReadonlyMap<string, ArgumentSpec> {
  return new Map(groups.flatMap(([names, spec]) => names.split(' ').map((name) => [name, spec] as const)));
}

/** Arguments of the reverse_proxy subdirectives (reverseproxy/caddyfile.go). */
const PROXY_OPTIONS = specs([
  ['lb_try_duration lb_try_interval health_interval health_timeout fail_duration unhealthy_latency', { min: 1, type: duration }],
  ['flush_interval stream_timeout stream_close_delay', { min: 1, type: durationOrInteger }],
  ['lb_retries health_port health_passes health_fails max_fails unhealthy_request_count', { min: 1, type: integer }],
  ['health_status', { min: 1, type: status }],
  ['unhealthy_status', { min: 1, type: status, every: true }],
  ['header_up header_down', { min: 1, max: 3 }],
  ['to dynamic lb_policy health_uri health_path health_upstream health_method health_request_body health_body', { min: 1 }],
  ['method rewrite transport request_buffers response_buffers stream_buffer_size proxy_status_name replace_status', { min: 1 }],
]);

/** Arguments of the global options (httpcaddyfile/options.go). */
const GLOBAL_OPTIONS = specs([
  ['email default_sni fallback_sni acme_ca acme_ca_root key_type', { min: 1, max: 1 }],
  ['grace_period shutdown_delay renew_interval ocsp_interval cert_lifetime', { min: 1, type: duration }],
  ['http_port https_port', { min: 1, max: 1, type: integer }],
]);

const LOG_OPTIONS = specs([
  ['output format', { min: 1 }],
  ['level', { min: 1, max: 1 }],
]);

/** Modules of the standard distribution, with how many arguments each needs. */
interface ModuleKind {
  readonly label: string;
  readonly required: ReadonlyMap<string, number>;
}

function modules(label: string, withoutArguments: string, withArgument = ''): ModuleKind {
  const entries = (names: string, count: number): (readonly [string, number])[] => names.split(' ').filter(Boolean).map((name) => [name, count] as const);
  return { label, required: new Map([...entries(withoutArguments, 0), ...entries(withArgument, 1)]) };
}

const ENCODERS = modules('encoding', 'gzip zstd');
const LB_POLICIES = modules(
  'load balancing policy',
  'random round_robin least_conn first ip_hash client_ip_hash uri_hash cookie',
  'weighted_round_robin random_choose query header'
);
const LOG_OUTPUTS = modules('log output', 'stdout stderr discard', 'file net');
const LOG_FORMATS = modules('log format', 'console json filter append journald');

/**
 * Missing or invalid arguments that `caddy adapt` rejects. Statements with text
 * replaced before parsing (`{$ENV}`, `{args[0]}`) are not checked: it may hold any
 * number of arguments.
 */
export const argumentRule: Rule = (context) => {
  const diagnostics: Diagnostic[] = [];
  for (const statement of walk(context.document.statements)) {
    const args = argumentsOf(statement);
    if (args.some((arg) => isParseTimePlaceholder(arg.value)) || isEmptyBracePair(args[args.length - 1])) continue;
    diagnostics.push(...checkStatement(context, statement, args));
  }
  return diagnostics;
};

function checkStatement(context: RuleContext, statement: Statement, args: readonly Token[]): Diagnostic[] {
  const { role, context: where } = context.contexts.get(statement);
  const name = nameOf(statement);
  if (role.kind === 'directive') return checkDirective(context, statement, args);
  if (role.kind === 'global-option') return checkSpec(statement, args, GLOBAL_OPTIONS.get(name));
  if (role.kind !== 'subdirective' || where.kind !== 'subdirectives') return [];
  const { directive, owner } = where;
  if (owner === 'log' && (!directive || directive.name === 'log')) {
    const problems = checkSpec(statement, args, LOG_OPTIONS.get(name));
    if (problems.length > 0) return problems;
    if (name === 'output') return checkModule(context, args, LOG_OUTPUTS);
    return name === 'format' ? checkModule(context, args, LOG_FORMATS) : [];
  }
  if (directive && owner === directive.name && (owner === 'reverse_proxy' || directive.block?.inherits === 'reverse_proxy')) {
    const problems = checkSpec(statement, args, PROXY_OPTIONS.get(name));
    return problems.length === 0 && name === 'lb_policy' ? checkModule(context, args, LB_POLICIES) : problems;
  }
  return [];
}

function checkDirective(context: RuleContext, statement: Statement, args: readonly Token[]): Diagnostic[] {
  const name = nameOf(statement);
  switch (name) {
    case 'handle':
    case 'route': {
      const extra = withoutMatcher(args)[0];
      if (!extra) return [];
      const named = args.every((arg) => arg.value.startsWith('/')) ? `@name path ${args.map((arg) => arg.value).join(' ')}` : '@name { … }';
      const message =
        extra === args[0]
          ? `"${extra.value}" is not a matcher: ${name} takes a path starting with "/", * or a named matcher (@name).`
          : `${name} takes only one matcher. Define a named matcher (${named}) and use ${name} @name.`;
      return [diagnostic(extra.range, message, Codes.invalidArgument)];
    }
    case 'handle_path':
      return checkHandlePath(statement, args);
    case 'handle_errors':
      return args.filter((arg) => arg.value.length !== 3 || !isStatus(arg.value)).map((arg) => invalid(arg, name, 'a status code such as 404, or a class such as 4xx'));
    case 'redir':
      return checkRedir(statement, args);
    case 'root':
      return checkSpec(statement, args, { min: 1, max: 2 });
    case 'encode':
      return withoutMatcher(args).flatMap((arg) => (isPluginSubdirective(name, arg.value) ? [] : checkModule(context, [arg], ENCODERS)));
    default:
      return [];
  }
}

function checkHandlePath(statement: Statement, args: readonly Token[]): Diagnostic[] {
  const [path, extra] = args;
  if (!path) return [missing(statement)];
  if (!path.value.startsWith('/')) return [invalid(path, 'handle_path', 'a path starting with "/"')];
  return extra ? [diagnostic(extra.range, 'handle_path takes only one path: repeat the block for each path.', Codes.invalidArgument)] : [];
}

function checkRedir(statement: Statement, args: readonly Token[]): Diagnostic[] {
  const [target, code] = withoutMatcher(args);
  if (!target) {
    const [matcher] = args;
    return matcher
      ? [diagnostic(matcher.range, `redir has no target: Caddy reads "${matcher.value}" as the matcher. To redirect every request write redir * ${matcher.value}.`, Codes.missingArgument)]
      : [missing(statement)];
  }
  if (!code || ['', 'permanent', 'temporary', 'html'].includes(code.value) || code.value.startsWith('{')) return [];
  const number = Number(code.value);
  if (isInteger(code.value) && ((number >= 300 && number <= 399) || number === 401)) return [];
  return [invalid(code, 'redir', 'permanent, temporary, html, a 3xx code or 401')];
}

function checkSpec(statement: Statement, args: readonly Token[], spec: ArgumentSpec | undefined): Diagnostic[] {
  if (!spec) return [];
  if (args.length < spec.min) return [missing(statement)];
  const extra = spec.max === undefined ? undefined : args[spec.max];
  if (extra) return [diagnostic(extra.range, `Too many arguments for ${nameOf(statement)}: it takes at most ${spec.max}.`, Codes.invalidArgument)];
  const { type } = spec;
  if (!type) return [];
  return (spec.every ? args : args.slice(0, 1)).filter((arg) => !type.accepts(arg.value)).map((arg) => invalid(arg, nameOf(statement), type.expected));
}

/** Names outside the standard distribution are warnings: a plugin may add them. */
function checkModule({ catalog, options }: RuleContext, [module, ...rest]: readonly Token[], { label, required }: ModuleKind): Diagnostic[] {
  const count = required.get(module.value);
  if (count === undefined) {
    if (!options.unknownDirectives || options.ignoredDirectives.includes(module.value)) return [];
    const message = `Unknown ${label} "${module.value}". Caddy ${catalog.caddyVersion} has ${[...required.keys()].join(', ')}; ignore this if a plugin provides it.`;
    return [diagnostic(module.range, message, Codes.unknownModule, DiagnosticSeverity.Warning)];
  }
  return rest.length < count ? [diagnostic(module.range, `${module.value} needs an argument.`, Codes.missingArgument)] : [];
}

function missing(statement: Statement): Diagnostic {
  return diagnostic(statement.tokens[0].range, `${nameOf(statement)} needs an argument.`, Codes.missingArgument);
}

function invalid(token: Token, owner: string, expected: string): Diagnostic {
  return diagnostic(token.range, `Invalid value "${token.value}" for ${owner}: expected ${expected}.`, Codes.invalidArgument);
}
