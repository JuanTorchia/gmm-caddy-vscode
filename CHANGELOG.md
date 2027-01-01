# Changelog

All notable changes to this extension are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- Report configurations that Caddy 2.11.9 rejects and that had no diagnostics:
  - upstreams of `reverse_proxy`, `php_fastcgi` and `forward_auth` with a path (`https://example.com/base`), mixed or unsupported schemes, a scheme that contradicts the port, or an invalid port;
  - more than one matcher in `handle`, `route` or `handle_path`, and invalid status codes in `handle_errors`;
  - blocks written on one line, such as `handle /x { respond ok }`;
  - missing or invalid arguments in `redir`, `root`, `log`, the `reverse_proxy` subdirectives (`health_interval 10` needs a unit) and global options such as `email` and `grace_period`;
  - `http://` sites on the HTTPS port and `https://` sites on the HTTP port.
- Report `reverse_proxy localhost:8080/api`. Caddy accepts it, but answers 502 to every request. The message says where the path goes.
- Warn about encodings, load balancing policies, log outputs and log formats that are not part of Caddy, such as `lb_policy roundrobin`. Names added by plugins can be listed in `caddy.validate.ignoredDirectives`.
- Check Caddyfiles from the terminal with `caddyfile-language-server check <file>...`. It prints the same diagnostics as the editor and exits with 1 when there are errors, or warnings with `--fail-on warning`. It does not need Caddy.
- Check Caddyfiles in GitHub Actions with `uses: JuanTorchia/gmm-caddy-vscode@<release>`, which runs that command and annotates the lines in the pull request.

## [0.5.0] - 2026-12-28

### Added

- Suggest the correct name for a misspelled directive. `reverse_proxi` now reports `Did you mean "reverse_proxy"?`, with a quick fix that replaces only the directive name. There is no suggestion when the name is very short, when two directives are equally close, or when the match is not allowed in that block, so custom plugin directives are rarely mistaken for typos.
- Use the language server in Neovim and Helix. It can now be built as a standalone `caddyfile-language-server` command, and the README has the build steps and a tested configuration for each editor. The package is not on npm yet.

### Changed

- New extension icon, matching the other GMM extensions.

## [0.4.4] - 2026-12-21

### Fixed

- Keep highlighting the rest of a block after an unquoted regular expression with a quantifier, such as `@br path_regexp ^/a{2}$` or `header_regexp X-Id ^[a-f0-9]{8}$`. The `}` of `{2}` closed the site block, so the following lines lost their colors until the next site. A `}` now closes a block only as a token of its own, and `{n}`, `{n,}` and `{n,m}` are highlighted as quantifiers. Diagnostics were not affected.

## [0.4.3] - 2026-12-20

### Fixed

- Keep the language server running when a Caddyfile references a path it is not allowed to read, such as `tls /etc/ssl/private/site.key` or `import /root/sites/*.caddy` as a normal user. The server crashed with EACCES and the file and every other open Caddyfile stopped getting diagnostics; such paths are now treated as missing.
- Check sites whose address is only an environment placeholder, such as `{$SERVER_NAME:localhost} {` in the FrankenPHP, symfony-docker and API Platform Caddyfiles. Nothing inside them was validated.
- Accept `not` around a matcher with its own block, such as `not file { try_files {path} }`, as Caddy does. The matcher's options were reported as unknown matchers.

### Changed

- Know the directives and global options of common plugins: FrankenPHP (`php_server`, `php`, `frankenphp`), Mercure, Vulcain, crowdsec, `rate_limit`, Coraza, caddy-security, cache-handler, replace-response, forwardproxy, WebDAV, CGI, layer4, dynamic DNS and the `br` encoder. They are no longer reported as unknown.

## [0.4.2] - 2026-12-18

### Fixed

- Read a site address list that continues on the next line after a trailing comma, such as `example.com,` followed by `www.example.com {`, as one site, as Caddy does. It was reported as an unknown directive, and the rest of the file went unchecked: misspelled directives and `client_auth` conflicts after it were missed. The first line of such a list is now highlighted as a site address too.

## [0.4.1] - 2026-12-17

### Changed

- Rename the extension to "Caddyfile Language Support & Linter (Caddy)" and rewrite its Marketplace description and keywords so it is easier to find. The extension ID stays `gmm.gmm-caddy-vscode`.

## [0.4.0] - 2026-12-17

### Added

- Report an error (`client-auth-conflict`) when sites with the same hosts and port, such as `example.com` and `example.com:443` or `example.com/public/*` and `example.com/admin*`, set different `client_auth`. Caddy 2.11.9 and later reject that config; earlier versions silently dropped all but the first.
- Point out (`sec-client-auth-not-inherited`) a host with its own site and no `client_auth` that a wildcard site with `client_auth` covers: since Caddy 2.11.6 it does not inherit mTLS. Both checks follow snippets and imported files.

## [0.3.0] - 2026-12-14

### Added

- Warn on each static import that supplies too few arguments for a local snippet. Offer a quick fix to migrate `{args.0}` to `{args[0]}` in the snippet.

## [0.2.1] - 2026-12-13

### Fixed

- Keep the highlighting of a site block intact when a matcher definition uses a placeholder, such as `@host host {$DOMAIN}` or ``@cel expression `{path}.startsWith("/a")` ``: the placeholder's `}` no longer ends the site block, so the directives after it stay highlighted.
- Highlight site addresses written with environment variables, such as `{$DOMAIN:localhost} {`, as a site block.
- Highlight the directive name that opens a nested block (for example `handle` in `handle @api {`).

## [0.2.0] - 2026-12-13

### Added

- Add the command **Caddyfile (GMM): Star on GitHub / Report an Issue**, which opens the repository, a new issue or GitHub Discussions.
- Occasionally ask for a rating or a GitHub star, at most twice: never in the first session, and only after Caddyfiles validated without errors on 5 different days over at least 14 days. **Later** waits 30 days; **Don't ask again** stops it, and `caddy.ratingPrompt.enabled` turns it off. Outside Microsoft VS Code, **Rate** opens the Open VSX reviews. Nothing is sent anywhere; a browser opens only when you choose an action.

### Changed

- Compare the extension with the official Caddyfile Support extension and Caddyfile Syntax in the README.

## [0.1.4] - 2026-12-13

### Fixed

- Stop reporting `undefined-snippet` and `undefined-named-route` in a file imported by another Caddyfile when the importer, or a file it imports, defines the snippet or route. The language server now looks for the files that import the open file in the workspace (bounded by file count and size) and follows nested imports instead of giving up after one level.

## [0.1.3] - 2026-12-09

### Added

- Add realistic, CI-checked examples for a secure reverse proxy, imports and snippets, diagnostics, and certificate-file checks.
- Add install links, compatibility and troubleshooting guidance, contribution instructions, and a project code of conduct.

### Changed

- Route support questions to GitHub Discussions and expand issue and pull request guidance.

## [0.1.2] - 2026-12-09

### Fixed

- Keep certificate diagnostics, hovers and CodeLens compatible with the Node 22 runtime in the minimum supported VS Code instead of crashing and repeatedly restarting the language server.

### Changed

- Run extension integration tests against both VS Code 1.110.0 and the latest stable release.
- Guard parsing and validation of Caddyfiles longer than 5,000 lines with a one-second performance regression test.

## [0.1.1] - 2026-12-06

### Fixed

- Correctly identify TLS cipher suite names containing `NULL` without relying on ambiguous regular-expression alternation.

## [0.1.0] - 2026-12-05

### Added

- `caddyfile` language for `Caddyfile`, `Caddyfile.*`, `Caddyfile-*`, `*.caddyfile`, `*.Caddyfile` and `*.caddy`, and for any file a workspace Caddyfile imports.
- TextMate grammar: sites, snippets, named routes, directives, matchers, placeholders, environment variables, strings, backticks, heredocs, numbers and comments.
- Catalog of Caddy v2.11.9 generated by `npm run catalog:generate` from the caddyserver.com docs (45 directives with their subdirectives, 41 global options, 17 request matchers, 139 placeholders and shorthands) and the Caddy source (directive order, accepted subdirectives, HTTP placeholders).
- Language server diagnostics: unbalanced braces, strings and heredocs; the global options block out of place; site addresses Caddy rejects and duplicate sites; global options in sites, directives in the global options block, site-only directives (`tls`, `log`, `bind`, `handle_errors`) inside `route`/`handle`; unknown directives, options, subdirectives and matchers (warnings, for plugins); matcher definitions, duplicates and undefined `@matcher` references; snippets and named routes (also from imported files); missing imported files; unknown `{http.request.*}` placeholders; renamed directives with a quick fix.
- TLS lint against the Mozilla Server Side TLS guidelines (6.0, `intermediate` or `modern`) for `tls { protocols … ciphers … }`, HSTS `max-age`, `insecure_secrets_log` and `tls_insecure_skip_verify`, with quick fixes. Rule IDs are shared with NGINX Config, Apache Config and HAProxy Config.
- Security lint: admin API on a public interface, plaintext `basic_auth` passwords, `tls internal`/`local_certs` on public names, on-demand TLS without `ask`, upstreams taken from the Host header.
- `# gmm-lint-disable-next-line [ids]` and `# gmm-lint-disable-line [ids]` comments.
- Certificate insights for `tls <cert> <key>` and `ca_root`: hover with subject, SANs, issuer, validity, key and chain; expiry, key match, site addresses outside the SANs and chain order checks; **Open in CertView** CodeLens when CertView is installed.
- Completion of directives, global options, subdirectives, matchers, named matchers, snippet names and placeholders; hover docs; outline; folding; navigation for imports, snippets, named routes, matchers and certificate files.
- A formatter that gives the result of `caddy fmt` without the binary and never adds or removes lines.
- Optional commands that use an installed Caddy: check with `caddy adapt --validate`, show the adapted JSON, hash a password for `basic_auth`.
- Snippets for common sites, matchers, snippets, redirects, basic auth and headers.

[Unreleased]: https://github.com/JuanTorchia/gmm-caddy-vscode/compare/v0.4.4...HEAD
[0.4.4]: https://github.com/JuanTorchia/gmm-caddy-vscode/compare/v0.4.3...v0.4.4
[0.4.3]: https://github.com/JuanTorchia/gmm-caddy-vscode/compare/v0.4.2...v0.4.3
[0.4.2]: https://github.com/JuanTorchia/gmm-caddy-vscode/compare/v0.4.1...v0.4.2
[0.4.1]: https://github.com/JuanTorchia/gmm-caddy-vscode/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/JuanTorchia/gmm-caddy-vscode/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/JuanTorchia/gmm-caddy-vscode/compare/v0.2.1...v0.3.0
[0.2.1]: https://github.com/JuanTorchia/gmm-caddy-vscode/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/JuanTorchia/gmm-caddy-vscode/compare/v0.1.4...v0.2.0
[0.1.4]: https://github.com/JuanTorchia/gmm-caddy-vscode/compare/v0.1.3...v0.1.4
[0.1.3]: https://github.com/JuanTorchia/gmm-caddy-vscode/compare/v0.1.2...v0.1.3
[0.1.2]: https://github.com/JuanTorchia/gmm-caddy-vscode/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/JuanTorchia/gmm-caddy-vscode/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/JuanTorchia/gmm-caddy-vscode/releases/tag/v0.1.0
