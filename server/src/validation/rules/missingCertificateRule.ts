import { Diagnostic, DiagnosticSeverity } from 'vscode-languageserver-types';
import { Token } from '../../parser/ast';
import { caRootReferences, certificatePairs, isLocalFileReference } from '../references';
import { Codes, diagnostic, Rule } from './shared';

/** Information diagnostic for certificate and key files that cannot be found locally. */
export const missingCertificateRule: Rule = ({ document, contexts, options, paths }) => {
  if (!options.missingFiles || !paths) return [];
  const files: Token[] = [
    ...certificatePairs(document, contexts).flatMap((pair) => [pair.certificate, pair.key]),
    ...caRootReferences(document, contexts),
  ];
  const diagnostics: Diagnostic[] = [];
  for (const file of files) {
    if (!isLocalFileReference(file.value) || paths.resolve(file.value).length > 0) continue;
    diagnostics.push(
      diagnostic(
        file.range,
        `File not found: ${file.value}. Searched next to the Caddyfile and in the workspace. Turn off "caddy.validate.missingFiles" if it exists only on the server.`,
        Codes.missingCertificate,
        DiagnosticSeverity.Information
      )
    );
  }
  return diagnostics;
};
