# Security lint

Static checks for Caddyfile settings that expose control of the server or
credentials, written for this extension from the Caddy documentation. Caddy is
secure by default (automatic HTTPS, modern TLS, an admin API on localhost), so
every rule fires only on something the file changes. Missing hardening headers
(`Strict-Transport-Security`, `X-Content-Type-Options`, a CSP, …) are **never**
reported: they are application decisions, not misconfigurations.

## Settings and suppression

| Setting | Default | Meaning |
| --- | --- | --- |
| `caddy.security.lint.enable` | `true` | Turns the whole security lint on or off. |
| `caddy.security.lint.disabledRules` | `[]` | Rule IDs (below) that are never reported. |

One line is silenced with the comments of the TLS lint ([tls-lint.md](tls-lint.md)):
`# gmm-lint-disable-next-line sec-admin-exposed` above it, or
`# gmm-lint-disable-line` at its end.

## Rules

| Rule ID | Severity | Fires when | Left alone |
| --- | --- | --- | --- |
| `sec-admin-exposed` | Warning (Information with `origins`/`enforce_origin`) | The global `admin` option listens on a non-loopback address: `:2019`, `0.0.0.0:2019`, `[::]:2019`, a LAN or public IP. Whoever reaches the admin API can load any config. | `off`, `localhost`, `127.x`, `[::1]`, `unix/…` sockets, placeholders. |
| `sec-basic-auth-plaintext` | Warning | A `basic_auth` (or `basicauth`) user line whose password is not a bcrypt (`$2a$…`) or argon2id hash, raw or base64-encoded. Caddy compares hashes, so the login never works and the password sits in the file. | Placeholders (`{env.HASH}`, `{$HASH}`), other hash algorithms named on the directive. |
| `sec-client-auth-not-inherited` | Information | A host with its own site and no `client_auth`, on the same port and `bind` address as a wildcard site (`*.example.com`) that sets it. Since Caddy 2.11.6 the host does not inherit mTLS from the wildcard. Snippets and imported files are followed. | Hosts with `client_auth` in any of their sites, hosts the wildcard does not cover (`a.b.example.com`), catch-all sites (`:443`), sites with imports or environment variables that cannot be resolved. |
| `sec-internal-ca-public` | Information | `tls internal` in a site, or the global `local_certs`, while the site has a public host name: under a delegated TLD (IANA list) and not reserved. Visitors who do not trust Caddy's local root get a certificate error. | `localhost`, IPs, `.lan`, `.internal`, `.home.arpa`, `.test` and other non-delegated names, `example.com/.net/.org` (RFC 2606). |
| `sec-on-demand-unrestricted` | Warning | `tls { on_demand }` without a global `on_demand_tls` that has `ask` or `permission`. Anyone pointing a domain at the server makes Caddy request certificates for it (rate limits, storage). | Files that import their global options from elsewhere, imported fragments. |
| `sec-proxy-host-placeholder` | Warning | A `reverse_proxy` upstream (argument or `to`) built from `{host}`, `{hostport}`, `{http.request.host}` or the `Host` header. The client chooses where Caddy connects (internal services, cloud metadata). | Other placeholders such as `{upstream}` or `{env.BACKEND}`. |

## Corpus

On the 400+ valid Caddyfiles of the test corpus (`test/validator/realConfigs.test.ts`)
the security lint reports only what those files use on purpose: Caddy's adapter
tests of on-demand TLS, of wildcard `client_auth` and of `reverse_proxy {host}:…`, the docs examples that
expose the admin API (which the docs themselves flag with ⚠️), and one site that
mixes `tls internal` with public names. Each finding is listed in the test.
