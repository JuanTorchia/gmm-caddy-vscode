import { Diagnostic, DiagnosticSeverity, Range } from 'vscode-languageserver-types';
import { Catalog } from '../../catalog/catalog';
import { ContextResolver } from '../../catalog/context';
import { CaddyDocument, Statement, Token } from '../../parser/ast';
import { PathResolver } from '../../navigation/pathResolver';
import { TlsProfileName } from '../tls/profiles';
import { CertificateOptions, DEFAULT_CERTIFICATE_OPTIONS } from '../../certificates/options';

export const DIAGNOSTIC_SOURCE = 'caddy';

/** Per-rule switches, read from `caddy.validate.*`. */
export interface LintOptions {
  readonly unknownDirectives: boolean;
  /** Plugin directives, global options and matchers never reported as unknown. */
  readonly ignoredDirectives: readonly string[];
  readonly missingFiles: boolean;
  readonly placeholders: boolean;
  readonly tls: TlsLintOptions;
  readonly security: SecurityLintOptions;
  readonly certificates: CertificateOptions;
}

/** `caddy.tls.*`: the Mozilla TLS lint (docs/tls-lint.md). */
export interface TlsLintOptions {
  readonly enabled: boolean;
  readonly profile: TlsProfileName;
  readonly disabledRules: readonly string[];
}

/** `caddy.security.lint.*`: static security checks (docs/security-lint.md). */
export interface SecurityLintOptions {
  readonly enabled: boolean;
  readonly disabledRules: readonly string[];
}

export const DEFAULT_LINT_OPTIONS: LintOptions = {
  unknownDirectives: true,
  ignoredDirectives: [],
  missingFiles: true,
  placeholders: true,
  tls: { enabled: true, profile: 'intermediate', disabledRules: [] },
  security: { enabled: true, disabledRules: [] },
  certificates: DEFAULT_CERTIFICATE_OPTIONS,
};

export interface RuleContext {
  readonly document: CaddyDocument;
  readonly catalog: Catalog;
  readonly contexts: ContextResolver;
  readonly options: LintOptions;
  /** Undefined for documents that are not on disk. */
  readonly paths?: PathResolver;
  /** Reference time for certificate expiry. */
  readonly now: Date;
}

/** A validation rule: inspects the whole document and reports diagnostics. */
export type Rule = (context: RuleContext) => Diagnostic[];

/** Stable diagnostic codes, used by tests, quick fixes and suppression comments. */
export const Codes = {
  syntax: 'syntax',
  globalOptionsNotFirst: 'global-options-not-first',
  siteAddress: 'site-address',
  duplicateSite: 'duplicate-site-address',
  duplicateSnippet: 'duplicate-snippet',
  duplicateNamedRoute: 'duplicate-named-route',
  unknownDirective: 'unknown-directive',
  unknownGlobalOption: 'unknown-global-option',
  unknownSubdirective: 'unknown-subdirective',
  notAllowedHere: 'not-allowed-here',
  deprecatedDirective: 'deprecated-directive',
  unknownMatcher: 'unknown-matcher',
  matcherSyntax: 'matcher-syntax',
  undefinedMatcher: 'undefined-matcher',
  duplicateMatcher: 'duplicate-matcher',
  undefinedSnippet: 'undefined-snippet',
  undefinedNamedRoute: 'undefined-named-route',
  missingImport: 'missing-import',
  missingCertificate: 'missing-certificate',
  unknownPlaceholder: 'unknown-placeholder',
  missingSnippetArgument: 'missing-snippet-argument',
  deprecatedSnippetArgument: 'deprecated-snippet-argument',
  invalidUpstream: 'invalid-upstream',
  invalidArgument: 'invalid-argument',
  missingArgument: 'missing-argument',
  unknownModule: 'unknown-module',
  clientAuthConflict: 'client-auth-conflict',
  tlsWeakProtocol: 'tls-weak-protocol',
  tlsProtocolNotInProfile: 'tls-protocol-not-in-profile',
  tlsWeakCipher: 'tls-weak-cipher',
  tlsCipherNotInProfile: 'tls-cipher-not-in-profile',
  tlsHstsShortMaxAge: 'tls-hsts-short-max-age',
  tlsSecretsLog: 'tls-secrets-log',
  tlsInsecureSkipVerify: 'tls-insecure-skip-verify',
  secAdminExposed: 'sec-admin-exposed',
  secBasicAuthPlaintext: 'sec-basic-auth-plaintext',
  secClientAuthNotInherited: 'sec-client-auth-not-inherited',
  secInternalCaPublic: 'sec-internal-ca-public',
  secOnDemandUnrestricted: 'sec-on-demand-unrestricted',
  secProxyHostPlaceholder: 'sec-proxy-host-placeholder',
  certExpired: 'cert-expired',
  certExpiring: 'cert-expiring',
  certKeyMismatch: 'cert-key-mismatch',
  certKeyUnverifiable: 'cert-key-unverifiable',
  certNameMismatch: 'cert-name-mismatch',
  certChainOrder: 'cert-chain-order',
  certChainIncomplete: 'cert-chain-incomplete',
} as const;

/** Every TLS lint rule ID, in the order of docs/tls-lint.md. */
export const TLS_RULE_IDS: readonly string[] = Object.entries(Codes)
  .filter(([key]) => key.startsWith('tls'))
  .map(([, code]) => code);

/** Every security lint rule ID, in the order of docs/security-lint.md. */
export const SECURITY_RULE_IDS: readonly string[] = Object.entries(Codes)
  .filter(([key]) => key.startsWith('sec'))
  .map(([, code]) => code);

/** A text replacement offered as a quick fix, carried in `Diagnostic.data`. */
export interface QuickFix {
  readonly title: string;
  readonly range: Range;
  readonly newText: string;
}

export function isQuickFix(value: unknown): value is QuickFix {
  if (typeof value !== 'object' || value === null) return false;
  const fix = value as Partial<QuickFix>;
  return typeof fix.title === 'string' && typeof fix.newText === 'string' && typeof fix.range === 'object';
}

export function diagnostic(
  range: Range,
  message: string,
  code: string,
  severity: DiagnosticSeverity = DiagnosticSeverity.Error
): Diagnostic {
  return { range, message, code, severity, source: DIAGNOSTIC_SOURCE };
}

export function withQuickFix(target: Diagnostic, fix: QuickFix): Diagnostic {
  return { ...target, data: fix };
}

/** Values Caddy only knows at run time or after import: placeholders and environment variables. */
export function isDynamic(value: string): boolean {
  return /\{[^}]*\}/.test(value);
}

export function argumentsOf(statement: Statement): readonly Token[] {
  return statement.tokens.slice(1);
}

/** Arguments after the matcher, which Caddy takes from the first one: `*`, a path or `@name`. */
export function withoutMatcher(args: readonly Token[]): readonly Token[] {
  const first = args[0]?.value ?? '';
  return first === '*' || first.startsWith('/') || first.startsWith('@') ? args.slice(1) : args;
}
