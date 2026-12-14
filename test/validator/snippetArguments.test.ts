import { DiagnosticSeverity, Range } from 'vscode-languageserver-types';
import { provideQuickFixes } from '../../server/src/codeactions/quickFixProvider';
import { codes, lint } from '../helpers/lint';

function greet(placeholder: string, calls = 'import greet hello'): string {
  return `(greet) {\n\trespond ${placeholder}\n}\nexample.com {\n\t${calls}\n}\n`;
}

describe('local snippet arguments', () => {
  it('reports an index outside the arguments provided by this import', () => {
    expect(lint(greet('{args[1]}'))).toMatchObject([{
      code: 'missing-snippet-argument', severity: DiagnosticSeverity.Warning,
      range: Range.create(4, 8, 4, 13), message: expect.stringContaining('{args[1]}'),
    }]);
  });

  it('suggests migrating the old dot syntax only once across calls', () => {
    const diagnostics = lint(greet('"Hello {args.0}!"', 'import greet hello\n\timport greet goodbye'));
    const range = Range.create(1, 16, 1, 24);
    expect(diagnostics).toMatchObject([{ code: 'deprecated-snippet-argument', severity: DiagnosticSeverity.Warning, range }]);
    expect(provideQuickFixes('untitled:Caddyfile', diagnostics)).toMatchObject([{
      edit: { changes: { 'untitled:Caddyfile': [{ range, newText: '{args[0]}' }] } },
    }]);
  });

  it('accepts the first argument of a one-argument import', () => {
    expect(lint(greet('{args[0]}'))).toEqual([]);
  });

  it('counts quoted tokens and reports only the short call and its highest required index', () => {
    const calls = 'import greet one two three\n\timport greet "one two" # three\n\timport greet one two three four';
    expect(lint(greet('"{args[1]}:{args[2]}:{args[2]}"', calls))).toMatchObject([{
      code: 'missing-snippet-argument', range: Range.create(5, 8, 5, 13), message: expect.stringContaining('{args[2]}'),
    }]);
  });

  it('checks each short import, including zero arguments and nested blocks', () => {
    const text = '(greet) {\n\thandle {\n\t\trespond {args[1]}\n\t}\n}\nexample.com {\n\timport greet\n\timport greet hi {\n\t\tkey value\n\t}\n}\n';
    expect(lint(text).map((d) => d.range.start.line)).toEqual([6, 7]);
  });

  it('checks top-level imports with a block and excludes the block from the count', () => {
    const text = '(site) {\n\thttps://{args[0]} {\n\t\t{block}\n\t}\n}\nimport site {\n\trespond hello\n}\n';
    expect(codes(lint(text))).toEqual(['missing-snippet-argument']);
  });

  it('also checks fixed indexes in old syntax and keeps multiline edits precise', () => {
    expect(lint(greet('`Hello\r\n  {args.10}`'))).toMatchObject([
      { code: 'deprecated-snippet-argument', range: Range.create(2, 2, 2, 11) },
      { code: 'missing-snippet-argument' },
    ]);
  });

  it.each(['{args[:]}', '{args[:1]}', '{args[1:]}', '{args[0:1]}', '\\{args.0}', '\\{args[1]}', 'hi # {args[1]}'])('ignores %s', (value) => {
    expect(lint(greet(value))).toEqual([]);
  });

  it.each(['import {$TARGET} hello', 'import greet {$ARGS}', 'import greet {$ARGS:one two}', 'import greet {args[:]}', 'import greet {block}', 'import greet {env.VALUE}', 'import other', 'import *.caddy'])('skips unresolved calls like %s', (call) => {
    expect(lint(greet('{args[3]}', call))).toEqual([]);
  });

  it('keeps a dynamic call from masking a separate static one', () => {
    expect(codes(lint(greet('{args[1]}', 'import greet {args[:]}\n\timport greet hello')))).toEqual(['missing-snippet-argument']);
  });

  it('ignores ambiguous definitions, unused snippets and placeholders outside snippets', () => {
    expect(codes(lint(`(greet) {\n}\n${greet('{args[1]}')}`))).toEqual(['duplicate-snippet']);
    expect(lint(greet('{args.0}', 'respond {args.1}'))).toEqual([]);
  });

  it('does not treat an earlier file import as a call to a later snippet', () => {
    expect(lint('import greet\n(greet) {\n\trespond {args[0]}\n}\n')).toEqual([]);
  });

  it('distinguishes fixed indexes from slices in the same snippet', () => {
    const text = '(greet) {\n\trewrite {args[0]}{uri}\n\treverse_proxy {args[1:]}\n}\nexample.com {\n\timport greet /api\n\timport greet\n}\n';
    expect(lint(text)).toMatchObject([{ code: 'missing-snippet-argument', range: Range.create(6, 8, 6, 13) }]);
  });

  it('respects the placeholder switch and individual suppressions', () => {
    expect(lint(greet('{args.2}'), { placeholders: false })).toEqual([]);
    expect(lint(greet('{args.2} # gmm-lint-disable-line deprecated-snippet-argument', 'import greet # gmm-lint-disable-line missing-snippet-argument'))).toEqual([]);
  });
});
