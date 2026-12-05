# Referenced certificates

The extension reads the certificate and key files a Caddyfile points to and shows
what is in them. The same feature ships in
[gmm-nginx-vscode](https://github.com/JuanTorchia/gmm-nginx-vscode),
[gmm-apache-vscode](https://github.com/JuanTorchia/gmm-apache-vscode) and gmm-haproxy-vscode;
rule IDs, settings and message wording are kept aligned. Change them in every repository at once.

Everything uses `node:crypto` (`X509Certificate`, `createPrivateKey`); there is no
extra dependency.

## What is read

- `tls <cert_file> <key_file>` (a site's own certificate instead of a managed one),
  `ca_root` in a `tls` block and the global `acme_ca_root`, resolved next to the
  Caddyfile, its parent folders and the workspace folders; absolute production
  paths (`/etc/caddy/certs/site.pem`) are also looked up inside the workspace.
- Only files inside a workspace folder (after resolving symlinks), at most
  256 KiB. Anything else is skipped silently unless
  `caddy.certificates.allowOutsideWorkspace` is on.
- Private keys are parsed only to call `X509Certificate.checkPrivateKey()` and to
  describe their type and size. Their content never appears in a hover, a
  diagnostic or a log.
- Paths with placeholders (`{$CERT}`, `{env.CERT}`) are skipped.

## Settings

| Setting | Default | Meaning |
| --- | --- | --- |
| `caddy.certificates.diagnostics` | `true` | Report the problems below. Hovers stay on. |
| `caddy.certificates.expiryWarningDays` | `30` | `cert-expiring` threshold, in days. |
| `caddy.certificates.allowOutsideWorkspace` | `false` | Also read files outside the workspace folders. |
| `caddy.validate.missingFiles` | `true` | Report certificate and key files that cannot be found (`missing-certificate`, Information). |

## Hover

On the certificate argument: file name and certificate count, then subject, SAN,
issuer, valid from, expiry with days left (or **expired N days ago**), public key
type, the chain as common names, and an **Open in CertView** link. On the key: its
type and size and whether it matches the certificate. The **Open in CertView**
CodeLens also shows the expiry of the certificate.

## Rules

| Rule ID | Severity | Fires when |
| --- | --- | --- |
| `cert-expired` | Warning | A certificate in the file has expired (leaf or chain). |
| `cert-expiring` | Warning | It expires within `expiryWarningDays`. Caddy never renews a certificate it loads from files. |
| `cert-key-mismatch` | Error | The key does not belong to the leaf certificate (Caddy fails to load the pair). |
| `cert-key-unverifiable` | Information | The key is encrypted, so it cannot be checked (Caddy cannot load it either). |
| `cert-name-mismatch` | Warning | A site address of the block holding `tls` is not covered by the leaf's SANs. |
| `cert-chain-order` | Information | The file holds a complete chain, but not leaf-first. |
| `cert-chain-incomplete` | Information | The leaf's issuer is not in the file and the leaf is not self-signed. |

### Caddy specifics

- The certificate file is the served chain: leaf first, then intermediates.
- Name checks take the host of each site address (`https://shop.example.com:8443`
  → `shop.example.com`); addresses without a host (`:443`), single-label names such
  as `localhost`, and placeholders are skipped; `*.example.com` needs the identical
  wildcard SAN. A loaded certificate is also used for other sites it covers, which
  is not reported.
- `tls { load <dir> }` and certificate managers (`get_certificate`) are not read.

Diagnostics can be silenced per line with the comments in
[tls-lint.md](tls-lint.md#suppression-comments).
