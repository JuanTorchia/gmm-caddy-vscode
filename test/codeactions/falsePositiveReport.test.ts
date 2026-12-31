import * as fs from 'fs';
import * as path from 'path';
import { falsePositiveIssueUrl, provideFalsePositiveReports } from '../../server/src/codeactions/falsePositiveReport';
import { Codes } from '../../server/src/validation/rules/shared';
import { lint } from '../helpers/lint';

const VERSIONS = { extension: '1.2.3', caddy: 'v2.11.9' };
const SECRETS = 'intranet.corp.example {\n\treverse_proxi 10.1.2.3:8080\n\tbasic_auth {\n\t\tbob hunter2\n\t}\n}\n';

describe('report false positive', () => {
  it('offers one action per rule and never marks it as preferred', () => {
    const [unknown] = lint(SECRETS);
    const actions = provideFalsePositiveReports([unknown, unknown, ...lint(SECRETS).slice(1)]);
    expect(actions.map((action) => action.title)).toEqual([
      'Report false positive (unknown-directive)',
      'Report false positive (sec-basic-auth-plaintext)',
    ]);
    expect(actions[0].diagnostics).toHaveLength(2);
    for (const action of actions) {
      expect(action.isPreferred).toBeUndefined();
      expect(action.edit).toBeUndefined();
    }
  });

  it('passes only the rule ID to the command', () => {
    const commands = provideFalsePositiveReports(lint(SECRETS)).map((action) => action.command);
    expect(commands.map((command) => command?.arguments)).toEqual([['unknown-directive'], ['sec-basic-auth-plaintext']]);
    expect(JSON.stringify(commands)).not.toMatch(/intranet|reverse_proxi|10\.1\.2\.3|bob|hunter2/);
  });

  it('ignores diagnostics of other tools and unknown codes', () => {
    const [own] = lint(SECRETS);
    expect(provideFalsePositiveReports([{ ...own, source: 'caddy adapt' }, { ...own, code: 'secret.example' }, { ...own, code: undefined }])).toEqual([]);
  });

  it('builds a URL with the rule and the two versions, for every rule', () => {
    for (const rule of Object.values(Codes)) {
      const url = new URL(falsePositiveIssueUrl(rule, VERSIONS)!);
      expect(url.origin + url.pathname).toBe('https://github.com/JuanTorchia/gmm-caddy-vscode/issues/new');
      expect(Object.fromEntries(url.searchParams)).toEqual({
        template: 'false_positive.yml',
        rule,
        'extension-version': '1.2.3',
        'caddy-version': 'v2.11.9',
      });
    }
  });

  it('refuses anything that is not a rule ID', () => {
    for (const value of ['/etc/caddy/Caddyfile', 'syntax&body=x', undefined, ['syntax'], { rule: 'syntax' }]) {
      expect(falsePositiveIssueUrl(value, VERSIONS)).toBeUndefined();
    }
  });

  it('prefills fields that exist in the issue form', () => {
    const form = fs.readFileSync(path.resolve(__dirname, '../../.github/ISSUE_TEMPLATE/false_positive.yml'), 'utf8');
    const ids = [...form.matchAll(/^ {4}id: (.+)$/gm)].map((match) => match[1]);
    expect(ids).toEqual(expect.arrayContaining(['rule', 'extension-version', 'caddy-version']));
  });
});
