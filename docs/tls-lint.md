# TLS lint (Mozilla profiles)

The TLS lint checks the `tls` directive of a Caddyfile against the
[Mozilla Server Side TLS guidelines](https://ssl-config.mozilla.org/guidelines/latest.json).
The same rules ship in [gmm-nginx-vscode](https://github.com/JuanTorchia/gmm-nginx-vscode),
[gmm-apache-vscode](https://github.com/JuanTorchia/gmm-apache-vscode) and gmm-haproxy-vscode;
rule IDs, settings, suppression comments and message wording are kept aligned
across the extensions. Change them in every repository at once.

Caddy's defaults (TLS 1.2 and 1.3, AEAD suites, X25519MLKEM768 first) already match
the `intermediate` profile, and Caddy manages HSTS-friendly HTTPS by itself, so a
Caddyfile that does not change TLS settings reports nothing.

## Guideline catalog

`server/src/data/mozilla-tls.json` is generated, never edited by hand:

```bash
npm run tls:generate   # fetch the pinned guideline (6.0) and rewrite the catalog
npm run tls:check      # fail if latest.json moved past the pinned version or the catalog differs
```

The guideline version is pinned in `scripts/generate-tls-profiles.cjs` (`GUIDELINE_VERSION`).
Mozilla archived the generator on 2026-05-28, so a new version is a deliberate
update: bump the constant, regenerate, and review the diff in every extension.
The catalog keeps both the OpenSSL and the IANA cipher names; Caddy (Go) uses the IANA ones.
The `Catalog drift` workflow also runs `tls:check` weekly.

## Settings

| Setting | Default | Meaning |
| --- | --- | --- |
| `caddy.tls.lint.enable` | `true` | Turns the whole TLS lint on or off. |
| `caddy.tls.profile` | `"intermediate"` | Mozilla profile to check against: `intermediate` or `modern`. |
| `caddy.tls.lint.disabledRules` | `[]` | Rule IDs (below) that are never reported. |

## Rules

| Rule ID | Severity | Fires when | Quick fix |
| --- | --- | --- | --- |
| `tls-weak-protocol` | Warning | `tls { protocols <min> [<max>] }` enables `tls1.0` or `tls1.1`. | The profile's minimum (`tls1.2`, or `tls1.3` under `modern`). |
| `tls-protocol-not-in-profile` | Information | A protocol the profile does not list (`tls1.2` under `modern`). | The profile's minimum. |
| `tls-weak-cipher` | Warning | `ciphers` lists a suite with 3DES, RC4, NULL, EXPORT, CBC with SHA-1 or SHA-256, or RSA key exchange. | — |
| `tls-cipher-not-in-profile` | Information | A TLS 1.2 suite the profile does not list (any under `modern`, which is TLS 1.3 only). | — |
| `tls-hsts-short-max-age` | Information | `header Strict-Transport-Security` (on the line or in a `header` block, with or without `+`/`>`/`?`) with `max-age` below the profile (63072000 s in 6.0). | Set `max-age` to the profile value. |
| `tls-secrets-log` | Warning | `insecure_secrets_log` in a `tls` block: the TLS session keys go to a file. | — |
| `tls-insecure-skip-verify` | Warning | `tls_insecure_skip_verify` in a `transport` block: the upstream's certificate is not checked. | — |

### Caddy specifics

- TLS 1.3 suites in `ciphers` are ignored: Go does not let them be configured.
- Values with placeholders (`{$TLS_MIN}`, `{env.X}`) are skipped.
- There is no `tls-hsts-missing`: whether a site sends HSTS is a decision, not a
  misconfiguration, and Caddy already redirects HTTP to HTTPS.
- `tls-prefer-server-ciphers`, `tls-weak-dhparam`, `tls-session-tickets`,
  `tls-compression` and `tls-insecure-renegotiation` do not apply: Caddy has no
  such settings (Go picks the order, has no finite-field DH, rotates ticket keys,
  never compresses and refuses insecure renegotiation).

## Suppression comments

Same syntax in every extension; any diagnostic code can be listed, and no list
means every diagnostic of the line. Caddy allows trailing comments, so both forms exist.

```caddyfile
# gmm-lint-disable-next-line tls-weak-protocol
protocols tls1.1
reverse_proxy legacy:8443 # gmm-lint-disable-line tls-insecure-skip-verify
```

## Fixtures

`test/fixtures/mozilla/` holds a site per profile with exactly the protocols and
TLS 1.2 suites of guideline 6.0. They must produce zero diagnostics under their own
profile (`test/validator/tlsRules.test.ts`).
