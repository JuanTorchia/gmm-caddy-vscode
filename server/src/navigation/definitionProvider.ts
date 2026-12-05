import { pathToFileURL } from 'url';
import { Location, Position } from 'vscode-languageserver-types';
import { ContextResolver } from '../catalog/context';
import { nameOf, Statement, Token } from '../parser/ast';
import { statementAt, tokenAt } from '../parser/parser';
import { certificatePair, importTarget, isLocalFileReference } from '../validation/references';
import { PathResolver } from './pathResolver';

/**
 * Go to definition: `import` targets (snippets or files), `invoke` named routes,
 * `@matcher` references and the files of `tls <cert> <key>`.
 */
export function provideDefinition(contexts: ContextResolver, position: Position, paths: PathResolver | undefined): Location[] {
  const { document } = contexts;
  const statement = statementAt(document.statements, position.line, position.character);
  const token = statement && tokenAt(statement, position.line, position.character);
  if (!statement || !token) return [];
  const { role } = contexts.get(statement);
  const here = (target: Statement): Location[] => [{ uri: document.uri, range: target.tokens[0]?.range ?? target.range }];

  const target = importTarget(statement, contexts);
  if (target && target.range === token.range) {
    const snippet = document.statements.find((s) => {
      const r = contexts.get(s).role;
      return r.kind === 'snippet' && r.name === token.value;
    });
    if (snippet) return here(snippet);
    return files(paths, token);
  }
  if (role.kind === 'directive' && nameOf(statement) === 'invoke' && token !== statement.tokens[0]) {
    const route = document.statements.find((s) => {
      const r = contexts.get(s).role;
      return r.kind === 'named-route' && r.name === token.value;
    });
    return route ? here(route) : [];
  }
  if (role.kind === 'directive' && token.value.startsWith('@') && token !== statement.tokens[0]) {
    for (let parent = statement.parent; ; parent = parent.parent) {
      const statements = parent ? (parent.block?.statements ?? []) : document.statements;
      const definition = statements.find((s) => contexts.get(s).role.kind === 'matcher-definition' && nameOf(s) === token.value);
      if (definition) return here(definition);
      if (!parent) return [];
    }
  }
  const pair = certificatePair(statement, contexts);
  if (pair && (token === pair.certificate || token === pair.key)) return files(paths, token);
  return [];
}

function files(paths: PathResolver | undefined, token: Token): Location[] {
  if (!paths || !isLocalFileReference(token.value)) return [];
  return paths.resolve(token.value).map((file) => ({ uri: pathToFileURL(file).toString(), range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } } }));
}
