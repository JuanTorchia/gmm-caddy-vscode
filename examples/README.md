# Caddyfile examples

These deliberately small projects are safe to open as a workspace and are checked
in CI with the same parser and diagnostics that power the extension.

| Example | What to try | Expected result |
| --- | --- | --- |
| [`secure-reverse-proxy/Caddyfile`](secure-reverse-proxy/Caddyfile) | Hover `reverse_proxy`, complete a directive in the site, format the file, and inspect the outline. | No diagnostics. |
| [`imports/Caddyfile`](imports/Caddyfile) | Go to definition on `security`, complete the imported snippet name and inspect the named matcher. | No diagnostics. |
| [`diagnostics/Caddyfile`](diagnostics/Caddyfile) | Open Problems, migrate `{args.0}` with the quick fix, then add the second argument to `import greet`. Try the TLS quick fix too. | The `EXPECT` comments name every diagnostic asserted by CI. |
| [`certificates/Caddyfile`](certificates/Caddyfile) | Hover both paths and inspect Problems before adding your own PEM files. | Two `missing-certificate` diagnostics, asserted by CI. |

The hostnames use the reserved `.example` domain and the upstream uses the
documentation-only `192.0.2.0/24` range. Replace them before using an example.
Never commit a production private key.
