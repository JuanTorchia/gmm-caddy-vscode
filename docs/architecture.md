# Architecture

The extension follows the same client/server split as [gmm-nginx-vscode](https://github.com/JuanTorchia/gmm-nginx-vscode), [gmm-apache-vscode](https://github.com/JuanTorchia/gmm-apache-vscode) and gmm-haproxy-vscode. The server has no VS Code dependency and is bundled into one file (`server/out/server.js`), so the JetBrains plugin can run the same bundle over stdio, as gmm-nginx-jetbrains does.

```
client/src/extension.ts          VS Code side: starts the server, CertView hand-off,
        │                        detection of files a Caddyfile imports, optional caddy commands
        │ (LSP over IPC)
server/src/server.ts             LSP wiring only
        ├─ documentPipeline.ts   parse on change, debounced validation, oversized-file gating
        ├─ parser/               tokenizer (Caddy's lexer rules) → statements and blocks
        ├─ catalog/              catalog lookups and ContextResolver (what each statement is)
        ├─ validation/           rules (one file each) composed by validator.ts
        ├─ completion/ hover/ symbols/ folding/ formatting/ codelens/ codeactions/
        └─ navigation/           path & glob resolution, import/invoke/matcher definitions, links
server/src/data/caddy.json        generated from the Caddy docs and source (scripts/generate-catalog.cjs)
server/src/data/mozilla-tls.json  generated from the Mozilla TLS guideline (scripts/generate-tls-profiles.cjs)
server/src/data/tlds.json         IANA root zone (scripts/generate-tlds.cjs), for public host names
```

## Parser

`parser/tokenizer.ts` reproduces `caddyconfig/caddyfile/lexer.go`: whitespace separates tokens, `"…"` (with `\"` escapes) and `` `…` `` quote them and may span lines, a quote only opens at the start of a token, `#` starts a comment only at the start of a token, `\` before a newline continues the logical line, and `<<MARKER` at the end of a line opens a heredoc whose closing marker's indentation is stripped from every line. Every token keeps its source range and its logical line.

`parser/parser.ts` groups the tokens of a logical line into a `Statement` and gives it the `Block` that an unquoted `{` token opens, up to the matching `}`. A `{` alone on the line after a site address opens that site's block, as Caddy allows. Placeholders such as `{host}` are part of their token and never open a block. It never throws: unclosed and stray braces, unterminated strings and broken heredocs become parse errors.

## Catalog and contexts

`scripts/generate-catalog.cjs` reads two pinned sources:

- the Markdown sources of caddyserver.com (`caddyserver/website`, pinned commit): the directive table and every directive page (summary, syntax block, subdirective descriptions), the global options page, the request matchers page, and the placeholder tables of the conventions and concepts pages;
- the source tarball of the pinned Caddy release: the directives and global options the Caddyfile adapter registers, `defaultDirectiveOrder` (only ordered handler directives may go inside `route`, `handle`, `handle_path`, `handle_errors` and named routes), every `case "name":` label of the Caddyfile parsers (subdirectives the code accepts even when the docs do not list them), and the HTTP placeholder tables of `modules/caddyhttp`.

Each documented syntax block becomes a tree: a block lists its subdirectives (`keys`), holds handler directives (`<directives...>`), or is free-form (`open`: user names in `basic_auth`, header fields, module options). `php_fastcgi` and `forward_auth` inherit the subdirectives of `reverse_proxy`. The generator fails when Caddy registers a directive or matcher the docs do not document.

`ContextResolver` classifies every statement the way the Caddyfile adapter reads it. At the top level a file is a config (global options block, snippets `(name)`, named routes `&(name)`, sites), a single site without braces, or a fragment meant to be imported (it starts with a directive, matcher, option or subdirective). Then each block gets a context: `global`, `site`, `route` (only ordered handlers), `handle_response` (plus `copy_response*`), `subdirectives` of a directive or option, a matcher set, or `opaque`. Snippets and fragments are `site` when their names are directives (unknown names count as plugin directives), `global` when they are all global options, and `opaque` otherwise — for example a snippet of `reverse_proxy` subdirectives. Nothing in an opaque block is reported as unknown.

## Validation rules

| Rule | File |
| --- | --- |
| Parse errors, global options position, site addresses, duplicate sites, snippets and named routes | `validation/rules/structureRule.ts` |
| Blocks on one line | `validation/rules/blockRule.ts` |
| Missing or invalid arguments, unknown encoders, load balancing policies and log modules | `validation/rules/argumentRule.ts` |
| Upstreams of `reverse_proxy`, `php_fastcgi` and `forward_auth` | `validation/rules/upstreamRule.ts` |
| Unknown or misplaced directives, options and subdirectives; renamed directives | `validation/rules/directiveRule.ts` |
| Matcher definitions, names, duplicates and undefined references | `validation/rules/matcherRule.ts` |
| Snippets and named routes (also in imported files), missing imported files | `validation/rules/importRule.ts` |
| Local snippet arguments and deprecated dot syntax | `validation/rules/snippetArgumentRule.ts` |
| `client_auth` conflicts and wildcard inheritance | `validation/rules/clientAuthRule.ts` |
| Unknown `{http.request.*}` placeholders | `validation/rules/placeholderRule.ts` |
| Missing certificate files (information) | `validation/rules/missingCertificateRule.ts` |
| Mozilla TLS lint (`tls-*`, see [tls-lint.md](tls-lint.md)) | `validation/rules/tlsRule.ts` |
| Security lint (`sec-*`, see [security-lint.md](security-lint.md)) | `validation/rules/securityRule.ts` |
| Certificate contents (`cert-*`, see [certificates.md](certificates.md)) | `validation/rules/certificateRule.ts`, `certificates/` |

`validation/suppression.ts` drops diagnostics silenced by `# gmm-lint-disable-next-line` and `# gmm-lint-disable-line` comments. Rules that have a safe fix put it in `Diagnostic.data`; `codeactions/quickFixProvider.ts` turns it into a quick fix.

`check.ts` runs the same `validate()` over files named on the command line, for `caddyfile-language-server check`. It is a second bundle (`server/out/check.js`) that only the npm package ships. `action.yml` installs that package and runs the command; `.github/caddyfile-check-matcher.json` turns its output into annotations.

## Formatter

`formatting/formatter.ts` re-tokenizes the file, gives each line the brace depth before its first token (one less when it starts with `}`) and rebuilds it as tabs, the line's tokens joined by one space, and its trailing comment. Lines inside heredocs and multi-line strings, and lines joined with `\`, are kept as written. The output always has the same lines, tokens and comments as the input, and matches `caddy fmt` on every corpus file whose `caddy fmt` output keeps the line count (`test/formatter/formatter.test.ts`).

## Client

`caddyDetectionController.ts` indexes the `import` lines of the workspace Caddyfiles (refreshed when one changes) and switches a plain-text document to `caddyfile` when one of them imports it. `caddyCommands.ts` runs the optional `caddy` binary with `execFile` (no shell): `adapt --validate`, `adapt --pretty` and `hash-password` (the password goes through stdin).

## CertView

The server offers a `caddy.openInCertView` CodeLens for `tls <cert> <key>` and `ca_root` files that exist, with the expiry of the served certificate, and a command link in the certificate hover (the client trusts only that command in server markdown). `certificates/` reads files through `navigation/workspaceFiles.ts`, which refuses paths outside the workspace unless `caddy.certificates.allowOutsideWorkspace` is on. The client removes those lenses when the `gmm.certview` extension is not installed, and the command calls `certview.openCertificate` with the file URI.
