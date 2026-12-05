# Other Caddyfile extensions

Checked on 2026-12-05 from the VS Code Marketplace and Open VSX APIs (manifests and READMEs of the published packages) and the JetBrains Marketplace.

## VS Code and Open VSX

| Extension | Installs | Last release | What it does |
| --- | --- | --- | --- |
| [matthewpi.caddyfile-support](https://marketplace.visualstudio.com/items?itemName=matthewpi.caddyfile-support) (Marketplace and Open VSX) | ~128k + 38k | 0.4.0, 2024-02 | The de facto standard. TextMate highlighting, formatting by running `caddy fmt` (needs the binary, `caddyfile.executable`), and a basic language server with directive suggestions and descriptions. `caddyfile-test` language for `*.caddyfiletest`. No validation. |
| [zamerick.vscode-caddyfile-syntax](https://marketplace.visualstudio.com/items?itemName=zamerick.vscode-caddyfile-syntax) | ~83k | 1.0.4, 2019-08 | Syntax highlighting only (the grammar matthewpi's started from). |
| [secunit.caddyfile-syntax](https://open-vsx.org/extension/secunit/caddyfile-syntax) (Open VSX) | ~44k | 0.4.128, 2026-10 | A fork of matthewpi's extension: same features, adds `*.caddy` snippet files. |
| [willibrandon.caddyfile](https://marketplace.visualstudio.com/items?itemName=willibrandon.caddyfile) (Marketplace and Open VSX) | ~2.5k | 0.2.2, 2026-09 | A full language server: highlighting and formatting, completion, hover docs, diagnostics, navigation, snippets, matchers, named routes, placeholders and imports, workspace indexing that honors `files.exclude`/`.gitignore`, optional checks with an installed Caddy (`Check with Caddy`, check on save, `Show Adapted JSON`, `Show Caddy Information`), `Open Documentation`, and web/remote extension hosts. |
| rhevorn.confetti | <1k | 2026-09 | A generic config-file highlighter and formatter that includes Caddyfiles. |

## JetBrains

| Plugin | Downloads | Last release | What it does |
| --- | --- | --- | --- |
| [Caddyfile support](https://plugins.jetbrains.com/plugin/27362) (xepozz) | ~95k | 2026.2.0, 2026-07 | Syntax highlighting; scaffolding, matcher patterns and inspections are announced as "soon". |
| [Caddyfile](https://plugins.jetbrains.com/plugin/24642) (allape) | ~16k | 0.7.0-beta.1, 2025-08 | Highlighting, reformatting, code blocks, commenter, and password hashing for `basic_auth`. |
| Caddyfile Pro, Caddyfile Studio, Caddyfile Atlas | <1k each | 2026 | Newer commercial/freemium plugins with completion, docs, formatting and checks. |

The JetBrains version of this extension will reuse the language server of this repository.

## Coverage

| Feature | Competitor(s) | Here |
| --- | --- | --- |
| Syntax highlighting | all | TextMate grammar: sites, snippets, named routes, directives, `@matchers`, placeholders, `{$ENV}`, strings, backticks, heredocs, comments |
| File association | matthewpi, willibrandon, secunit (`*.caddy`) | `Caddyfile`, `Caddyfile.*`, `Caddyfile-*`, `*.caddyfile`, `*.Caddyfile`, `*.caddy`, plus any file a workspace Caddyfile imports |
| Formatting | matthewpi, secunit (`caddy fmt` binary), willibrandon, allape | Built in, no binary: the result of `caddy fmt`, checked against it on 400+ files, without ever removing lines |
| Completion and hover docs | matthewpi (basic), willibrandon | Every directive, global option, subdirective (nested and inherited) and matcher of Caddy v2.11.9, all placeholders and shorthands, your `@matchers` and snippets; docs with syntax and caddyserver.com links |
| Diagnostics | willibrandon | Structure, placement (global vs site vs route), unknown names as plugin warnings, matchers, snippets, named routes, imports, placeholders — zero false positives on the corpus of Caddy's adapter tests, the docs examples and real projects |
| Navigation and outline | willibrandon | Imports (also into other files), snippets, named routes, matchers, certificate files; outline and folding |
| Snippets | willibrandon | 12 snippets |
| Run Caddy (`adapt`, adapted JSON) | willibrandon | **Caddy: Check with caddy adapt**, **Caddy: Show Adapted JSON** (optional `caddy.executable`) |
| Password hashing | allape (JetBrains) | **Caddy: Hash Password for basic_auth** via `caddy hash-password`, and a lint for plaintext passwords |
| TLS lint (Mozilla profiles) | none | `tls-*` rules shared with the nginx, Apache and HAProxy extensions |
| Security lint | none | `sec-*` rules: exposed admin API, plaintext `basic_auth`, `tls internal` on public names, unrestricted on-demand TLS, upstream from the Host header |
| Certificate insights and CertView | none | Hover, expiry, key match, SAN vs site address, chain checks, **Open in CertView** |
| `*.caddyfiletest` language | matthewpi, willibrandon | Not covered: those files are only used inside the Caddy repository |
| Web extension host (vscode.dev) | willibrandon | Not covered yet: the server is a Node process |
| `Show Caddy Information`, check on save | willibrandon | Not covered: the built-in diagnostics already run while typing; `caddy adapt` runs on demand |
