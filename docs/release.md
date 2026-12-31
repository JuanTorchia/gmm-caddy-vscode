# Release policy

Publishing is tag-driven. Improvements accumulate on [`main`](https://github.com/JuanTorchia/gmm-caddy-vscode/commits/main) and remain under [`Unreleased`](../CHANGELOG.md#unreleased) until a stable release is prepared. Merging a change does not publish it.

## Stable cadence

- Publish at most one stable version per week, on Monday.
- Before tagging, require successful [CI](../.github/workflows/ci.yml) and [CodeQL](../.github/workflows/codeql.yml) results for the commit that will be tagged. Also require a passing real-world corpus check against the pinned Caddy release and a manually triggered [Catalog drift](../.github/workflows/catalog-drift.yml) run for that commit.
- Only a fix for a disclosed CVE or a critical crash that prevents normal use may bypass the cadence. Record the reason, affected versions, completed checks, and any omitted checks in `CHANGELOG.md` and the GitHub release notes.
- No pre-release channel is currently configured. The publish workflows react to `v*.*.*` tags and have no pre-release-specific path. If a pre-release channel is added, document its registry locations and promotion criteria here and in the README before using it.

The [CI workflow](../.github/workflows/ci.yml) runs on pull requests and pushes to `main` across Linux, Windows, and macOS. It installs locked dependencies, lints, checks generated settings documentation, type-checks, audits all three npm manifests, runs unit tests, builds, packages, and inspects the VSIX. The unit suite includes the [real-world Caddyfile corpus](development.md#test-corpus). Linux also runs integration tests on the minimum supported and latest stable VS Code versions.

[CodeQL](../.github/workflows/codeql.yml) analyzes JavaScript and TypeScript on pull requests, pushes to `main`, and a weekly schedule. [Dependency review](../.github/workflows/dependency-review.yml) checks dependency changes in pull requests. The weekly and manually runnable [Catalog drift workflow](../.github/workflows/catalog-drift.yml) compares the generated directive catalog with the pinned Caddy source and documentation, and compares the TLS profiles with the pinned Mozilla guideline. The supported commands below also check the committed IANA TLD data.

The [GitHub releases page](https://github.com/JuanTorchia/gmm-caddy-vscode/releases) is the public stable history. Contributors follow [CONTRIBUTING.md](../CONTRIBUTING.md), and vulnerability reports follow [SECURITY.md](../SECURITY.md).

## Reproduce the checks

Use Node.js 24 and the committed lockfiles to reproduce the CI checks:

```bash
npm ci
npm ci --legacy-peer-deps --prefix client
npm ci --legacy-peer-deps --prefix server
npm run lint
npm run docs:settings:check
npm run compile
npm audit --audit-level=high
npm audit --audit-level=high --prefix client
npm audit --audit-level=high --prefix server
npm run test:unit
npm run build
VSCODE_VERSION=1.110.0 xvfb-run -a npm run test:integration
VSCODE_VERSION=stable xvfb-run -a npm run test:integration
npx vsce package --no-dependencies
npm run package:check
npm run npm:build
npm run npm:check
```

With network access, reproduce the upstream drift checks with:

```bash
npm run catalog:check
npm run tls:check
npm run tlds:check
```

With Docker, check every valid corpus file against the Caddy version pinned by the catalog and compare the stored formatter fixtures:

```bash
CADDY_IMAGE=caddy:2.11.9 scripts/check-with-caddy.sh
```

Before a stable release, trigger the drift workflow on `main` and retain its public run URL. Do not merge another commit between this run and tagging:

```bash
gh workflow run catalog-drift.yml --ref main
gh run list --workflow catalog-drift.yml --branch main --limit 1
```

## Stable release procedure

1. Confirm it is Monday and no stable version has been published that week. For an emergency exception, prepare the required public record before continuing.
2. Move the relevant `Unreleased` notes in `CHANGELOG.md` under the new version and bump `version` in `package.json`. Keep the tag and manifest version identical.
3. Merge the release preparation to `main` only after its pull request checks pass.
4. On the exact `main` commit to tag, run the pinned Caddy corpus check, confirm CI and CodeQL succeeded, trigger Catalog drift, and confirm both drift checks passed.
5. Push the `vX.Y.Z` tag for that commit. Do not publish from a local machine.

`publish.yml` publishes to the VS Code Marketplace with `vsce --azure-credential` using Microsoft Entra OIDC, then creates the GitHub release from that version's changelog section. `publish-openvsx.yml` publishes the tagged version to Open VSX with trusted publishing. `publish-npm.yml` publishes the language server to npm as `caddyfile-language-server`, with the same version as the extension, when the repository variable `NPM_PUBLISH` is `true`. The GitHub Action (`action.yml`) installs the npm version in `package.json` at the tag it is used from, so a tag whose npm publish failed or was skipped has a broken Action. The workflows rebuild, test, package, and inspect the extension before their publishing steps.

## One-time setup before the first release

- **Marketplace**: in the repository, create the `marketplace` environment with variables `AZURE_CLIENT_ID` and `AZURE_TENANT_ID`, and add a federated credential for `repo:JuanTorchia/gmm-caddy-vscode:environment:marketplace` to the Entra app that has publish rights on the `gmm` publisher (the same app as gmm-nginx-vscode and gmm-apache-vscode). Run the `Check Marketplace authentication` workflow (manual) to verify it.
- **Open VSX**: register this repository as a trusted publisher for the `gmm` namespace on open-vsx.org.
- **npm**: trusted publishing can only be configured for a package that already exists, so its first version is published by hand with an npm account that has 2FA. From a clean checkout of `main` with dependencies installed:

  ```bash
  npm login
  npm run npm:build -- 0.4.5-next.0
  npm run npm:check
  npm publish ./out/npm --access public --tag next
  ```

  Then open the package settings on npmjs.com and add a GitHub Actions trusted publisher: owner `JuanTorchia`, repository `gmm-caddy-vscode`, workflow `publish-npm.yml`, no environment, with `npm publish` allowed. Once the trusted publisher is saved, turn on the workflow:

  ```bash
  gh variable set NPM_PUBLISH --body true
  ```

  Later versions are published by the tag. `publish-npm.yml` is skipped, for tags and manual runs, while `NPM_PUBLISH` is not `true`. After setting it, publish a tag that was skipped with `gh workflow run publish-npm.yml -f tag=vX.Y.Z`.
- **Repository**: make it public (CodeQL and dependency review only run on public repositories).
