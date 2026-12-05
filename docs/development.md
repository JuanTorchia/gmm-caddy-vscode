# Development

## Setup

```bash
npm ci
npm ci --prefix client
npm ci --prefix server
npm run build        # esbuild bundles: client/out/extension.js, server/out/server.js
```

Press F5 in VS Code with the repository open, or package with `npm run package`.

## Checks

| Command | What it does |
| --- | --- |
| `npm run lint` | ESLint (typed rules + security plugin) and `@types/vscode` floor check |
| `npm run compile` | `tsc -b` type check of client and server |
| `npm run test:unit` | Jest: tokenizer, parser, catalog, every rule, providers, formatter, real-world corpus |
| `npm run test:integration` | VS Code integration tests (`xvfb-run -a` on Linux) |
| `npm run package:check` | Inspects the VSIX against an allowlist and size ceiling |
| `scripts/check-with-caddy.sh` | Runs `caddy adapt` and `caddy fmt` of the `caddy:2` image over the corpus (Docker) |

## Test corpus

Every Caddyfile under `test/fixtures/valid` passes `caddy adapt` of Caddy v2.11.9 and must stay free of diagnostics (`test/validator/realConfigs.test.ts`); the TLS and security findings it does have are listed one by one in that test.

| Fixture | Source |
| --- | --- |
| `valid/adapt` | The Caddyfile half of every `caddytest/integration/caddyfile_adapt/*.caddyfiletest` of Caddy v2.11.9 that adapts with the stock image (Apache-2.0), with the `testdata` files they import |
| `valid/docs` | Every ```` ```caddy ```` example of the pinned caddyserver.com docs that adapts on its own |
| `valid/projects` | Caddyfiles shipped by Hoppscotch, Authelia, authentik, caddyserver.com (its own site) and Pi-hole |
| `plugins` | Caddyfiles that need plugins (FrankenPHP, symfony-docker, the caddyserver.com demo): only warnings, never errors |
| `caddy-fmt` | `caddy fmt` output for the corpus files it rewrites without changing the line count |
| `mozilla` | A site per Mozilla profile (guideline 6.0) |
| `workspace`, `detect`, `certs` | Navigation, import detection and certificate fixtures |

The test certificates and keys are generated at run time (`test/helpers/certificates.ts`), so no private key is committed.

When you add a rule, add a case for the valid side of it too, and run the corpus.

## Catalog

`server/src/data/caddy.json` is generated, never edited by hand:

```bash
npm run catalog:generate                       # fetch the pinned docs commit and Caddy release, rewrite the catalog
npm run catalog:generate -- --cache .cache/dl  # keep downloads for repeated runs
npm run catalog:check                          # fail on drift, a newer Caddy release or newer Caddyfile docs
```

The Caddy release (`CADDY_TAG`) and the caddyserver/website commit (`WEBSITE_COMMIT`) are pinned in `scripts/generate-catalog.cjs`; moving them is a reviewed change. The `Catalog drift` workflow runs `catalog:check` weekly, together with `tls:check` for the Mozilla TLS profiles ([tls-lint.md](tls-lint.md)). `npm run tlds:generate` refreshes `server/src/data/tlds.json` from IANA for the security lint.

## Reusing the server

The server only depends on `vscode-languageserver`, reads nothing but the documents it is sent and the files they reference, and is bundled into `server/out/server.js`. Start it with `node server.js --stdio` from another LSP client (the JetBrains plugin will).
