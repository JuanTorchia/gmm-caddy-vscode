#!/usr/bin/env node
// Regenerates server/src/data/caddy.json from two pinned sources:
//
// - the official Caddy documentation (the Markdown sources of caddyserver.com in
//   github.com/caddyserver/website): directive pages, global options, request
//   matchers, placeholders and Caddyfile shorthands;
// - the Caddy source of the pinned release: the directives and global options
//   the Caddyfile adapter registers, the default directive order (which decides
//   what may be used inside `route`/`handle` blocks) and the HTTP placeholders.
//
// Run with `npm run catalog:generate`.
//
//   --cache <dir>   keep downloads in <dir> and reuse them on later runs
//   --check         fail if the generated catalog differs from the committed one,
//                   or if a newer Caddy release or docs commit is available

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const CADDY_TAG = 'v2.11.9';
const WEBSITE_COMMIT = 'fef9d0c271efaaac54f69be5e75a360701150ac0';
const DOCS_URL = 'https://caddyserver.com/docs/';
const WEBSITE_RAW = `https://raw.githubusercontent.com/caddyserver/website/${WEBSITE_COMMIT}/src/docs/markdown/`;
const CADDY_TARBALL = `https://codeload.github.com/caddyserver/caddy/tar.gz/refs/tags/${CADDY_TAG}`;
const OUTPUT = path.resolve(__dirname, '..', 'server', 'src', 'data', 'caddy.json');
const MAX_DESCRIPTION_CHARS = 1400;

/** Renamed directives: still registered by Caddy, not documented any more. */
const DEPRECATED_DIRECTIVES = { basicauth: 'basic_auth', skip_log: 'log_skip' };
/** Registered handler directives documented on another directive's page. */
const NESTED_DIRECTIVES = { copy_response: 'reverse_proxy', copy_response_headers: 'reverse_proxy' };

function parseArgs(argv) {
  const args = { cache: undefined, check: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--cache') args.cache = argv[++i];
    else if (argv[i] === '--check') args.check = true;
    else throw new Error(`Unknown argument: ${argv[i]}`);
  }
  return args;
}

async function fetchBuffer(url, cacheDir) {
  const cacheFile = cacheDir ? path.join(cacheDir, url.replace(/^https:\/\//, '').replace(/[\\/?=&]/g, '__')) : undefined;
  if (cacheFile && fs.existsSync(cacheFile)) return fs.readFileSync(cacheFile);
  const response = await fetch(url, { headers: { 'User-Agent': 'gmm-caddy-vscode catalog generator' } });
  if (!response.ok) throw new Error(`GET ${url} -> ${response.status}`);
  const body = Buffer.from(await response.arrayBuffer());
  if (cacheFile) {
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(cacheFile, body);
  }
  return body;
}

async function fetchText(url, cacheDir) {
  return (await fetchBuffer(url, cacheDir)).toString('utf8');
}

/** The non-test Go files of a gzipped tarball, by path inside the repository. */
function goSources(tarball) {
  const tar = zlib.gunzipSync(tarball);
  const files = new Map();
  let longName;
  for (let offset = 0; offset + 512 <= tar.length; ) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;
    const field = (start, length) => header.subarray(start, start + length).toString('utf8').replace(/\0[\s\S]*$/, '');
    const size = parseInt(field(124, 12).trim() || '0', 8);
    const type = field(156, 1);
    const prefix = field(345, 155);
    let name = longName ?? (prefix ? `${prefix}/${field(0, 100)}` : field(0, 100));
    longName = undefined;
    const body = tar.subarray(offset + 512, offset + 512 + size);
    if (type === 'L') longName = body.toString('utf8').replace(/\0[\s\S]*$/, '');
    else if (type === '0' || type === '') {
      name = name.split('/').slice(1).join('/');
      if (name.endsWith('.go') && !name.endsWith('_test.go')) files.set(name, body.toString('utf8'));
    }
    offset += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}

/** Facts the Caddyfile adapter of the pinned release hard-codes. */
function parseSource(files) {
  const all = [...files.values()].join('\n');
  const directives = new Map();
  const globalOptions = new Map();
  for (const [file, text] of files) {
    for (const [, kind, name, fn] of text.matchAll(/Register(Handler)?Directive\("([a-z_]+)",\s*([A-Za-z0-9_.]+)/g)) {
      directives.set(name, { handler: kind === 'Handler', accepts: caseLabels(files, file, fn) });
    }
    for (const [, name] of text.matchAll(/RegisterGlobalOption\("([a-z_0-9]+)"/g)) globalOptions.set(name, { accepts: directoryLabels(files, file) });
  }
  const directivesGo = files.get('caddyconfig/httpcaddyfile/directives.go');
  const orderBody = /var defaultDirectiveOrder = \[\]string\{([\s\S]*?)\n\}/.exec(directivesGo)[1];
  const order = [...orderBody.replace(/\/\/.*$/gm, '').matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
  const matchers = [...new Set([...all.matchAll(/ID:\s+"http\.matchers\.([a-z_]+)"/g)].map((m) => m[1]))].sort();
  const placeholders = [
    ...placeholderTable(files.get('modules/caddyhttp/app.go')),
    ...placeholderTable(files.get('modules/caddyhttp/reverseproxy/reverseproxy.go')),
  ];
  const allLabels = new Set();
  for (const text of files.values()) for (const [, list] of text.matchAll(/case ((?:"[a-z0-9_]+"(?:,\s*)?)+):/g)) for (const [, label] of list.matchAll(/"([a-z0-9_]+)"/g)) allLabels.add(label);
  return { directives, globalOptions, order, matchers, placeholders, allLabels: [...allLabels].sort() };
}

/**
 * Every `case "name":` label in the file that defines a Caddyfile parser function:
 * the subdirectives the pinned release accepts, documented or not.
 */
function caseLabels(files, registeringFile, fn) {
  const name = fn.split('.').pop();
  const definition = new RegExp(`^func (?:\\([^)]*\\) )?${name}\\(`, 'm');
  const directory = path.posix.dirname(registeringFile);
  const sources = [...files.entries()]
    .filter(([file, text]) => (fn.includes('.') || path.posix.dirname(file) === directory) && definition.test(text))
    .map(([, text]) => text);
  const labels = new Set();
  for (const text of sources) {
    for (const [, list] of text.matchAll(/case ((?:"[a-z0-9_]+"(?:,\s*)?)+):/g)) for (const [, label] of list.matchAll(/"([a-z0-9_]+)"/g)) labels.add(label);
  }
  return [...labels].sort();
}

/** Every `case "name":` label of a package: global options share helpers across its files. */
function directoryLabels(files, registeringFile) {
  const directory = path.posix.dirname(registeringFile);
  const labels = new Set();
  for (const [file, text] of files) {
    if (path.posix.dirname(file) !== directory) continue;
    for (const [, list] of text.matchAll(/case ((?:"[a-z0-9_]+"(?:,\s*)?)+):/g)) for (const [, label] of list.matchAll(/"([a-z0-9_]+)"/g)) labels.add(label);
  }
  return [...labels].sort();
}

/** Rows of a "Placeholder | Description" table in a Go doc comment. */
function placeholderTable(source) {
  const rows = [];
  for (const [, name, description] of source.matchAll(/^\/\/ `\{([a-z0-9_.*]+)\}` \| (.*)$/gm)) rows.push({ name, description: description.trim() });
  return rows;
}

// ---------------------------------------------------------------- Markdown

function absoluteLink(href, pageUrl) {
  return new URL(href, pageUrl).toString();
}

/** Cleans the site's Markdown (HTML asides, anchors, icons) into plain Markdown for hovers. */
function cleanMarkdown(markdown, pageUrl) {
  return markdown
    .replace(/<span id="[^"]*"\s*\/>\s*/g, '')
    .replace(/<img [^>]*>/g, '')
    .replace(/<\/?aside[^>]*>/g, '')
    .replace(/<\/?(?:i|b|span|div|small)[^>]*>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\]\(([^)\s]+)\)/g, (_, href) => `](${href.startsWith('#') ? pageUrl + href : absoluteLink(href, pageUrl)})`)
    .replace(/```caddy-d\b/g, '```caddyfile')
    .replace(/```caddy\b/g, '```caddyfile')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Leading paragraphs of a Markdown section, cut at a paragraph boundary. */
function truncate(markdown) {
  let result = '';
  for (const block of markdown.split(/\n{2,}/)) {
    if (result.length + block.length > MAX_DESCRIPTION_CHARS && result.length > 0) break;
    result += (result ? '\n\n' : '') + block;
  }
  return result;
}

function firstCodeBlock(markdown) {
  return /```caddy-d?\n([\s\S]*?)\n```/.exec(markdown)?.[1];
}

/** The first sentence of the first paragraph, for completion details. */
function summaryOf(markdown) {
  const paragraph = markdown.split(/\n{2,}/).find((block) => block.trim() && !/^[#<`|-]/.test(block.trim())) ?? '';
  const text = paragraph.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim();
  const sentence = /^(.*?[.!?])(?:\s|$)/.exec(text)?.[1] ?? text;
  return sentence.length > 160 ? `${sentence.slice(0, 157)}...` : sentence;
}

// ------------------------------------------------------------ syntax blocks

/**
 * Turns a documented syntax block into a tree. Each node's `block` tells what its
 * braces may hold:
 *   - `keys`: the listed names only (unknown names are reported),
 *   - `directives`: HTTP handler directives (`<directives...>`),
 *   - `open`: anything (`...`, `<username> <hash>`, module options).
 */
function parseSyntaxTree(code) {
  const lines = code.split('\n');
  const root = { children: [] };
  const stack = [{ node: root, depth: -1 }];
  for (const raw of lines) {
    const line = raw.replace(/\s+#.*$/, '').trimEnd();
    const text = line.trim();
    if (!text || text.startsWith('#')) continue;
    if (text === '}') {
      stack.pop();
      continue;
    }
    const parent = stack[stack.length - 1].node;
    const opens = /\{\s*$/.test(text) && !/\{block\}\s*$/.test(text);
    const body = opens ? text.replace(/\s*\{\s*$/, '') : text;
    parent.children.push({ text: body.replace(/\s+/g, ' '), opens, node: undefined });
    if (opens) {
      const node = { children: [] };
      parent.children[parent.children.length - 1].node = node;
      stack.push({ node, depth: stack.length });
    }
  }
  return root;
}

/** Name of a syntax line, or undefined when the line is a placeholder (`<field> <value>`, `...`). */
function lineName(text) {
  const word = text.split(' ')[0];
  if (/^[a-z0-9][a-z0-9_]*$/.test(word)) return word;
  if (/^@name$/.test(word)) return '@';
  return undefined;
}

function blockOf(node, inherited) {
  if (!node) return undefined;
  const subdirectives = [];
  let kind = 'keys';
  let inherits;
  for (const child of node.children) {
    const name = lineName(child.text);
    if (child.text === '<directives...>') {
      kind = 'directives';
      continue;
    }
    const inherit = /^<any other ([a-z_]+) subdirectives\.\.\.>$/.exec(child.text);
    if (inherit) {
      inherits = inherit[1];
      continue;
    }
    if (!name) {
      kind = kind === 'directives' ? kind : 'open';
      continue;
    }
    const existing = subdirectives.find((s) => s.name === name);
    const entry = { name, syntax: child.text };
    const block = blockOf(child.node, inherited);
    if (block) entry.block = block;
    if (existing) {
      existing.syntax += `\n${child.text}`;
      if (block && !existing.block) existing.block = block;
    } else subdirectives.push(entry);
  }
  const result = { kind };
  if (subdirectives.length > 0) result.subdirectives = subdirectives;
  if (inherits) result.inherits = inherits;
  if (kind === 'keys' && subdirectives.length === 0 && !inherits) result.kind = 'open';
  return result;
}

/** Descriptions of `- **name** …` bullet items, keyed by name. */
function bulletDescriptions(markdown, pageUrl) {
  const descriptions = new Map();
  const items = markdown.split(/\n(?=- \*\*|\S)/);
  for (const item of items) {
    const match = /^- \*\*([a-z0-9_]+)\*\*\s*([\s\S]*)$/.exec(item.trim());
    if (match && !descriptions.has(match[1])) descriptions.set(match[1], truncate(cleanMarkdown(match[2].replace(/^\n?\s*/gm, (s) => s), pageUrl)));
  }
  return descriptions;
}

function describeTree(block, descriptions) {
  for (const sub of block?.subdirectives ?? []) {
    const description = descriptions.get(sub.name);
    if (description) sub.description = description;
    describeTree(sub.block, descriptions);
  }
}

// ----------------------------------------------------------------- pages

/** Directive table of directives.md: name → summary. */
function parseDirectiveTable(markdown) {
  const rows = new Map();
  for (const [, name, summary] of markdown.matchAll(/^\*\*\[([a-z_]+)\]\([^)]*\)\*\* \| (.*)$/gm)) rows.set(name, summary.trim());
  return rows;
}

function parseDirectivePage(name, markdown, summary, source) {
  const url = `${DOCS_URL}caddyfile/directives/${name}`;
  const body = markdown.replace(/^---[\s\S]*?---\n/, '').replace(/<script>[\s\S]*?<\/script>/g, '');
  const intro = body.split(/\n## /)[0].replace(/^[\s\S]*?\n# [^\n]*\n/, '');
  const syntaxSection = body.split(/\n## Syntax\n/)[1]?.split(/\n## /)[0] ?? '';
  const code = firstCodeBlock(syntaxSection) ?? '';
  const tree = parseSyntaxTree(code);
  const top = tree.children.filter((line) => lineName(line.text) === name);
  const syntax = top.map((line) => line.text + (line.opens ? ' {…}' : '')).join('\n');
  const opener = top.find((line) => line.opens);
  const block = opener ? blockOf(opener.node) : undefined;
  if (block) describeTree(block, bulletDescriptions(syntaxSection, url));
  // "All the subdirectives of reverse_proxy are supported" (forward_auth).
  const inherits = /All the subdirectives of \[`([a-z_]+)`\]/.exec(body)?.[1];
  if (block && inherits && !block.inherits) block.inherits = inherits;
  const registered = source.directives.get(name);
  return {
    name,
    summary,
    syntax,
    url,
    description: truncate(cleanMarkdown(intro, url)),
    matcher: /\[<matcher>\]|<path_matcher>/.test(syntax),
    handler: registered?.handler ?? false,
    ordered: source.order.includes(name),
    accepts: registered?.accepts ?? [],
    ...(block ? { block } : {}),
  };
}

function parseGlobalOptions(markdown, source) {
  const url = `${DOCS_URL}caddyfile/options`;
  const body = markdown.replace(/^---[\s\S]*?---\n/, '');
  const code = [...body.matchAll(/```caddy\n(\{\n[\s\S]*?\n\})\n```/g)].map((m) => m[1]).sort((a, b) => b.length - a.length)[0];
  const tree = parseSyntaxTree(code).children[0].node;
  const sections = new Map();
  for (const [, name, text] of body.matchAll(/^#{5} `([a-z0-9_]+)`\n([\s\S]*?)(?=^#{2,5} |(?![\s\S]))/gm)) {
    if (!sections.has(name)) sections.set(name, text);
  }
  const options = new Map();
  for (const line of tree.children) {
    const name = lineName(line.text);
    if (!name) continue;
    const existing = options.get(name);
    const block = blockOf(line.node);
    if (existing) {
      existing.syntax += `\n${line.text}`;
      continue;
    }
    const section = sections.get(name) ?? '';
    if (block) describeTree(block, bulletDescriptions(body, url));
    options.set(name, {
      name,
      summary: summaryOf(section),
      syntax: line.text + (line.opens ? ' {…}' : ''),
      url: `${url}#${name.replace(/_/g, '-')}`,
      description: truncate(cleanMarkdown(section, url)),
      ...(block ? { block } : {}),
    });
  }
  // Registered by the adapter but missing from the summary block.
  for (const name of source.globalOptions.keys()) {
    if (options.has(name)) continue;
    const section = sections.get(name) ?? '';
    options.set(name, {
      name,
      summary: summaryOf(section) || 'Global option.',
      syntax: name,
      url: `${url}#${name.replace(/_/g, '-')}`,
      description: truncate(cleanMarkdown(section, url)),
      block: { kind: 'open' },
    });
  }
  return [...options.values()].filter((option) => source.globalOptions.has(option.name)).sort((a, b) => a.name.localeCompare(b.name));
}

function parseMatchers(markdown, source) {
  const url = `${DOCS_URL}caddyfile/matchers`;
  const standard = markdown.split(/\n## Standard matchers\n/)[1];
  const matchers = [];
  for (const [, name, text] of standard.matchAll(/^### ([a-z_]+)\n([\s\S]*?)(?=^### |(?![\s\S]))/gm)) {
    const code = [...text.matchAll(/```caddy-d\n([\s\S]*?)\n```/g)].map((m) => m[1]);
    const syntax = code.flatMap((block) => block.split('\n')).filter((line) => line.trim().startsWith(name)).join('\n');
    const prose = text.replace(/```caddy-d\n[\s\S]*?\n```/g, '').split(/\n#### /)[0];
    matchers.push({
      name,
      summary: summaryOf(prose),
      syntax: syntax || name,
      url: `${url}#${name.replace(/_/g, '-')}`,
      description: truncate(cleanMarkdown(prose, url)),
    });
  }
  const documented = new Set(matchers.map((m) => m.name));
  const missing = source.matchers.filter((name) => !documented.has(name));
  if (missing.length > 0) throw new Error(`Matchers registered but not documented: ${missing.join(', ')}`);
  return matchers;
}

/** `{name}` | description rows of a Markdown table. */
function markdownPlaceholders(markdown) {
  const rows = [];
  for (const [, name, description] of markdown.matchAll(/^`\{([^`]+)\}`\s*\|\s*(.*)$/gm)) rows.push({ name, description: description.trim() });
  return rows;
}

function parsePlaceholders(conventions, concepts, source) {
  const result = new Map();
  const add = (entry) => {
    if (!result.has(entry.name)) result.set(entry.name, entry);
  };
  for (const row of markdownPlaceholders(conventions)) add({ name: row.name, description: cleanMarkdown(row.description, DOCS_URL), scope: 'global' });
  for (const row of source.placeholders) add({ name: row.name, description: cleanMarkdown(row.description, DOCS_URL), scope: 'http' });
  for (const [, short, long] of concepts.matchAll(/^\|\s*`\{([^`]+)\}`\s*\|\s*`\{([^`]+)\}`\s*\|$/gm)) {
    const target = result.get(long);
    add({ name: short, description: target ? target.description : `Shorthand for \`{${long}}\`.`, scope: 'shorthand', expands: long });
  }
  return [...result.values()];
}

async function buildCatalog(cacheDir) {
  const source = parseSource(goSources(await fetchBuffer(CADDY_TARBALL, cacheDir)));
  const page = (name) => fetchText(`${WEBSITE_RAW}${name}.md`, cacheDir);
  const table = parseDirectiveTable(await page('caddyfile/directives'));
  const directives = [];
  for (const [name, summary] of table) directives.push(parseDirectivePage(name, await page(`caddyfile/directives/${name}`), summary, source));
  const documented = new Set(directives.map((d) => d.name));
  for (const [name, target] of Object.entries(DEPRECATED_DIRECTIVES)) {
    const current = directives.find((d) => d.name === target);
    directives.push({ ...current, name, deprecated: target, ordered: source.order.includes(name), syntax: current.syntax.replace(new RegExp(`^${target}`, 'gm'), name) });
  }
  for (const [name, parent] of Object.entries(NESTED_DIRECTIVES)) {
    const host = directives.find((d) => d.name === parent);
    const nested = host.block.subdirectives.find((s) => s.name === 'handle_response')?.block?.subdirectives?.find((s) => s.name === name);
    directives.push({
      name,
      summary: `Only inside handle_response of ${parent}.`,
      syntax: nested?.syntax ?? name,
      url: `${host.url}#${name.replace(/_/g, '-')}`,
      description: nested?.description ?? '',
      matcher: true,
      handler: true,
      ordered: source.order.includes(name),
      only: 'handle_response',
      accepts: source.directives.get(name)?.accepts ?? [],
      ...(nested?.block ? { block: nested.block } : {}),
    });
  }
  const unknown = [...source.directives.keys()].filter((name) => !documented.has(name) && !(name in DEPRECATED_DIRECTIVES) && !(name in NESTED_DIRECTIVES));
  if (unknown.length > 0) throw new Error(`Directives registered but not documented: ${unknown.join(', ')}`);
  directives.sort((a, b) => a.name.localeCompare(b.name));
  return {
    source: { caddy: CADDY_TAG, website: WEBSITE_COMMIT },
    order: source.order,
    directives,
    globalOptions: parseGlobalOptions(await page('caddyfile/options'), source),
    nestedAccepts: source.allLabels,
    globalOptionAccepts: [...new Set([...source.globalOptions.values()].flatMap((option) => option.accepts))].sort(),
    matchers: parseMatchers(await page('caddyfile/matchers'), source),
    placeholders: parsePlaceholders(await page('conventions'), await page('caddyfile/concepts'), source),
  };
}

function githubHeaders() {
  const headers = { 'User-Agent': 'gmm-caddy-vscode catalog generator', Accept: 'application/vnd.github+json' };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  return headers;
}

async function latestUpstream() {
  const headers = githubHeaders();
  const release = await (await fetch('https://api.github.com/repos/caddyserver/caddy/releases/latest', { headers })).json();
  const commits = await (await fetch('https://api.github.com/repos/caddyserver/website/commits?path=src/docs/markdown/caddyfile&per_page=1', { headers })).json();
  return { caddy: release.tag_name, website: commits[0]?.sha };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const catalog = await buildCatalog(args.cache);
  const output = `${JSON.stringify(catalog, null, 2)}\n`;
  if (!args.check) {
    fs.writeFileSync(OUTPUT, output);
    console.log(
      `Wrote ${path.relative(process.cwd(), OUTPUT)}: ${catalog.directives.length} directives, ${catalog.globalOptions.length} global options, ${catalog.matchers.length} matchers, ${catalog.placeholders.length} placeholders`
    );
    return;
  }
  const problems = [];
  if (fs.readFileSync(OUTPUT, 'utf8') !== output) problems.push('the committed catalog differs from the pinned sources; run npm run catalog:generate');
  const latest = await latestUpstream();
  if (latest.caddy && latest.caddy !== CADDY_TAG) problems.push(`Caddy ${latest.caddy} is out; the catalog is pinned to ${CADDY_TAG}`);
  if (latest.website && latest.website !== WEBSITE_COMMIT) {
    const pinned = await (await fetch(`https://api.github.com/repos/caddyserver/website/compare/${WEBSITE_COMMIT}...${latest.website}`, { headers: githubHeaders() })).json();
    if (pinned.status !== 'identical' && pinned.files?.some((file) => file.filename.startsWith('src/docs/markdown/caddyfile') || file.filename === 'src/docs/markdown/conventions.md')) {
      problems.push(`the Caddyfile docs changed after ${WEBSITE_COMMIT.slice(0, 7)} (now ${latest.website.slice(0, 7)}); update WEBSITE_COMMIT`);
    }
  }
  if (problems.length > 0) {
    for (const problem of problems) console.error(problem);
    process.exitCode = 1;
    return;
  }
  console.log(`Catalog matches Caddy ${CADDY_TAG} and the docs at ${WEBSITE_COMMIT.slice(0, 7)}.`);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { parseSyntaxTree, blockOf, lineName, parseDirectiveTable, placeholderTable, markdownPlaceholders, cleanMarkdown, summaryOf, goSources };
