import { Diagnostic, DiagnosticSeverity, Range } from 'vscode-languageserver-types';
import { Statement } from '../../parser/ast';
import { walk } from '../../parser/parser';
import { importTarget } from '../references';
import { Codes, diagnostic, Rule, withQuickFix } from './shared';

interface Argument {
  readonly index: number;
  readonly placeholder: string;
}

/** Check fixed indexes only. A slice such as {args[1:]} can be empty. */
function highestArgument(snippet: Statement, diagnostics: Diagnostic[]): Argument | undefined {
  let highest: Argument | undefined;
  for (const statement of walk(snippet.block!.statements)) {
    for (const token of statement.tokens) {
      if (!token.text.includes('{args')) continue;
      // Use source lines so edits preserve quotes, escapes and heredoc indentation.
      for (const [offset, line] of token.text.split('\n').entries()) {
        for (const match of line.matchAll(/(?<!\\)\{args(?:\[(\d+)\]|\.(\d+))\}/g)) {
          const [placeholder, current, legacy] = match;
          const index = Number(current ?? legacy);
          if (!Number.isSafeInteger(index)) continue;
          if (!highest || index > highest.index) highest = { index, placeholder };
          if (legacy === undefined) continue;
          const replacement = `{args[${legacy}]}`;
          const row = token.range.start.line + offset;
          const column = (offset === 0 ? token.range.start.character : 0) + match.index;
          const range = Range.create(row, column, row, column + placeholder.length);
          diagnostics.push(withQuickFix(
            diagnostic(range, `${placeholder} is deprecated. Use ${replacement} instead.`, Codes.deprecatedSnippetArgument, DiagnosticSeverity.Warning),
            { title: `Replace ${placeholder} with ${replacement}`, range, newText: replacement }
          ));
        }
      }
    }
  }
  return highest;
}

/** Check each static import independently, scanning its local definition only once. */
export const snippetArgumentRule: Rule = ({ document, contexts, options }) => {
  if (!options.placeholders) return [];
  const snippets = new Map<string, Statement | undefined>();
  for (const statement of document.statements) {
    const { role } = contexts.get(statement);
    if (role.kind === 'snippet') {
      // A duplicate definition is already reported by the structure rule.
      snippets.set(role.name, snippets.has(role.name) ? undefined : statement);
    }
  }
  if (!snippets.size) return [];

  const diagnostics: Diagnostic[] = [];
  const requirements = new Map<Statement, Argument | undefined>();
  for (const statement of walk(document.statements)) {
    const target = importTarget(statement, contexts);
    if (!target) continue;
    const snippet = snippets.get(target.value);
    // Before the definition, the same name may refer to a file.
    if (!snippet || snippet.range.end.line >= target.range.start.line) continue;
    // An environment expansion can span tokens and change the number of arguments.
    if (statement.tokens.some((token) => /[{}]/.test(token.value))) continue;
    if (!requirements.has(snippet)) requirements.set(snippet, highestArgument(snippet, diagnostics));
    const highest = requirements.get(snippet);
    const count = statement.tokens.length - 2;
    if (highest && highest.index >= count) {
      const required = highest.index + 1;
      diagnostics.push(diagnostic(
        target.range,
        `Snippet "${target.value}" uses ${highest.placeholder} and needs at least ${required} ${required === 1 ? 'argument' : 'arguments'}. This import supplies ${count}.`,
        Codes.missingSnippetArgument,
        DiagnosticSeverity.Warning
      ));
    }
  }
  return diagnostics;
};
