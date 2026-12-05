import { SymbolKind } from 'vscode-languageserver-types';
import { provideFoldingRanges } from '../../server/src/folding/foldingProvider';
import { parseCaddyfile } from '../../server/src/parser/parser';
import { provideSymbols } from '../../server/src/symbols/symbolsProvider';
import { contextsOf } from '../helpers/caddy';

describe('document symbols', () => {
  it('outlines global options, snippets, named routes, sites and their contents', () => {
    const text = '{\n\temail a@b.c\n}\n(common) {\n\tencode\n}\n&(api) {\n\treverse_proxy app\n}\nexample.com, www.example.com {\n\timport common\n\t@api path /api/*\n\thandle @api {\n\t\tinvoke api\n\t}\n}\n';
    const symbols = provideSymbols(contextsOf(text));
    expect(symbols.map((s) => [s.name, s.kind])).toEqual([
      ['Global options', SymbolKind.Module],
      ['(common)', SymbolKind.Function],
      ['&(api)', SymbolKind.Function],
      ['example.com, www.example.com', SymbolKind.Namespace],
    ]);
    const site = symbols[3];
    expect(site.children!.map((s) => [s.name, s.detail])).toEqual([
      ['import common', undefined],
      ['@api', 'path /api/*'],
      ['handle', '@api'],
    ]);
    expect(site.children![2].children!.map((s) => s.name)).toEqual(['invoke']);
    expect(symbols[0].children!.map((s) => s.name)).toEqual(['email']);
  });

  it('wraps a single site without braces', () => {
    const symbols = provideSymbols(contextsOf('localhost\n\nrespond "hi"\nfile_server {\n\tbrowse\n}\n'));
    expect(symbols).toHaveLength(1);
    expect(symbols[0].name).toBe('localhost');
    expect(symbols[0].children!.map((s) => s.name)).toEqual(['respond', 'file_server']);
  });
});

describe('folding', () => {
  it('folds blocks, heredocs and comment runs', () => {
    const doc = parseCaddyfile('# a\n# b\nexample.com {\n\trespond <<HTML\n\t\t<p>\n\t\t</p>\n\t\tHTML 200\n\thandle {\n\t\tabort\n\t}\n}\n', 'u');
    expect(provideFoldingRanges(doc)).toEqual([
      { startLine: 2, endLine: 9 },
      { startLine: 7, endLine: 8 },
      { startLine: 3, endLine: 5 },
      { startLine: 0, endLine: 1, kind: 'comment' },
    ]);
  });
});
