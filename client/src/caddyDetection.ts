import * as path from 'path';

/** Languages a document may have before detection switches it to Caddyfile. */
const SWITCHABLE_LANGUAGES = new Set(['plaintext', 'ini', 'properties', 'conf']);

/**
 * Absolute patterns of the files a Caddyfile imports: `import sites/*.caddy`,
 * `import /etc/caddy/snippets/security`. Snippet names (`import logging`) are
 * included as relative paths too, since Caddy treats a name without a matching
 * snippet as a file.
 * @param text Caddyfile text.
 * @param file Absolute path of the Caddyfile.
 */
export function importPatterns(text: string, file: string): string[] {
  const directory = path.dirname(file);
  const patterns: string[] = [];
  for (const [, target] of text.matchAll(/^[ \t]*import[ \t]+("[^"]+"|`[^`]+`|[^\s{}#]+)/gm)) {
    const value = target.replace(/^["`]|["`]$/g, '');
    if (value.includes('{')) continue;
    patterns.push(path.isAbsolute(value) ? path.normalize(value) : path.join(directory, value));
  }
  return patterns;
}

/** Whether a file matches one of the import patterns (glob `*` and `?` within one path segment). */
export function matchesImport(file: string, patterns: readonly string[]): boolean {
  const normalized = toSlashes(path.normalize(file));
  return patterns.some((pattern) => globToRegExp(toSlashes(pattern)).test(normalized));
}

/**
 * Whether a document may be switched to Caddyfile because a Caddyfile imports it.
 * @param doc Language, file name and URI scheme of the document.
 */
export function isDetectionCandidate(doc: { languageId: string; uriScheme: string }): boolean {
  return doc.uriScheme === 'file' && SWITCHABLE_LANGUAGES.has(doc.languageId);
}

function toSlashes(value: string): string {
  return value.replace(/\\/g, '/');
}

function globToRegExp(pattern: string): RegExp {
  const source = pattern
    .split('')
    .map((ch) => (ch === '*' ? '[^/]*' : ch === '?' ? '[^/]' : ch.replace(/[.+^${}()|[\]\\]/g, '\\$&')))
    .join('');
  // eslint-disable-next-line security/detect-non-literal-regexp -- built from escaped path characters
  return new RegExp(`^${source}$`, process.platform === 'win32' ? 'i' : '');
}
