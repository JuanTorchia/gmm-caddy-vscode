import { CodeAction, CodeActionKind, Diagnostic } from 'vscode-languageserver-types';
import { Codes, DIAGNOSTIC_SOURCE } from '../validation/rules/shared';

export const REPORT_FALSE_POSITIVE_COMMAND = 'caddy.reportFalsePositive';

const NEW_ISSUE_URL = 'https://github.com/JuanTorchia/gmm-caddy-vscode/issues/new';
const RULE_IDS: ReadonlySet<unknown> = new Set(Object.values(Codes));

export interface ReportVersions {
  readonly extension: string;
  readonly caddy: string;
}

/** One action per rule. Never preferred, and carries only the rule ID: messages can quote the file. */
export function provideFalsePositiveReports(diagnostics: readonly Diagnostic[]): CodeAction[] {
  const byRule = new Map<string, Diagnostic[]>();
  for (const target of diagnostics) {
    if (target.source !== DIAGNOSTIC_SOURCE || !isRuleId(target.code)) continue;
    byRule.set(target.code, [...(byRule.get(target.code) ?? []), target]);
  }
  return [...byRule].map(([rule, targets]) => {
    const title = `Report false positive (${rule})`;
    return {
      title,
      kind: CodeActionKind.QuickFix,
      diagnostics: targets,
      command: { title, command: REPORT_FALSE_POSITIVE_COMMAND, arguments: [rule] },
    };
  });
}

/** The prefilled issue form, or undefined when `rule` is not a rule of this linter. */
export function falsePositiveIssueUrl(rule: unknown, versions: ReportVersions): string | undefined {
  if (!isRuleId(rule)) return undefined;
  // The keys are the field IDs of .github/ISSUE_TEMPLATE/false_positive.yml.
  const query = new URLSearchParams({
    template: 'false_positive.yml',
    rule,
    'extension-version': versions.extension,
    'caddy-version': versions.caddy,
  });
  return `${NEW_ISSUE_URL}?${query.toString()}`;
}

function isRuleId(value: unknown): value is string {
  return RULE_IDS.has(value);
}
