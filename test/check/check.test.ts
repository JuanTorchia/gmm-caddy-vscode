import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { runCheck } from '../../server/src/check';
import { codes, FIXTURES, lintFixture } from '../helpers/lint';

const matcherFile = path.resolve(__dirname, '../../.github/caddyfile-check-matcher.json');
const { problemMatcher } = JSON.parse(fs.readFileSync(matcherFile, 'utf8'));
const LINE = new RegExp(problemMatcher[0].pattern[0].regexp);

function check(args: string[], cwd = FIXTURES): { code: number; out: string[]; err: string } {
  const out: string[] = [];
  const err: string[] = [];
  const code = runCheck(args, { out: (line) => out.push(line), err: (line) => err.push(line) }, cwd);
  return { code, out, err: err.join('\n') };
}

describe('check command', () => {
  let dir: string;
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'caddyfile-check-'));
    fs.writeFileSync(path.join(dir, 'error'), 'example.com {\n\trespond @missing 404\n}\n');
    fs.writeFileSync(path.join(dir, 'warning'), '\uFEFFexample.com {\n\treverse_proxi app:8080\n}\n');
    fs.writeFileSync(path.join(dir, 'multiline'), 'example.com {\n\t"foo\n::error::x" bar\n}\n');
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('passes on a valid Caddyfile', () => {
    expect(check(['valid/projects/hoppscotch-aio-subpath-access.Caddyfile'])).toEqual({
      code: 0,
      out: ['1 file checked: 0 errors, 0 warnings, 0 notices'],
      err: '',
    });
  });

  it('prints the position, severity and rule of each problem and fails on errors', () => {
    const { code, out } = check(['error', 'warning'], dir);
    expect(code).toBe(1);
    expect(out[0]).toMatch(/^error:2:10: error: Matcher @missing .* \[undefined-matcher\]$/);
    expect(out[1]).toMatch(/^warning:2:2: warning: Unknown directive "reverse_proxi"\. .* \[unknown-directive\]$/);
    expect(out[2]).toBe('2 files checked: 1 error, 1 warning, 0 notices');
  });

  it('fails on warnings only when asked', () => {
    expect(check(['warning'], dir).code).toBe(0);
    expect(check(['--fail-on', 'warning', 'warning'], dir).code).toBe(1);
  });

  it('reports what the editor reports, in lines the problem matcher reads', () => {
    for (const name of fs.readdirSync(path.join(FIXTURES, 'rejected'))) {
      const relative = `rejected/${name}`;
      const { code, out } = check(['--fail-on', 'warning', relative]);
      expect(code).toBe(1);
      const matches = out.slice(0, -1).map((line) => LINE.exec(line));
      expect(matches.map((match) => match?.[6]).sort()).toEqual(codes(lintFixture(relative)).sort());
      expect(new Set(matches.map((match) => match?.[1]))).toEqual(new Set([relative]));
    }
  });

  it('keeps a message that quotes several lines on one line', () => {
    const { out } = check(['multiline'], dir);
    expect(out[0]).toMatch(/^multiline:2:2: warning: Unknown directive "foo ::error::x"\. .* \[unknown-directive\]$/);
  });

  it('returns 2 for unreadable files and still checks the others', () => {
    const { code, out, err } = check(['nope', 'error'], dir);
    expect(code).toBe(2);
    expect(err).toBe('nope: cannot be read (ENOENT)');
    expect(out[0]).toContain('[undefined-matcher]');
  });

  it('explains wrong usage', () => {
    for (const args of [[], ['--nope'], ['--fail-on', 'info', 'error']]) {
      const { code, err } = check(args, dir);
      expect(code).toBe(2);
      expect(err).toContain('Usage: caddyfile-language-server check');
    }
    expect(check(['--help']).code).toBe(0);
  });
});
