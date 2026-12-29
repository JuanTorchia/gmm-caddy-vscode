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
| `scripts/check-with-caddy.sh` | Runs `caddy adapt` and `caddy fmt` of the `caddy:2.11.9` image over the corpus, and checks that Caddy rejects `rejected` and answers 502 with `bad-gateway` (Docker; also in CI) |

## Test corpus

Every Caddyfile under `test/fixtures/valid` passes `caddy adapt` of Caddy v2.11.9 and is checked for unexpected diagnostics in `test/validator/realConfigs.test.ts`. That test lists the expected TLS, security and deprecated snippet argument warnings individually.

| Fixture | Source |
| --- | --- |
| `valid/adapt` | The Caddyfile half of every `caddytest/integration/caddyfile_adapt/*.caddyfiletest` of Caddy v2.11.9 that adapts with the stock image (Apache-2.0), with the `testdata` files they import |
| `valid/docs` | Every ```` ```caddy ```` example of the pinned caddyserver.com docs that adapts on its own |
| `valid/projects` | Caddyfiles shipped by Hoppscotch, Authelia, authentik, caddyserver.com (its own site) and Pi-hole |
| `valid/arguments` | Hand-written: the accepted side of the block, upstream and argument rules |
| `rejected` | One mistake per file that `caddy adapt` rejects; `test/validator/caddyParity.test.ts` lists the expected diagnostic of each |
| `bad-gateway` | Upstreams that `caddy adapt` accepts but that answer 502 to every request |
| `plugins` | Caddyfiles that need plugins: FrankenPHP and symfony-docker use only known plugins and get no diagnostics; the caddyserver.com demo gets only warnings |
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

## Screenshots

```bash
CERTVIEW_PATH=../certificate-viewer-open-vscode npm run demo:capture   # needs xvfb-run and ImageMagick
npm run demo:gifs
```

`demo:capture` copies `docs/demo` to `<tmp>/demo` (so no personal path appears in the images), opens it in a throwaway VS Code profile and saves frames to `docs/images/frames` (ignored by git); `demo:gifs` crops them into the README images and `docs/images/demo.gif`. `docs/demo/certs/example.pem` is a self-signed demo certificate; its key is not committed. Recreate both before a capture with `openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -keyout docs/demo/certs/example.key -out docs/demo/certs/example.pem -days 730 -subj "/CN=shop.example.test/O=GMM Demo" -addext "subjectAltName=DNS:shop.example.test,DNS:www.shop.example.test" -addext "basicConstraints=critical,CA:FALSE" -addext "keyUsage=critical,digitalSignature" -addext "extendedKeyUsage=serverAuth"`.
