import { performance } from 'perf_hooks';
import { getCatalog } from '../../server/src/catalog/catalog';
import { parseCaddyfile } from '../../server/src/parser/parser';
import { DEFAULT_LINT_OPTIONS } from '../../server/src/validation/rules/shared';
import { validate } from '../../server/src/validation/validator';

describe('large Caddyfile performance', () => {
  it('parses and validates more than 5,000 lines in under one second', () => {
    const text = ['example.com {', ...Array.from({ length: 5_100 }, (_, index) => `\theader X-Corpus-${index} value`), '}'].join('\n');

    // Warm the catalog and JIT before measuring the user-visible document pass.
    getCatalog();
    parseCaddyfile('localhost {\n\trespond ok\n}', 'untitled:warmup');

    const started = performance.now();
    const document = parseCaddyfile(text, 'untitled:large-Caddyfile');
    const diagnostics = validate(document, getCatalog(), {
      ...DEFAULT_LINT_OPTIONS,
      missingFiles: false,
      tls: { ...DEFAULT_LINT_OPTIONS.tls, enabled: false },
      security: { ...DEFAULT_LINT_OPTIONS.security, enabled: false },
    });
    const elapsedMs = performance.now() - started;

    expect(document.lineCount).toBeGreaterThan(5_000);
    expect(diagnostics).toEqual([]);
    expect(elapsedMs).toBeLessThan(1_000);
  });
});
