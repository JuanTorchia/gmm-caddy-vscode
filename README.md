# Caddyfile Language Support & Linter (Caddy)

[![CI](https://github.com/JuanTorchia/gmm-caddy-vscode/actions/workflows/ci.yml/badge.svg)](https://github.com/JuanTorchia/gmm-caddy-vscode/actions/workflows/ci.yml)
[![Version](https://img.shields.io/visual-studio-marketplace/v/gmm.gmm-caddy-vscode?label=VS%20Code%20Marketplace)](https://marketplace.visualstudio.com/items?itemName=gmm.gmm-caddy-vscode)
[![Installs](https://img.shields.io/visual-studio-marketplace/i/gmm.gmm-caddy-vscode?label=Installs)](https://marketplace.visualstudio.com/items?itemName=gmm.gmm-caddy-vscode)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Star on GitHub](https://img.shields.io/github/stars/JuanTorchia/gmm-caddy-vscode?style=social&label=Star%20on%20GitHub)](https://github.com/JuanTorchia/gmm-caddy-vscode)

**Caddyfile support with a real language server.** Catch what `caddy adapt` would tell you — a global option inside a site, `tls` inside a `handle` block, a matcher you never defined, an unknown subdirective, an unclosed brace — while you type, with the caddyserver.com documentation one hover away. No Caddy binary needed.

Works in VS Code and every Open VSX editor (VSCodium, Cursor, Windsurf, Gitpod, Eclipse Theia).

Built and maintained by [Juan Torchia](https://github.com/JuanTorchia) as part of [GMM Software Solutions](https://gmmhub.net/?utm_source=extension-readme&utm_medium=listing&utm_campaign=listing-links-202612&utm_content=caddy-vscode-product).

![Tour: diagnostics, hover docs, completion, formatting, import navigation and certificates](docs/images/demo.gif)

---

## Install

- [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=gmm.gmm-caddy-vscode) — select **Install**, or run `code --install-extension gmm.gmm-caddy-vscode`.
- [Open VSX Registry](https://open-vsx.org/extension/gmm/gmm-caddy-vscode) — for VSCodium, Cursor, Windsurf, Gitpod and Eclipse Theia.
- [JetBrains Marketplace](https://plugins.jetbrains.com/plugin/37054-caddyfile-gmm-) — the sibling plugin for IntelliJ IDEA, WebStorm, GoLand, PyCharm and other supported JetBrains IDEs.
- [GMM product page](https://gmmhub.net/products/caddyfile-vscode) — overview, support and all editor links.

Open source on [GitHub](https://github.com/JuanTorchia/gmm-caddy-vscode). If it helps you, [a star](https://github.com/JuanTorchia/gmm-caddy-vscode) helps others find it. Bugs and ideas go to [issues](https://github.com/JuanTorchia/gmm-caddy-vscode/issues); the command **Caddyfile (GMM): Star on GitHub / Report an Issue** gets you there from the editor.

Requires VS Code **1.110.0 or newer** (or a compatible Open VSX editor). For JetBrains IDEs, use the sibling plugin and its compatibility table.

## Quality evidence and release cadence

Changes accumulate on [`main`](https://github.com/JuanTorchia/gmm-caddy-vscode/commits/main) and in the [Unreleased changelog](CHANGELOG.md#unreleased) without publishing a version for every merge. Stable releases are limited to at most one per week, on Mondays. Before a stable tag is created, the candidate commit must have successful [CI](https://github.com/JuanTorchia/gmm-caddy-vscode/actions/workflows/ci.yml) and [CodeQL](https://github.com/JuanTorchia/gmm-caddy-vscode/actions/workflows/codeql.yml) results, a passing [real-world Caddyfile corpus](docs/development.md#test-corpus), and a successful manual [Catalog drift](https://github.com/JuanTorchia/gmm-caddy-vscode/actions/workflows/catalog-drift.yml) run.

Only a fix for a disclosed CVE or a critical crash that prevents normal use may bypass that cadence, and the exception must be recorded in the changelog and release notes. A pre-release channel is not configured. See the [release policy](docs/release.md), [test commands](docs/development.md#checks), [releases](https://github.com/JuanTorchia/gmm-caddy-vscode/releases), [contribution guide](CONTRIBUTING.md), and [security policy](SECURITY.md) for the records and procedures.

## Why another Caddyfile extension

Most Caddyfile extensions highlight syntax and, at best, shell out to `caddy fmt`. This one ships a language server with a catalog generated from two pinned sources: the official docs (every directive page, the global options, the request matchers and placeholders of caddyserver.com) and the Caddy source of the release it targets (which directives are HTTP handlers that may go inside `route`/`handle`, every subdirective the Caddyfile parsers accept, the HTTP placeholders). It uses that catalog to validate, complete and document your Caddyfile, and it formats like `caddy fmt` without the binary.

It was checked against **400+ Caddyfiles that `caddy adapt` accepts** — Caddy's own adapter tests, every complete example in the Caddy docs, and the Caddyfiles of Hoppscotch, Authelia, authentik, caddyserver.com and Pi-hole — so that **valid Caddyfiles produce zero diagnostics**.

### How it compares

As of December 2026, from each project's repository and its VS Code Marketplace and Open VSX pages. A longer survey, including JetBrains plugins and other forks, is in [docs/competitive.md](docs/competitive.md).

| | This extension | [Caddyfile Support](https://marketplace.visualstudio.com/items?itemName=matthewpi.caddyfile-support) ([caddyserver/vscode-caddyfile](https://github.com/caddyserver/vscode-caddyfile)) | [Caddyfile Syntax](https://marketplace.visualstudio.com/items?itemName=zamerick.vscode-caddyfile-syntax) ([Zamerick/vscode-caddyfile-syntax](https://github.com/Zamerick/vscode-caddyfile-syntax)) |
| --- | --- | --- | --- |
| Project | Independent, MIT | The Caddy project's official extension, MIT | Independent; the grammar Caddyfile Support started from |
| Latest release | 0.2.0, December 2026 | 0.4.0, February 2024 (latest commit September 2025) | 1.0.4, August 2019 (repository archived) |
| Available on | VS Code Marketplace, Open VSX | VS Code Marketplace, Open VSX | VS Code Marketplace |
| Syntax highlighting | Yes | Yes, plus `*.caddyfiletest` files and Caddyfile blocks in Markdown | Yes |
| Formatting | Built in, matches `caddy fmt`, no binary needed | Runs `caddy fmt` (needs the `caddy` binary) | — |
| Completion and hover docs | Directives, global options, subdirectives, matchers, placeholders, your snippets and `@matchers` | Completion of global options; hover for global options and directives | — |
| Diagnostics | Structure, placement, unknown names, matchers, snippets, imports, placeholders | A second global options block | — |
| TLS and security lint | Yes | — | — |
| Import and snippet navigation | Yes | — | — |

## Features

Every feature has a small project you can open locally in [`examples/`](examples/README.md):

| Feature | Try it in |
| --- | --- |
| Structural validation, TLS/security lint and quick fixes | [`diagnostics/Caddyfile`](examples/diagnostics/Caddyfile) |
| Completion, hover docs, navigation, outline and formatting | [`secure-reverse-proxy/Caddyfile`](examples/secure-reverse-proxy/Caddyfile) |
| Imports, snippets and named matchers | [`imports/Caddyfile`](examples/imports/Caddyfile) |
| Certificate paths and certificate diagnostics | [`certificates/Caddyfile`](examples/certificates/Caddyfile) |

### Validation that mirrors `caddy adapt`

![Diagnostics](docs/images/diagnostics.png)

| Check | Severity | Example |
| --- | --- | --- |
| Unbalanced braces, unterminated strings, broken heredocs | Error | `example.com {` never closed, `<<END!` |
| Global options block not first | Error | A `{ … }` block after a site |
| Site addresses Caddy cannot parse | Error | `example.com{`, `a.com,b.com`, a directive used as an address, a second site without braces, `http://example.com:443` |
| Blocks on one line | Error | `handle /x { respond ok }`, `handle /x {}`, a `}` on the line of a site's last directive |
| Upstream addresses | Error | `https://api.example.com/v1`, `http://a https://b`, `ws://app`, `app:80;`, and `localhost:8080/api`, which Caddy accepts and then answers with 502 |
| Missing or invalid arguments | Error | `handle /a/* /b/*`, `health_interval 10`, `redir /new`, `redir https://example.com 200ok`, `email` with no address |
| Duplicate site addresses | Error | `example.com` in two site blocks (unless `bind` separates them) |
| Conflicting `client_auth` | Error | `example.com` and `example.com:443`, or `example.com/admin*` and `example.com/public/*`, with different `client_auth` (Caddy 2.11.9 rejects it) |
| Option or directive in the wrong place | Error | `email` inside a site, `reverse_proxy` in the global options, `tls`/`log`/`bind`/`handle_errors` inside `handle` or `route`, `copy_response` outside `handle_response` |
| Named matchers | Error | `respond @missing 404` with no `@missing` in scope, `@api` defined twice in one block, `@api /path` (a path, not a matcher name), `@api` with no condition |
| Snippets and named routes | Error / Warning | `invoke api` with no `&(api)`, a snippet or named route defined twice, `import securty` with no such snippet or file |
| Unknown directive, global option, subdirective or matcher | Warning | `reverse_proxi` → suggests and can replace it with `reverse_proxy`; plugin names such as `wp_cache` may be listed in `caddy.validate.ignoredDirectives`. The directives and options of common plugins (FrankenPHP, Mercure, crowdsec, `rate_limit`, caddy-security, …) are known |
| Unknown encoding, load balancing policy, log output or log format | Warning | `lb_policy roundrobin`, `encode brotli`; names from plugins may be listed in `caddy.validate.ignoredDirectives` |
| Local snippet arguments | Warning | `import greet hello` when `(greet)` uses `{args[1]}`, or `{args.0}` instead of `{args[0]}` |
| Unknown `{http.request.*}` placeholder | Warning | `{http.request.hots}` (Caddy silently replaces it with nothing) |
| Renamed directive | Information | `basicauth` → quick fix to `basic_auth` |
| Imported file or certificate not found | Information | `import sites/*.caddy` is fine when empty; `import common.caddy` is not |

Snippets and imported files are read the way Caddy reads them: a file that starts with directives is a fragment checked as the body of a site, a block of subdirectives (`header_up`, `lb_policy`, …) is left alone, and `{args[0]}`, `{block}` and `{$ENV}` lines are skipped during directive validation. Snippets and named routes defined in the files you import are found too.

Each static `import` of a snippet defined earlier in the same file is checked separately. Indexes start at zero. Only the import with too few arguments gets a warning. Use the quick fix on `{args.0}` to replace that occurrence with `{args[0]}` in the snippet. The check skips variadic slices such as `{args[1:]}`, dynamic targets or arguments, and ambiguous definitions.

### TLS lint against the Mozilla guidelines

Caddy's TLS defaults already follow the Mozilla *intermediate* profile, so a Caddyfile that does not touch them is silent. When you do, `tls { protocols … ciphers … }` is checked against the [Mozilla Server Side TLS](https://ssl-config.mozilla.org/) profile in `caddy.tls.profile` (`intermediate` or `modern`; guideline 6.0). The rule IDs are shared with [NGINX Config](https://github.com/JuanTorchia/gmm-nginx-vscode), [Apache Config](https://github.com/JuanTorchia/gmm-apache-vscode) and HAProxy Config.

| Rule | Severity | Example |
| --- | --- | --- |
| `tls-weak-protocol` | Warning | `protocols tls1.0` — quick fix: `tls1.2` |
| `tls-protocol-not-in-profile` | Information | `protocols tls1.2` under `modern` — quick fix: `tls1.3` |
| `tls-weak-cipher` | Warning | 3DES, RC4, CBC with SHA-1, RSA key exchange |
| `tls-cipher-not-in-profile` | Information | A TLS 1.2 suite outside the profile |
| `tls-hsts-short-max-age` | Information | `header Strict-Transport-Security max-age=31536000` — quick fix: `63072000` |
| `tls-secrets-log` | Warning | `insecure_secrets_log` writes the session keys to a file |
| `tls-insecure-skip-verify` | Warning | `tls_insecure_skip_verify` in a `reverse_proxy` transport |

A missing HSTS header is never reported: that is a choice, not a misconfiguration. Silence a line with a comment:

```caddyfile
# gmm-lint-disable-next-line tls-weak-protocol
protocols tls1.1
reverse_proxy legacy:8443 # gmm-lint-disable-line
```

### Security lint

Conservative rules written for Caddy, which is secure by default: each fires only on what the file changes.

| Rule | Severity | Example |
| --- | --- | --- |
| `sec-admin-exposed` | Warning | `admin :2019` or `admin 0.0.0.0:2019` — anyone who reaches it can replace the config |
| `sec-basic-auth-plaintext` | Warning | `basic_auth { bob hunter2 }` — not a bcrypt/argon2id hash |
| `sec-client-auth-not-inherited` | Information | `public.example.com` has its own site without `client_auth`, next to a `*.example.com` that requires it |
| `sec-internal-ca-public` | Information | `tls internal` (or `local_certs`) on a public name such as `shop.example.dev` |
| `sec-on-demand-unrestricted` | Warning | `tls { on_demand }` without an `on_demand_tls { ask … }` |
| `sec-proxy-host-placeholder` | Warning | `reverse_proxy {host}:8080` — the client picks the upstream |

See [docs/security-lint.md](docs/security-lint.md) for what each rule checks and what it deliberately leaves alone.

### Certificate insights

![Certificate hover](docs/images/certificate-hover.png)

Hover the files of `tls <cert_file> <key_file>` (or `ca_root`) to see the subject, SANs, issuer, validity with the days left, key type and chain, with an **Open in CertView** link; hover the key to see its type and whether it matches the certificate — never its content.

| Check | Severity |
| --- | --- |
| `cert-expired` / `cert-expiring` — within `caddy.certificates.expiryWarningDays` (30); Caddy never renews certificates it loads from files | Warning |
| `cert-key-mismatch` — the key does not belong to the certificate | Error |
| `cert-key-unverifiable` — the key is encrypted | Information |
| `cert-name-mismatch` — a site address is not in the certificate's SANs | Warning |
| `cert-chain-order` / `cert-chain-incomplete` — the file is not leaf-first, or the intermediate is missing | Information |

Only files inside your workspace are read (production paths such as `/etc/caddy/certs/site.pem` are mapped into it). To read files elsewhere on this machine, turn on `caddy.certificates.allowOutsideWorkspace`. With the free [CertView](https://marketplace.visualstudio.com/items?itemName=gmm.certview) extension installed, an **Open in CertView** CodeLens with the days until expiry appears above the certificate.

![Open in CertView](docs/images/certview-lens.png)

![CertView](docs/images/certview.png)

### Hover docs, completion and placeholders

![Hover documentation](docs/images/hover.png)

![Placeholder hover](docs/images/placeholder.png)

![Placeholder completion](docs/images/completion.png)

- **Hover** any directive, global option, subdirective or matcher for its syntax, description and a link to caddyserver.com; hover a `{placeholder}` for what it holds (shorthands show the placeholder they stand for); hover `@name` to see the matcher's definition.
- **Completion** knows where you are: global options in the global block, directives in sites (only HTTP handlers inside `handle`/`route`, `copy_response` inside `handle_response`), subdirectives in directive blocks (including nested ones such as `tls { client_auth { … } }` and those `php_fastcgi` and `forward_auth` inherit from `reverse_proxy`), matchers in matcher sets, your `@matchers` and snippet names, and every placeholder after `{`.

### Navigation and outline

![Import navigation](docs/images/import.png)

- **Imports**: Ctrl/Cmd+click an imported file; go to definition on `import name` jumps to the snippet (in this file or an imported one), on `invoke name` to the named route, on `@name` to the matcher, on certificate paths to the file.
- **Outline** of the global options, snippets, named routes and sites with their directives and matchers, and **folding** for blocks, heredocs and comment runs.

### A formatter consistent with `caddy fmt` that never deletes lines

![Formatting](docs/images/formatting.png)

**Format Document** indents with tabs, puts one space between tokens and before trailing comments, and trims trailing whitespace — the result `caddy fmt` gives, checked against `caddy fmt` itself on the whole corpus. Unlike `caddy fmt` it never joins, splits, adds or removes lines (blank lines and a `{` on its own line stay), and never touches heredocs, quoted text or comments. Running it twice changes nothing.

### Optional: run Caddy

If `caddy` is installed (or set `caddy.executable` in your user settings), three commands use it in trusted workspaces:

- **Caddy: Check with caddy adapt** runs `caddy adapt --validate` on the saved file and shows its errors and warnings as problems.
- **Caddy: Show Adapted JSON** opens the JSON config the Caddyfile adapts to.
- **Caddy: Hash Password for basic_auth** runs `caddy hash-password` and inserts the bcrypt hash at the cursor.

### Syntax highlighting and snippets

![Syntax highlighting and outline](docs/images/highlighting.png)

TextMate grammar for sites, snippets, named routes, directives, `@matchers`, placeholders, `{$ENV}` variables, strings, backticks, heredocs, numbers and comments. Snippets: `site`, `global`, `proxy`, `files`, `spa`, `php`, `@matcher`, `snippet`, `handle_path`, `redirwww`, `basic_auth`, `headers`.

## File detection

The `caddyfile` language is used for `Caddyfile`, `Caddyfile.*`, `Caddyfile-*`, `*.caddyfile`, `*.Caddyfile` and `*.caddy`. Files that a Caddyfile in the workspace imports (`import snippets/*`, `import sites/app.conf`) switch to Caddyfile when you open them, whatever their name. For anything else, pick **Caddyfile** in the language picker or add a `files.associations` entry.

## Settings

This table mirrors the `contributes.configuration` entries in [`package.json`](package.json).

<!-- settings:start -->
| Setting | Default | Description |
| --- | --- | --- |
| `caddy.validate.enable` | `true` | Enable Caddyfile diagnostics. |
| `caddy.validate.unknownDirectives` | `true` | Warn about directives, global options, subdirectives and matchers that are not part of standard Caddy. Turn off if you build Caddy with many plugins. |
| `caddy.validate.ignoredDirectives` | `[]` | Plugin directives, global options, subdirectives and matchers that are never reported as unknown (for example `wp_cache`, `psl`). |
| `caddy.validate.missingFiles` | `true` | Report imported files and certificate files (`tls <cert> <key>`, `ca_root`) that cannot be found next to the Caddyfile or in the workspace (Information). |
| `caddy.validate.placeholders` | `true` | Warn about unknown `{http.request.*}` placeholders, missing local snippet arguments and deprecated `{args.N}` syntax. |
| `caddy.tls.lint.enable` | `true` | Check `tls { protocols … ciphers … }`, HSTS `max-age`, `insecure_secrets_log` and `tls_insecure_skip_verify` against the Mozilla profile in `caddy.tls.profile` ([rules](https://github.com/JuanTorchia/gmm-caddy-vscode/blob/main/docs/tls-lint.md)). |
| `caddy.tls.profile` | `"intermediate"` | Mozilla profile used by the TLS lint. |
| `caddy.tls.lint.disabledRules` | `[]` | TLS lint rules that are never reported. To silence one line instead, add `# gmm-lint-disable-next-line <rule>` above it. |
| `caddy.security.lint.enable` | `true` | Report Caddy settings that expose control or credentials: an admin API on a public interface, plaintext `basic_auth` passwords, hosts that do not inherit a wildcard's `client_auth`, `tls internal` on public names, on-demand TLS without `ask`, upstreams taken from the Host header ([rules](https://github.com/JuanTorchia/gmm-caddy-vscode/blob/main/docs/security-lint.md)). |
| `caddy.security.lint.disabledRules` | `[]` | Security lint rules that are never reported. To silence one line instead, add `# gmm-lint-disable-next-line <rule>` above it. |
| `caddy.certificates.diagnostics` | `true` | Inspect the certificates and keys that `tls <cert> <key>`, `SSLCertificateKeyFile` and `SSLCertificateChainFile` point to: expired or expiring certificates, a key that does not match, `ServerName`/`ServerAlias` entries outside the certificate's SANs, and chains that are out of order or lack the intermediate. Only files inside the workspace are read, and private keys are never shown. |
| `caddy.certificates.expiryWarningDays` | `30` | Warn when a certificate expires within this many days. |
| `caddy.certificates.allowOutsideWorkspace` | `false` | Also read certificate and key files outside the workspace folders (for example `/etc/letsencrypt/live/…` on this machine) for hovers and diagnostics. Off by default: such files are skipped silently. |
| `caddy.completion.enable` | `true` | Enable context-aware completion of directives, global options, subdirectives, matchers and placeholders. |
| `caddy.certView.codeLens` | `true` | Show an **Open in CertView** CodeLens above `tls <cert> <key>` and `ca_root` when the [CertView](https://marketplace.visualstudio.com/items?itemName=gmm.certview) extension is installed. |
| `caddy.executable` | `"caddy"` | The `caddy` binary used by **Caddy: Check with caddy adapt**, **Caddy: Show Adapted JSON** and **Caddy: Hash Password for basic_auth**. Only read from user settings, never from a workspace. Editing, linting and formatting never need it. |
| `caddy.ratingPrompt.enabled` | `true` | Occasionally ask for a rating or a GitHub star, at most twice and only after the extension has validated your Caddyfiles on several days. Nothing is sent anywhere; a browser opens only when you choose an action. |
| `caddy.trace.server` | `"off"` | Controls LSP message tracing. Set to `messages` or `verbose` to debug language server communication. |
<!-- settings:end -->

## Other editors: Neovim, Helix, Zed

The language server is also packaged for npm as `caddyfile-language-server`, with the Caddy catalog and TLS data bundled. It runs on Node.js 22 or newer and speaks LSP over stdio:

```bash
npm install -g caddyfile-language-server
caddyfile-language-server --stdio   # started by the editor, not by hand
```

Settings are the `caddy.*` entries of the [table above](#settings), as nested objects under `caddy`. Entries about CertView, the `caddy` executable, tracing and the rating prompt belong to the VS Code extension. The examples turn off the CertView CodeLens because its command only exists in VS Code. Certificate hovers still show an **Open in CertView** link that does nothing in other editors.

### Neovim

Needs Neovim 0.11 or newer. Tested with 0.13.0. Add this to `init.lua`:

```lua
vim.filetype.add({
  extension = { caddy = 'caddyfile', caddyfile = 'caddyfile', Caddyfile = 'caddyfile' },
  filename = { Caddyfile = 'caddyfile' },
  pattern = { ['Caddyfile[.-].*'] = 'caddyfile' },
})

vim.lsp.config('caddyfile', {
  cmd = { 'caddyfile-language-server', '--stdio' },
  filetypes = { 'caddyfile' },
  root_markers = { '.git' },
  settings = {
    caddy = {
      certView = { codeLens = false },
      validate = { ignoredDirectives = {} }, -- names from your Caddy plugins
    },
  },
})
vim.lsp.enable('caddyfile')

-- Neovim 0.11 and newer hide inline diagnostics by default.
vim.diagnostic.config({ virtual_text = true })
```

`:checkhealth vim.lsp` shows whether the server is attached. Format with `:lua vim.lsp.buf.format()`.

### Helix

Tested with Helix 25.07.1, which already knows the `caddyfile` language. Add this to `~/.config/helix/languages.toml`:

```toml
[language-server.caddyfile-language-server]
command = "caddyfile-language-server"
args = ["--stdio"]

[language-server.caddyfile-language-server.config.caddy]
certView = { codeLens = false }
validate = { ignoredDirectives = [] } # names from your Caddy plugins

[[language]]
name = "caddyfile"
language-servers = ["caddyfile-language-server"]
```

`hx --health caddyfile` shows whether Helix finds the command. Helix formats Caddyfiles with `caddy fmt` by default, and that needs the `caddy` binary.

### Zed

Zed cannot run this server today. It only starts language servers that are built in or registered by an extension, and settings alone cannot add one. The [Caddyfile extension](https://github.com/nusnewob/caddyfile-zed) in the Zed registry provides syntax highlighting and registers no language server.

## Terminal and GitHub Actions

The npm package also checks files without an editor, with the same rules and the default settings. It needs Node.js 22 or newer and does not need Caddy. It is available in releases after 0.5.0.

```bash
npx caddyfile-language-server check Caddyfile sites/*.caddy
```

```text
Caddyfile:4:10: error: Matcher @api is not defined in this site. Define it with @api { … } in the same block or an enclosing one. [undefined-matcher]
Caddyfile:9:10: warning: Unknown placeholder {http.request.hots}: Caddy replaces it with an empty value. See the placeholders of the HTTP app. [unknown-placeholder]
3 files checked: 1 error, 1 warning, 0 notices
```

The exit code is 0 when there are no errors, 1 when there are, and 2 when a file cannot be read or the arguments are wrong. Add `--fail-on warning` to fail on warnings too; most TLS and security rules are warnings. The `caddy.*` settings are not read. `# gmm-lint-disable-next-line` comments work as in the editor.

This workflow checks every pull request and marks the lines with problems. Replace `vX.Y.Z` with a [release](https://github.com/JuanTorchia/gmm-caddy-vscode/releases) after v0.5.0:

```yaml
name: Caddyfile
on: pull_request

permissions:
  contents: read

jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: JuanTorchia/gmm-caddy-vscode@vX.Y.Z
        with:
          files: |
            Caddyfile
            sites/*.caddy
```

| Input | Default | Description |
| --- | --- | --- |
| `files` | `Caddyfile` | Files to check, one per line. Wildcards are allowed. |
| `fail-on` | `error` | `error` or `warning`: the lowest severity that fails the step. |
| `version` | The release in `uses` | Version of the npm package to run. |

## FAQ and troubleshooting

**Why is a plugin directive reported as unknown?** Add the directive, option,
subdirective or matcher to `caddy.validate.ignoredDirectives`. The extension ships
the standard Caddy catalog plus the names of common plugins such as FrankenPHP,
crowdsec and `rate_limit`; custom builds can add arbitrary modules.

**Why does an imported file still show as plain text?** Open the root Caddyfile in
the same workspace so the extension can discover its `import` statements. You can
also choose **Caddyfile** in the language picker or add a `files.associations` rule.

**Why are certificate paths not inspected?** Files outside the workspace are skipped
by default. Set `caddy.certificates.allowOutsideWorkspace` only if you trust the
workspace and want local production paths inspected.

**Why do the Caddy commands fail while editing still works?** Validation, completion
and formatting use the bundled language server. The optional commands require a
local Caddy binary; set `caddy.executable` in user settings and check the **Caddyfile**
output channel.

**How do I report a false positive?** Open the smallest sanitized Caddyfile that
reproduces it, note the extension, VS Code, Caddy and operating-system versions, and
use the [bug form](https://github.com/JuanTorchia/gmm-caddy-vscode/issues/new?template=bug_report.yml).
For setup help, use [Discussions](https://github.com/JuanTorchia/gmm-caddy-vscode/discussions/categories/q-a).

## Privacy

No telemetry, no network access. The extension reads the Caddyfiles you open and the files they import or reference inside your workspace (outside it only if you opt in). Private keys are only checked against their certificate; their content is never shown or sent anywhere. The `caddy` binary only runs when you invoke one of the Caddy commands.

## Development

```bash
npm ci && npm ci --prefix client && npm ci --prefix server
npm run build
npm test                          # unit + integration (integration needs a display, e.g. xvfb-run)
npm run catalog:generate          # refresh the catalog from the pinned Caddy docs and source
npm run tls:generate              # refresh the Mozilla TLS profiles (pinned guideline)
npm run tlds:generate             # refresh the IANA TLD list used by the security lint
scripts/check-with-caddy.sh       # check the corpus with caddy adapt and caddy fmt (Docker)
```

See [docs/development.md](docs/development.md), [docs/architecture.md](docs/architecture.md), [docs/tls-lint.md](docs/tls-lint.md), [docs/security-lint.md](docs/security-lint.md), [docs/certificates.md](docs/certificates.md) and [docs/competitive.md](docs/competitive.md).

Read [CONTRIBUTING.md](CONTRIBUTING.md), the [Code of Conduct](CODE_OF_CONDUCT.md),
the [Security Policy](SECURITY.md), the [Changelog](CHANGELOG.md) and
[Support guidance](SUPPORT.md) before contributing or reporting sensitive problems.

Need help with this in your team's workflow? [See how to work with GMM](https://gmmhub.net/work-with-gmm?utm_source=extension-readme&utm_medium=listing&utm_campaign=listing-links-202612&utm_content=caddy-vscode-work).

## License

[MIT](LICENSE)
