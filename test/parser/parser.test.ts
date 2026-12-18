import { nameOf } from '../../server/src/parser/ast';
import { enclosingStatement, parseCaddyfile, statementAt, walk } from '../../server/src/parser/parser';
import { tokenize } from '../../server/src/parser/tokenizer';

const values = (text: string): string[] => tokenize(text).tokens.map((t) => t.value);

describe('tokenizer', () => {
  it('splits on whitespace and keeps placeholders in one token', () => {
    expect(values('reverse_proxy {upstream} localhost:8080')).toEqual(['reverse_proxy', '{upstream}', 'localhost:8080']);
  });

  it('unquotes double-quoted and backtick tokens', () => {
    const { tokens } = tokenize('respond "Hello, \\"world\\"" `a "b" c` "x\\ny"');
    expect(tokens.map((t) => t.value)).toEqual(['respond', 'Hello, "world"', 'a "b" c', 'x\\ny']);
    expect(tokens.map((t) => t.quote)).toEqual([undefined, '"', '`', '"']);
  });

  it('only starts a quote at the start of a token', () => {
    expect(values('header X-Foo a"b')).toEqual(['header', 'X-Foo', 'a"b']);
  });

  it('only starts a comment at the start of a token', () => {
    const { tokens, comments } = tokenize('respond /a#b 200 # done\n# whole line');
    expect(tokens.map((t) => t.value)).toEqual(['respond', '/a#b', '200']);
    expect(comments.map((c) => c.text)).toEqual(['# done', '# whole line']);
  });

  it('joins lines continued with a backslash into one logical line', () => {
    const { tokens } = tokenize('reverse_proxy a \\\n  b\nrespond');
    expect(tokens.map((t) => [t.value, t.line])).toEqual([
      ['reverse_proxy', 0],
      ['a', 0],
      ['b', 0],
      ['respond', 1],
    ]);
  });

  it('reads heredocs and strips the closing marker indentation', () => {
    const { tokens, heredocs, errors } = tokenize('respond <<HTML\n\t<p>hi</p>\n\tHTML 200');
    expect(errors).toEqual([]);
    expect(tokens.map((t) => t.value)).toEqual(['respond', '<p>hi</p>', '200']);
    expect(tokens[1].quote).toBe('heredoc');
    expect(heredocs).toHaveLength(1);
  });

  it('reports broken heredocs and unterminated strings', () => {
    expect(tokenize('respond <<END!\nx\nEND!').errors[0].message).toMatch(/heredoc marker/);
    expect(tokenize('respond <<<END\nx\nEND').errors[0].message).toMatch(/Too many/);
    expect(tokenize('respond <<END\nnever closed').errors[0].message).toMatch(/Incomplete heredoc/);
    expect(tokenize('respond "open').errors[0].message).toMatch(/Unterminated/);
  });

  it('treats an escaped << as a plain token', () => {
    expect(values('respond \\<<EOF\nfoo')).toEqual(['respond', '<<EOF', 'foo']);
  });
});

describe('parser', () => {
  it('nests blocks and records their braces', () => {
    const doc = parseCaddyfile('{\n\temail a@b.c\n}\n\nexample.com {\n\thandle /api/* {\n\t\treverse_proxy app:8080\n\t}\n}\n', 'file:///Caddyfile');
    expect(doc.errors).toEqual([]);
    expect(doc.statements.map((s) => s.tokens.length)).toEqual([0, 1]);
    const names = [...walk(doc.statements)].map(nameOf);
    expect(names).toEqual(['', 'email', 'example.com', 'handle', 'reverse_proxy']);
    const handle = doc.statements[1].block!.statements[0];
    expect(handle.parent).toBe(doc.statements[1]);
    expect(handle.block!.close!.range.start.line).toBe(7);
  });

  it('attaches a { on the next line to a site address', () => {
    const doc = parseCaddyfile('example.com\n{\n\trespond hi\n}\n', 'file:///Caddyfile');
    expect(doc.errors).toEqual([]);
    expect(doc.statements).toHaveLength(1);
    expect(nameOf(doc.statements[0].block!.statements[0])).toBe('respond');
  });

  it('continues a site address list on the next line after a trailing comma', () => {
    const doc = parseCaddyfile('a.com,\nb.com,\nc.com\n{\n\trespond hi\n}\nd.com {\n\treverse_proxi app:80\n}\n', 'file:///Caddyfile');
    expect(doc.errors).toEqual([]);
    expect(doc.statements.map((s) => s.tokens.map((t) => t.value))).toEqual([['a.com,', 'b.com,', 'c.com'], ['d.com']]);
    expect(nameOf(doc.statements[0].block!.statements[0])).toBe('respond');
    expect(nameOf(doc.statements[1].block!.statements[0])).toBe('reverse_proxi');
  });

  it('ends a line inside a block even after a trailing comma', () => {
    const doc = parseCaddyfile('example.com {\n\theader X-A a,\n\trespond hi\n}\n', 'u');
    expect(doc.statements[0].block!.statements.map(nameOf)).toEqual(['header', 'respond']);
  });

  it('reports unbalanced braces', () => {
    expect(parseCaddyfile('example.com {\n\trespond hi\n', 'u').errors.map((e) => e.message)).toEqual(["Unclosed '{': the block is never closed with '}'."]);
    expect(parseCaddyfile('example.com {\n}\n}\n', 'u').errors.map((e) => e.range.start.line)).toEqual([2]);
  });

  it('does not treat placeholders or quoted braces as blocks', () => {
    const doc = parseCaddyfile('respond "{" {host}\n', 'u');
    expect(doc.errors).toEqual([]);
    expect(doc.statements[0].block).toBeUndefined();
  });

  it('keeps environment placeholders in matchers and site addresses out of the block structure', () => {
    const doc = parseCaddyfile(
      '{$DOMAIN:localhost} {\n\t@host host {$DOMAIN}\n\t@cel expression `{path}.startsWith("/a")`\n\trespond @host 200\n}\nexample.com {\n}\n',
      'u'
    );
    expect(doc.errors).toEqual([]);
    expect(doc.statements.map(nameOf)).toEqual(['{$DOMAIN:localhost}', 'example.com']);
    expect(doc.statements[0].block!.statements.map(nameOf)).toEqual(['@host', '@cel', 'respond']);
    expect(doc.statements[0].block!.close!.range.start.line).toBe(4);
  });

  it('finds the statement and block around a position', () => {
    const doc = parseCaddyfile('example.com {\n\thandle {\n\t\trespond hi\n\t}\n}\n', 'u');
    expect(nameOf(statementAt(doc.statements, 2, 3)!)).toBe('respond');
    expect(nameOf(enclosingStatement(doc.statements, 2, 2)!)).toBe('handle');
    expect(nameOf(enclosingStatement(doc.statements, 1, 1)!)).toBe('example.com');
    expect(enclosingStatement(doc.statements, 0, 2)).toBeUndefined();
  });
});
