import { pathToFileURL } from 'url';
import { DocumentLink } from 'vscode-languageserver-types';
import { ContextResolver } from '../catalog/context';
import { Token } from '../parser/ast';
import { walk } from '../parser/parser';
import { caRootReferences, certificatePairs, importTarget, isLocalFileReference } from '../validation/references';
import { PathResolver } from './pathResolver';

/** Clickable `import` files (not globs or snippets), certificate and key files. */
export function provideDocumentLinks(contexts: ContextResolver, paths: PathResolver | undefined): DocumentLink[] {
  if (!paths) return [];
  const { document } = contexts;
  const tokens: Token[] = [];
  for (const statement of walk(document.statements)) {
    const target = importTarget(statement, contexts);
    if (target && !target.value.includes('*')) tokens.push(target);
  }
  tokens.push(...certificatePairs(document, contexts).flatMap((p) => [p.certificate, p.key]), ...caRootReferences(document, contexts));
  const links: DocumentLink[] = [];
  for (const token of tokens) {
    if (!isLocalFileReference(token.value)) continue;
    const [file] = paths.resolve(token.value);
    if (file) links.push({ range: token.range, target: pathToFileURL(file).toString(), tooltip: file });
  }
  return links;
}
