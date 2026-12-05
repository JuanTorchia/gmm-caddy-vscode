import { getCatalog } from '../../server/src/catalog/catalog';
import { provideHover } from '../../server/src/hover/hoverProvider';
import { contextsOf, withCursor } from '../helpers/caddy';

const hoverText = (template: string): string | undefined => {
  const { text, line, character } = withCursor(template);
  const hover = provideHover(contextsOf(text), getCatalog(), { line, character });
  return hover ? (hover.contents as { value: string }).value : undefined;
};

describe('hover', () => {
  it('documents directives with syntax and a link to caddyserver.com', () => {
    const value = hoverText('example.com {\n\treverse_pr|oxy app:8080\n}')!;
    expect(value).toContain('**reverse_proxy** — directive');
    expect(value).toContain('```caddyfile\nreverse_proxy [<matcher>] [<upstreams...>] {…}\n```');
    expect(value).toContain('[Caddy documentation](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)');
  });

  it('documents global options and subdirectives', () => {
    expect(hoverText('{\n\temai|l a@b.c\n}')).toContain('**email** — global option');
    const sub = hoverText('example.com {\n\treverse_proxy app {\n\t\tlb_pol|icy first\n\t}\n}')!;
    expect(sub).toContain('**lb_policy** — subdirective of reverse_proxy');
    expect(sub).toContain('lb_policy <name> [<options...>]');
  });

  it('documents matchers and named matcher references', () => {
    expect(hoverText('example.com {\n\t@api pa|th /api/*\n}')).toContain('**path** — request matcher');
    expect(hoverText('example.com {\n\t@api {\n\t\theader_re|gexp X a\n\t}\n}')).toContain('**header_regexp** — request matcher');
    expect(hoverText('example.com {\n\t@api path /api/*\n\trespond @a|pi 200\n}')).toBe('Named matcher `@api`\n\n```caddyfile\n@api path /api/*\n```');
  });

  it('documents placeholders and their shorthands', () => {
    expect(hoverText('example.com {\n\trespond "{http.request.ho|st}"\n}')).toContain("The host part of the request's Host header");
    const shorthand = hoverText('example.com {\n\trespond "{ho|st}"\n}')!;
    expect(shorthand).toContain('Shorthand for `{http.request.host}`.');
    expect(hoverText('example.com {\n\trespond "{http.request.header.X-I|d}"\n}')).toContain('Specific request header field');
  });

  it('returns null for addresses, unknown names and blank space', () => {
    expect(hoverText('exam|ple.com {\n}')).toBeUndefined();
    expect(hoverText('example.com {\n\tplug|in\n}')).toBeUndefined();
    expect(hoverText('example.com {\n|\n}')).toBeUndefined();
  });
});
