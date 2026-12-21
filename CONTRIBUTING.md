# Contributing

Thanks for helping improve the Caddyfile extension. Bug reports, documentation fixes,
new regression fixtures and focused pull requests are welcome.

## Before you start

- Search the [issues](https://github.com/JuanTorchia/gmm-caddy-vscode/issues) and
  [Discussions](https://github.com/JuanTorchia/gmm-caddy-vscode/discussions).
- Use Discussions for setup questions and ideas that are not yet concrete.
- Never attach production Caddyfiles, private keys, certificates or credentials.
- Open an issue before a large change so the scope can be agreed first.

## Development

Use Node.js 22 or newer. Install, build and test all three packages:

```bash
npm ci
npm ci --legacy-peer-deps --prefix client
npm ci --legacy-peer-deps --prefix server
npm run lint
npm run compile
xvfb-run -a npm test
```

See [docs/development.md](docs/development.md) for the corpus, catalog and
integration-test workflow. Add a regression test for behavior changes and update
`CHANGELOG.md` under `Unreleased` when users or contributors will notice the change.

## Pull requests

Keep each pull request focused, explain the user problem and complete the PR
checklist. By participating, you agree to follow the
[Code of Conduct](CODE_OF_CONDUCT.md).

Stable releases follow the evidence and cadence requirements in [docs/release.md](docs/release.md). A merged contribution remains on `main` and under `Unreleased` until a scheduled stable release.
