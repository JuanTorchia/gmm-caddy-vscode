import fs from 'fs';
import path from 'path';
import { codes, lint } from '../helpers/lint';

const ROOT = path.resolve(__dirname, '../../examples');
const FILES = [
  'secure-reverse-proxy/Caddyfile',
  'imports/Caddyfile',
  'imports/snippets/security.caddy',
  'diagnostics/Caddyfile',
  'certificates/Caddyfile',
];

function expected(text: string): string[] {
  return [...text.matchAll(/# EXPECT:\s*([^\n]+)/g)]
    .flatMap((match) => match[1].trim().split(/\s+/))
    .sort();
}

describe('documented examples', () => {
  it.each(FILES)('%s opens without crashing and has the documented diagnostics', (relative) => {
    const file = path.join(ROOT, relative);
    const text = fs.readFileSync(file, 'utf8');
    expect(codes(lint(text, {}, file, undefined, [ROOT])).sort()).toEqual(expected(text));
  });
});
