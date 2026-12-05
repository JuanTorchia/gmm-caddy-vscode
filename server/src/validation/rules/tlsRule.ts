import { Diagnostic, DiagnosticSeverity, Range } from 'vscode-languageserver-types';
import { nameOf, Statement, Token } from '../../parser/ast';
import { walk } from '../../parser/parser';
import { getTlsProfile, GUIDELINE_VERSION, TlsProfile } from '../tls/profiles';
import { Codes, diagnostic, isDynamic, QuickFix, Rule, RuleContext, withQuickFix } from './shared';

/** Caddy's protocol names, oldest first, with the names Mozilla uses. */
const PROTOCOLS: readonly (readonly [string, string])[] = [
  ['tls1.0', 'TLSv1'],
  ['tls1.1', 'TLSv1.1'],
  ['tls1.2', 'TLSv1.2'],
  ['tls1.3', 'TLSv1.3'],
];
const DEPRECATED = new Set(['tls1.0', 'tls1.1']);
const HSTS = 'strict-transport-security';

const WEAK_CIPHERS: readonly (readonly [RegExp, string])[] = [
  [/_NULL_|_NULL$/, 'NULL'],
  [/_RC4_/, 'RC4'],
  [/3DES|_DES_/, '3DES'],
  [/_EXPORT/, 'EXPORT'],
  [/_CBC_SHA$/, 'CBC with SHA-1'],
  [/_CBC_SHA256$/, 'CBC'],
  [/^TLS_RSA_/, 'RSA key exchange, no forward secrecy'],
];

/**
 * The `tls` directive's `protocols` and `ciphers` against the Mozilla Server Side
 * TLS profile in `caddy.tls.profile` (docs/tls-lint.md), plus settings that leak
 * session keys or skip upstream certificate checks. Caddy's defaults already
 * follow the intermediate profile, so a file without these subdirectives is silent.
 */
export const tlsRule: Rule = (context) => {
  const { tls } = context.options;
  if (!tls.enabled) return [];
  const checker = new TlsChecker(context, getTlsProfile(tls.profile));
  return checker.run().filter((d) => !tls.disabledRules.includes(String(d.code)));
};

class TlsChecker {
  private readonly diagnostics: Diagnostic[] = [];
  private readonly profileLabel: string;

  constructor(
    private readonly context: RuleContext,
    private readonly profile: TlsProfile
  ) {
    this.profileLabel = `Mozilla ${profile.name} profile (guideline ${GUIDELINE_VERSION})`;
  }

  run(): Diagnostic[] {
    const { document, contexts } = this.context;
    for (const statement of walk(document.statements)) {
      const classified = contexts.get(statement);
      const name = nameOf(statement);
      const args = statement.tokens.slice(1);
      if (args.some((arg) => isDynamic(arg.value))) continue;
      const inTls = classified.role.kind === 'subdirective' && classified.context.kind === 'subdirectives' && classified.context.directive?.name === 'tls';
      if (inTls && name === 'protocols') this.checkProtocols(args);
      else if (inTls && name === 'ciphers') this.checkCiphers(args);
      else if (inTls && name === 'insecure_secrets_log') {
        this.report(statement.tokens[0].range, Codes.tlsSecretsLog, DiagnosticSeverity.Warning,
          'insecure_secrets_log writes the TLS session keys to a file: anyone who can read it can decrypt the recorded traffic. Use it only while debugging, never in production.');
      } else if (name === 'tls_insecure_skip_verify' && insideTransport(statement)) {
        this.report(statement.tokens[0].range, Codes.tlsInsecureSkipVerify, DiagnosticSeverity.Warning,
          "tls_insecure_skip_verify turns off the upstream's certificate check, so anyone on the path to the backend can impersonate it. Trust its CA with tls_trust_pool or tls_trusted_ca_certs instead.");
      } else if (classified.role.kind === 'directive' && name === 'header') this.checkHeader(statement);
    }
    return this.diagnostics;
  }

  private checkProtocols(args: readonly Token[]): void {
    if (args.length === 0 || args.length > 2) return;
    const names = PROTOCOLS.map(([caddy]) => caddy);
    const min = names.indexOf(args[0].value.toLowerCase());
    const max = args.length === 2 ? names.indexOf(args[1].value.toLowerCase()) : names.length - 1;
    if (min === -1 || max === -1) return;
    const enabled = PROTOCOLS.slice(min, max + 1);
    const allowed = this.profile.protocols;
    const range = spanOf(args);
    const profileMin = PROTOCOLS.find(([, mozilla]) => mozilla === allowed[0])![0];
    const fix = { title: `Use the ${this.profile.name} profile minimum: protocols ${profileMin}`, range, newText: profileMin };
    const weak = enabled.filter(([caddy]) => DEPRECATED.has(caddy)).map(([caddy]) => caddy);
    if (weak.length > 0) {
      this.report(range, Codes.tlsWeakProtocol, DiagnosticSeverity.Warning,
        `This enables ${listOf(weak)}, deprecated by RFC 8996. The ${this.profileLabel} allows ${allowed.join(' ')}, Caddy's default is tls1.2 to tls1.3.`, fix);
    }
    const outside = enabled.filter(([caddy, mozilla]) => !DEPRECATED.has(caddy) && !allowed.includes(mozilla)).map(([caddy]) => caddy);
    if (outside.length > 0) {
      this.report(range, Codes.tlsProtocolNotInProfile, DiagnosticSeverity.Information,
        `${listOf(outside)} ${outside.length > 1 ? 'are' : 'is'} not in the ${this.profileLabel}, which allows ${allowed.join(' ')}.`, fix);
    }
  }

  /** TLS 1.3 suites are not configurable in Caddy (Go), so only TLS 1.2 suites matter. */
  private checkCiphers(args: readonly Token[]): void {
    const weak: string[] = [];
    const outside: string[] = [];
    for (const arg of args) {
      const suite = arg.value.toUpperCase();
      if (/^TLS_(AES|CHACHA20)_/.test(suite)) continue;
      const reason = WEAK_CIPHERS.find(([pattern]) => pattern.test(suite))?.[1];
      if (reason) weak.push(`${arg.value} (${reason})`);
      else if (!this.profile.ciphersIana.includes(suite)) outside.push(arg.value);
    }
    const range = spanOf(args);
    if (weak.length > 0) this.report(range, Codes.tlsWeakCipher, DiagnosticSeverity.Warning, `Weak cipher suites enabled: ${weak.join(', ')}.`);
    if (outside.length > 0) {
      const expected = this.profile.ciphersIana.length > 0 ? `uses ${this.profile.ciphersIana.join(' ')}` : 'allows TLS 1.3 only';
      this.report(range, Codes.tlsCipherNotInProfile, DiagnosticSeverity.Information, `Not in the ${this.profileLabel}: ${outside.join(', ')}. The profile ${expected}.`);
    }
  }

  /** `header Strict-Transport-Security "max-age=…"`, on the line or in the block. */
  private checkHeader(statement: Statement): void {
    const args = statement.tokens.slice(1);
    const offset = args[0] && (args[0].value.startsWith('@') || args[0].value.startsWith('/') || args[0].value === '*') ? 1 : 0;
    const values: Token[] = [];
    if (isHsts(args[offset]) && args[offset + 1]) values.push(args[offset + 1]);
    for (const child of statement.block?.statements ?? []) {
      if (isHsts(child.tokens[0]) && child.tokens[1]) values.push(child.tokens[1]);
    }
    for (const value of values) this.checkHstsMaxAge(value);
  }

  private checkHstsMaxAge(value: Token): void {
    const match = /max-age\s*=\s*"?(\d+)/i.exec(value.value);
    if (!match || Number(match[1]) >= this.profile.hstsMinAge) return;
    const start = value.text.search(/max-age\s*=\s*"?\d/i);
    const digits = /\d+/.exec(value.text.slice(start));
    const fix =
      start >= 0 && digits && value.range.start.line === value.range.end.line
        ? { title: `Set max-age=${this.profile.hstsMinAge}`, range: shift(value.range, start + digits.index, digits[0].length), newText: String(this.profile.hstsMinAge) }
        : undefined;
    this.report(value.range, Codes.tlsHstsShortMaxAge, DiagnosticSeverity.Information,
      `HSTS max-age=${match[1]} is below the ${this.profileLabel} minimum of ${this.profile.hstsMinAge} seconds (2 years).`, fix);
  }

  private report(range: Range, code: string, severity: DiagnosticSeverity, message: string, fix?: QuickFix): void {
    const created = diagnostic(range, message, code, severity);
    this.diagnostics.push(fix ? withQuickFix(created, fix) : created);
  }
}

function isHsts(token: Token | undefined): boolean {
  return token !== undefined && token.value.replace(/^[+>?]/, '').toLowerCase() === HSTS;
}

function insideTransport(statement: Statement): boolean {
  for (let parent = statement.parent; parent; parent = parent.parent) if (nameOf(parent) === 'transport') return true;
  return false;
}

function spanOf(tokens: readonly Token[]): Range {
  return { start: tokens[0].range.start, end: tokens[tokens.length - 1].range.end };
}

function shift(range: Range, offset: number, length: number): Range {
  const character = range.start.character + offset;
  return { start: { line: range.start.line, character }, end: { line: range.start.line, character: character + length } };
}

function listOf(items: readonly string[]): string {
  return items.length === 1 ? items[0] : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}
