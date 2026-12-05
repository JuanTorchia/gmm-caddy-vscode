import { ContextResolver } from '../catalog/context';
import { CaddyDocument, nameOf, Statement, Token } from '../parser/ast';
import { walk } from '../parser/parser';

/** `tls <cert_file> <key_file>`: the certificate and key Caddy loads instead of managing one. */
export interface CertificatePair {
  readonly statement: Statement;
  readonly certificate: Token;
  readonly key: Token;
}

/** Values that are files on this machine: not placeholders, environment variables or URLs. */
export function isLocalFileReference(value: string): boolean {
  return value.length > 0 && !/[{}]/.test(value) && !/^[a-z][a-z0-9+.-]*:\/\//i.test(value);
}

export function certificatePair(statement: Statement, contexts: ContextResolver): CertificatePair | undefined {
  const { role } = contexts.get(statement);
  if (role.kind !== 'directive' || nameOf(statement) !== 'tls' || statement.tokens.length !== 3) return undefined;
  const [, certificate, key] = statement.tokens;
  return { statement, certificate, key };
}

export function certificatePairs(document: CaddyDocument, contexts: ContextResolver): CertificatePair[] {
  return [...walk(document.statements)].map((s) => certificatePair(s, contexts)).filter((p): p is CertificatePair => p !== undefined);
}

/** Single-file certificate references: `ca_root` in a `tls` block, the global `acme_ca_root`. */
export function caRootReferences(document: CaddyDocument, contexts: ContextResolver): Token[] {
  const tokens: Token[] = [];
  for (const statement of walk(document.statements)) {
    const { role, context } = contexts.get(statement);
    const name = nameOf(statement);
    const isTlsCaRoot = role.kind === 'subdirective' && name === 'ca_root' && context.kind === 'subdirectives' && context.directive?.name === 'tls';
    const isGlobal = role.kind === 'global-option' && name === 'acme_ca_root';
    if ((isTlsCaRoot || isGlobal) && statement.tokens.length === 2) tokens.push(statement.tokens[1]);
  }
  return tokens;
}

/** The pattern of an `import`: a snippet name, a file or a glob. */
export function importTarget(statement: Statement, contexts: ContextResolver): Token | undefined {
  return contexts.get(statement).role.kind === 'import' ? statement.tokens[1] : undefined;
}

export function looksLikeFile(pattern: string): boolean {
  return /[/\\*.]/.test(pattern);
}
