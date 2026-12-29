import { Diagnostic } from 'vscode-languageserver-types';
import { Catalog } from '../catalog/catalog';
import { ContextResolver } from '../catalog/context';
import { CaddyDocument } from '../parser/ast';
import { PathResolver } from '../navigation/pathResolver';
import { argumentRule } from './rules/argumentRule';
import { blockRule } from './rules/blockRule';
import { certificateRule } from './rules/certificateRule';
import { clientAuthRule } from './rules/clientAuthRule';
import { directiveRule } from './rules/directiveRule';
import { importRule } from './rules/importRule';
import { matcherRule } from './rules/matcherRule';
import { missingCertificateRule } from './rules/missingCertificateRule';
import { placeholderRule } from './rules/placeholderRule';
import { securityRule } from './rules/securityRule';
import { LintOptions, Rule } from './rules/shared';
import { snippetArgumentRule } from './rules/snippetArgumentRule';
import { structureRule } from './rules/structureRule';
import { tlsRule } from './rules/tlsRule';
import { upstreamRule } from './rules/upstreamRule';
import { applySuppressions } from './suppression';

const RULES: readonly Rule[] = [
  structureRule,
  blockRule,
  directiveRule,
  argumentRule,
  upstreamRule,
  matcherRule,
  importRule,
  placeholderRule,
  snippetArgumentRule,
  missingCertificateRule,
  tlsRule,
  securityRule,
  certificateRule,
  clientAuthRule,
];

/** Runs every validation rule over a parsed document. */
export function validate(
  document: CaddyDocument,
  catalog: Catalog,
  options: LintOptions,
  paths?: PathResolver,
  now: Date = new Date()
): Diagnostic[] {
  const contexts = new ContextResolver(catalog, document);
  const context = { document, catalog, contexts, options, paths, now };
  return applySuppressions(RULES.flatMap((rule) => rule(context)), document);
}
