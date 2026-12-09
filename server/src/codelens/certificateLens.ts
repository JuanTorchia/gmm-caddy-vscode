import { pathToFileURL } from 'url';
import { CodeLens } from 'vscode-languageserver-types';
import { daysLeft, validToDate } from '../certificates/analysis';
import { CertificateLoader } from '../certificates/certificateLoader';
import { ContextResolver } from '../catalog/context';
import { PathResolver } from '../navigation/pathResolver';
import { Token } from '../parser/ast';
import { caRootReferences, certificatePairs, isLocalFileReference } from '../validation/references';

/** Client command that hands a certificate file to the CertView extension. */
export const OPEN_IN_CERTVIEW_COMMAND = 'caddy.openInCertView';

/**
 * "Open in CertView" above `tls <cert> <key>` and `ca_root`/`acme_ca_root` whose file
 * exists locally, with the expiry of a served certificate. The client drops these
 * lenses when CertView is not installed.
 */
export function provideCertificateLenses(
  contexts: ContextResolver,
  paths: PathResolver | undefined,
  loader?: CertificateLoader,
  now: Date = new Date()
): CodeLens[] {
  if (!paths) return [];
  const lenses: CodeLens[] = [];
  const add = (token: Token, served: boolean): void => {
    if (!isLocalFileReference(token.value)) return;
    const [file] = paths.resolve(token.value);
    if (!file) return;
    lenses.push({
      range: token.range,
      command: {
        title: `$(shield) Open in CertView${served ? expiryNote(loader, token.value, now) : ''}`,
        command: OPEN_IN_CERTVIEW_COMMAND,
        arguments: [pathToFileURL(file).toString()],
      },
    });
  };
  for (const pair of certificatePairs(contexts.document, contexts)) add(pair.certificate, true);
  for (const caRoot of caRootReferences(contexts.document, contexts)) add(caRoot, false);
  return lenses;
}

function expiryNote(loader: CertificateLoader | undefined, reference: string, now: Date): string {
  const leaf = loader?.certificates(reference)?.certificates[0];
  if (!leaf) return '';
  const days = daysLeft(leaf, now);
  if (validToDate(leaf).getTime() <= now.getTime()) return ' · expired';
  return days === 0 ? ' · expires today' : ` · expires in ${days} day${days === 1 ? '' : 's'}`;
}
