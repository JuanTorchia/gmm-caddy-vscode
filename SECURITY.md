# Security Policy

## Supported Versions

Security fixes are prioritized for the latest published extension version and the current `main` branch.

| Version | Supported |
| --- | --- |
| Latest Marketplace release | Yes |
| `main` branch | Yes |
| Older releases | Best effort |

## Reporting a Vulnerability

Please do not open public issues for security vulnerabilities.

Report security concerns through GitHub private vulnerability reporting when available, or contact the maintainer through the GitHub profile linked in `package.json`.

Include:

- A short description of the issue and expected impact.
- Steps to reproduce with a minimal sanitized Caddyfile.
- Extension version, VS Code version, and operating system.
- Whether the issue can expose local files, environment variables, credentials, or network access.

Do not include production secrets, certificates, private keys, tokens, internal hostnames, or full production Caddyfiles.

## Security Expectations

This extension treats Caddyfiles as untrusted input. Contributions must not add:

- `eval()` or `new Function()`.
- Raw HTML rendering of config content.
- Telemetry without explicit opt-in.
- Shell execution. The optional Caddy commands run the `caddy` binary from user settings only (never a workspace setting, and not at all in untrusted workspaces) with `execFile` and fixed arguments, and pass passwords through stdin.
- File-system reads beyond Caddyfiles in the workspace and the files they import or reference (certificates and keys inside the workspace; outside it only with `caddy.certificates.allowOutsideWorkspace`).

Dependency changes should be minimal and must pass `npm audit --audit-level=high`.

Dependabot version updates are configured in `.github/dependabot.yml` for npm dependencies and GitHub Actions. Dependabot security updates still need to be enabled in the repository security settings if they are not already active.
