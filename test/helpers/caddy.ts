import { getCatalog } from '../../server/src/catalog/catalog';
import { ContextResolver } from '../../server/src/catalog/context';
import { parseCaddyfile } from '../../server/src/parser/parser';

export function contextsOf(text: string, uri = 'file:///etc/caddy/Caddyfile'): ContextResolver {
  return new ContextResolver(getCatalog(), parseCaddyfile(text, uri));
}

/** Text and cursor from a template with a `|` marking the cursor. */
export function withCursor(template: string): { text: string; line: number; character: number } {
  const offset = template.indexOf('|');
  const text = template.slice(0, offset) + template.slice(offset + 1);
  const before = text.slice(0, offset).split('\n');
  return { text, line: before.length - 1, character: before[before.length - 1].length };
}
