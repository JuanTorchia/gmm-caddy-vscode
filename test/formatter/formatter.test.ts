import * as fs from 'fs';
import * as path from 'path';
import { formatEdits, formatText } from '../../server/src/formatting/formatter';
import { tokenize } from '../../server/src/parser/tokenizer';
import { FIXTURES } from '../helpers/lint';

function caddyfiles(dir: string): string[] {
  return fs
    .readdirSync(path.join(FIXTURES, dir), { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('Caddyfile'))
    .map((entry) => path.relative(FIXTURES, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
    .sort();
}

const read = (relative: string): string => fs.readFileSync(path.join(FIXTURES, relative), 'utf8');
const words = (text: string): string[] => tokenize(text).tokens.map((t) => t.text);
const SOURCES = [...caddyfiles('valid'), ...caddyfiles('plugins')];

describe('formatter safety on every fixture', () => {
  it.each(SOURCES)('%s keeps lines and tokens and is idempotent', (fixture) => {
    const original = read(fixture);
    const formatted = formatText(original);
    expect(formatted.split('\n')).toHaveLength(original.split('\n').length);
    expect(words(formatted)).toEqual(words(original));
    expect(tokenize(formatted).comments.map((c) => c.text)).toEqual(tokenize(original).comments.map((c) => c.text));
    expect(formatText(formatted)).toBe(formatted);
  });
});

/**
 * test/fixtures/caddy-fmt holds the output of `caddy fmt` (caddy:2 image) for every corpus file it
 * changes without adding or removing lines. Every other corpus file is already what `caddy fmt` writes.
 */
describe('consistency with caddy fmt', () => {
  const reformatted = new Set(caddyfiles('caddy-fmt').map((file) => file.replace(/^caddy-fmt\//, '')));

  it('covers the files caddy fmt rewrites', () => {
    expect(reformatted.size).toBeGreaterThan(10);
  });

  it.each(SOURCES.filter((file) => file !== 'plugins/caddy-website-demo.Caddyfile'))('%s', (fixture) => {
    const expected = reformatted.has(fixture) ? read(`caddy-fmt/${fixture}`) : read(fixture);
    expect(formatText(read(fixture))).toBe(expected);
  });
});

describe('formatter', () => {
  it('indents with one tab per block and normalizes spacing', () => {
    const input = 'example.com   {\n  reverse_proxy    app:8080   {\n        header_up  Host {host}   # keep\n  }\n    }\n';
    expect(formatText(input)).toBe('example.com {\n\treverse_proxy app:8080 {\n\t\theader_up Host {host} # keep\n\t}\n}\n');
  });

  it('never adds, removes or joins lines', () => {
    const input = '\n\n\nexample.com\n{\n\n\n  respond hi\n}\nother.com {\n}\n';
    expect(formatText(input)).toBe('\n\n\nexample.com\n{\n\n\n\trespond hi\n}\nother.com {\n}\n');
  });

  it('keeps heredocs, multi-line strings and continued lines as written', () => {
    const input = 'example.com {\n  respond <<HTML\n      <p>  hi  </p>\n      HTML 200\n  respond "a\n   b"\n  reverse_proxy a \\\n      b\n}\n';
    expect(formatText(input)).toBe('example.com {\n\trespond <<HTML\n      <p>  hi  </p>\n      HTML 200\n\trespond "a\n   b"\n  reverse_proxy a \\\n      b\n}\n');
  });

  it('keeps CRLF line endings', () => {
    expect(formatText('example.com {\r\n  respond hi\r\n}\r\n')).toBe('example.com {\r\n\trespond hi\r\n}\r\n');
  });

  it('returns one edit per changed line', () => {
    const edits = formatEdits('example.com {\n  respond hi\n\trespond ok\n}\n');
    expect(edits).toEqual([{ range: { start: { line: 1, character: 0 }, end: { line: 1, character: 12 } }, newText: '\trespond hi' }]);
  });
});
