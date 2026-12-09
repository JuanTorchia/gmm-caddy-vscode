# Support

For setup help and usage questions, use
[GitHub Discussions](https://github.com/JuanTorchia/gmm-caddy-vscode/discussions/categories/q-a).
The issue tracker is reserved for reproducible bugs and concrete feature requests.

## Bugs

Open a bug report with:

- Extension version.
- VS Code version.
- Operating system.
- Caddy version (`caddy version`), when relevant.
- A minimal sanitized Caddyfile.
- Expected behavior and actual behavior. If `caddy adapt` accepts a Caddyfile that the extension reports, say so: that is always a bug.

Use the bug template: <https://github.com/JuanTorchia/gmm-caddy-vscode/issues/new/choose>

## Feature Requests

Open a feature request when the change would reduce mistakes while editing Caddyfiles. Good requests explain the production risk or workflow involved.

## Catalog Updates

The catalog is generated from the caddyserver.com docs and the Caddy source with `npm run catalog:generate`. If a directive or option is missing, check whether the pinned Caddy release has it; moving the pin fixes it. Plugin directives are handled by the `caddy.validate.ignoredDirectives` setting.

## Security Issues

Do not open public issues for vulnerabilities. See [SECURITY.md](SECURITY.md).
