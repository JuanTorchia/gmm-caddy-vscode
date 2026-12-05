import * as path from 'path';
import { importPatterns, isDetectionCandidate, matchesImport } from '../../client/src/caddyDetection';

const root = path.resolve('/etc/caddy');

describe('imported file detection', () => {
  it('collects import paths relative to the Caddyfile, skipping placeholders', () => {
    const text = 'import snippets/*\n\timport "sites/app.conf"\nimport /opt/caddy/common\nimport {args[0]}\n# import ignored\nimport logging\n';
    expect(importPatterns(text, path.join(root, 'Caddyfile'))).toEqual([
      path.join(root, 'snippets/*'),
      path.join(root, 'sites/app.conf'),
      path.normalize('/opt/caddy/common'),
      path.join(root, 'logging'),
    ]);
  });

  it('matches files against import globs within one path segment', () => {
    const patterns = [path.join(root, 'snippets/*'), path.join(root, 'sites/*.conf')];
    expect(matchesImport(path.join(root, 'snippets/security'), patterns)).toBe(true);
    expect(matchesImport(path.join(root, 'sites/app.conf'), patterns)).toBe(true);
    expect(matchesImport(path.join(root, 'sites/nested/app.conf'), patterns)).toBe(false);
    expect(matchesImport(path.join(root, 'other'), patterns)).toBe(false);
  });

  it('only switches plain file documents', () => {
    expect(isDetectionCandidate({ languageId: 'plaintext', uriScheme: 'file' })).toBe(true);
    expect(isDetectionCandidate({ languageId: 'nginx', uriScheme: 'file' })).toBe(false);
    expect(isDetectionCandidate({ languageId: 'plaintext', uriScheme: 'untitled' })).toBe(false);
  });
});
