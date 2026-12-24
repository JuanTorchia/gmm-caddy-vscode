# caddyfile-language-server

Language server for Caddyfiles, the same one that ships in the [Caddyfile extension for VS Code](https://github.com/JuanTorchia/gmm-caddy-vscode). It provides diagnostics, quick fixes, completion, hover docs from caddyserver.com, formatting, go to definition, document symbols, folding, and TLS and certificate checks. It does not need the `caddy` binary.

Requires Node.js 22 or newer.

```bash
npm install -g caddyfile-language-server
caddyfile-language-server --stdio
```

The server speaks LSP over stdin and stdout, so it is meant to be started by an editor. Setup for Neovim and Helix, the state of Zed support and the settings are in the [repository README](https://github.com/JuanTorchia/gmm-caddy-vscode#other-editors-neovim-helix-zed).

No telemetry and no network access.

[MIT](https://github.com/JuanTorchia/gmm-caddy-vscode/blob/main/LICENSE)
