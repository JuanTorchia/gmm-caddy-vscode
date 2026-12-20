import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';

const MAX_MATCHES = 500;
const MAX_ANCESTORS = 6;
const GLOB_CHARS = /[*?[]/;
/** `Caddyfile`, `Caddyfile.prod`, `site.Caddyfile`, `snippets.caddy`, … */
const CONFIG_FILE = /(caddyfile[^/\\]*|\.caddy)$/i;

/** Converts a `file:` URI to a path, or undefined for other schemes. */
export function uriToPath(uri: string): string | undefined {
  if (!uri.startsWith('file:')) return undefined;
  try {
    return fileURLToPath(uri);
  } catch {
    return undefined;
  }
}

/** Minimal filesystem view, injectable for tests. */
export interface FileSystem {
  isFile(absolutePath: string): boolean;
  isDirectory(absolutePath: string): boolean;
  list(absolutePath: string): string[];
}

/* eslint-disable security/detect-non-literal-fs-filename -- probes only paths derived from the config, its directory and the workspace */
/** Paths that cannot be read (EACCES below `/etc/ssl/private`, `/root`, …) count as missing. */
function stat(p: string): fs.Stats | undefined {
  try {
    return fs.statSync(p, { throwIfNoEntry: false });
  } catch {
    return undefined;
  }
}

export const nodeFileSystem: FileSystem = {
  isFile: (p) => stat(p)?.isFile() ?? false,
  isDirectory: (p) => stat(p)?.isDirectory() ?? false,
  list: (p) => {
    try {
      return fs.readdirSync(p);
    } catch {
      return [];
    }
  },
};
/* eslint-enable security/detect-non-literal-fs-filename */

/**
 * Resolves file references in a Caddyfile (`import`, `tls <cert> <key>`, …) to files
 * that exist locally.
 *
 * `import` paths are relative to the importing file; certificate paths are relative
 * to Caddy's working directory, which is usually the Caddyfile's directory
 * (`/etc/caddy`, `/srv` in containers). Relative references are tried against the
 * file's directory, its ancestors and the workspace folders. Absolute production
 * paths such as `/etc/caddy/certs/site.pem` are also tried below each workspace
 * folder (`<ws>/etc/caddy/certs/site.pem`, `<ws>/caddy/certs/site.pem`,
 * `<ws>/certs/site.pem`) so a repository that mirrors the server still resolves.
 */
export class PathResolver {
  constructor(
    readonly documentPath: string,
    readonly workspaceRoots: readonly string[],
    private readonly fileSystem: FileSystem = nodeFileSystem
  ) {}

  /** Existing files matched by a path or a wildcard, in sorted order. */
  resolve(reference: string): string[] {
    for (const candidate of this.candidates(reference)) {
      const matches = this.expand(candidate);
      if (matches.length > 0) return matches;
    }
    return [];
  }

  /** A resolver for another file of the same workspace, e.g. a file this one imports. */
  forFile(documentPath: string): PathResolver {
    return new PathResolver(documentPath, this.workspaceRoots, this.fileSystem);
  }

  /** Every Caddy config file under the workspace folders, bounded by `limit`. */
  workspaceConfigFiles(limit: number): string[] {
    const files: string[] = [];
    const queue = [...this.workspaceRoots];
    let visited = 0;
    while (queue.length > 0 && visited < limit && files.length < limit) {
      const dir = queue.shift()!;
      for (const entry of this.fileSystem.list(dir).sort()) {
        if (++visited > limit) break;
        if (entry.startsWith('.') || entry === 'node_modules') continue;
        const child = path.join(dir, entry);
        if (CONFIG_FILE.test(entry) && this.fileSystem.isFile(child)) files.push(child);
        else if (this.fileSystem.isDirectory(child)) queue.push(child);
      }
    }
    return files;
  }

  /** The directory of the document: the base of its relative `import` paths. */
  prefixDirectory(): string {
    return path.dirname(this.documentPath);
  }

  private candidates(reference: string): string[] {
    const normalized = reference.replace(/\\/g, '/');
    const candidates: string[] = [];
    if (path.isAbsolute(normalized) || /^[a-zA-Z]:\//.test(normalized)) {
      const segments = normalized.replace(/^[a-zA-Z]:/, '').split('/').filter(Boolean);
      const bases = [this.prefixDirectory(), ...this.workspaceRoots];
      const mapped = (tailLength: number): string[] =>
        bases.map((base) => path.join(base, segments.slice(segments.length - tailLength).join('/')));
      // The copy being edited wins over the live system path (the machine may run its own Caddy),
      // but a lone file name in the workspace is weaker evidence than the absolute path itself.
      for (let length = segments.length; length >= 2; length--) candidates.push(...mapped(length));
      candidates.push(normalized);
      // A bare mask such as `*.conf` would match unrelated files at the workspace root.
      if (segments.length > 0 && !GLOB_CHARS.test(segments[segments.length - 1])) candidates.push(...mapped(1));
    } else {
      const bases = [this.prefixDirectory(), ...this.ancestors(), ...this.workspaceRoots];
      for (const base of bases) candidates.push(path.join(base, normalized));
    }
    return [...new Set(candidates)];
  }

  private ancestors(): string[] {
    const result: string[] = [];
    let dir = path.dirname(this.documentPath);
    for (let i = 0; i < MAX_ANCESTORS; i++) {
      result.push(dir);
      if (this.workspaceRoots.some((root) => path.resolve(root) === path.resolve(dir))) break;
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
    return result;
  }

  private expand(pattern: string): string[] {
    if (!GLOB_CHARS.test(pattern)) {
      if (this.fileSystem.isFile(pattern)) return [pattern];
      return [];
    }
    const { root, segments } = splitPath(pattern);
    let current = [root];
    for (const [index, segment] of segments.entries()) {
      const last = index === segments.length - 1;
      const next: string[] = [];
      for (const dir of current) {
        if (!GLOB_CHARS.test(segment)) {
          next.push(path.join(dir, segment));
          continue;
        }
        const matcher = globToRegExp(segment);
        for (const entry of this.fileSystem.list(dir).sort()) {
          if ((!entry.startsWith('.') || segment.startsWith('.')) && matcher.test(entry)) next.push(path.join(dir, entry));
        }
      }
      current = last
        ? next.filter((candidate) => this.fileSystem.isFile(candidate))
        : next.filter((candidate) => this.fileSystem.isDirectory(candidate));
      if (current.length > MAX_MATCHES) current = current.slice(0, MAX_MATCHES);
    }
    return current;
  }
}

function splitPath(pattern: string): { root: string; segments: string[] } {
  const parsed = path.parse(pattern);
  const root = parsed.root || '.';
  return { root, segments: pattern.slice(parsed.root.length).split(/[\\/]/).filter(Boolean) };
}

/** Converts one path segment of a glob(3) mask into an anchored regular expression. */
export function globToRegExp(segment: string): RegExp {
  let source = '';
  for (let i = 0; i < segment.length; i++) {
    const ch = segment[i];
    if (ch === '*') source += '[^/]*';
    else if (ch === '?') source += '[^/]';
    else if (ch === '[') {
      const end = segment.indexOf(']', i + 1);
      if (end === -1) {
        source += '\\[';
        continue;
      }
      const body = segment.slice(i + 1, end).replace(/^!/, '^').replace(/\\/g, '\\\\');
      source += `[${body}]`;
      i = end;
    } else source += ch.replace(/[.+^${}()|\\]/g, '\\$&');
  }
  // eslint-disable-next-line security/detect-non-literal-regexp -- built from escaped glob characters
  return new RegExp(`^${source}$`);
}

/** Builds a resolver for a document on disk, or undefined for untitled/remote documents. */
export function createPathResolver(
  documentUri: string,
  workspaceRoots: readonly string[],
  fileSystem: FileSystem = nodeFileSystem
): PathResolver | undefined {
  const documentPath = uriToPath(documentUri);
  return documentPath ? new PathResolver(documentPath, workspaceRoots, fileSystem) : undefined;
}
