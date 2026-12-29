#!/usr/bin/env bash
# Checks the corpus against a real Caddy with Docker (caddy:2.11.9 image):
#   - every test/fixtures/valid/**/*Caddyfile must pass `caddy adapt`
#   - every test/fixtures/rejected/*.Caddyfile must fail `caddy adapt`
#   - every test/fixtures/bad-gateway/*.Caddyfile must pass `caddy adapt` and answer 502 because the upstream is not a network address
#   - test/fixtures/caddy-fmt must hold what `caddy fmt` writes for the corpus files it changes
#     without adding or removing lines (refresh it with --write)
# Usage: scripts/check-with-caddy.sh [--write]
set -euo pipefail
cd "$(dirname "$0")/.."
FIXTURES="$PWD/test/fixtures"
IMAGE="${CADDY_IMAGE:-caddy:2.11.9}"
WRITE="${1:-}"

docker run --rm --network none -v "$FIXTURES:/fixtures" -w /fixtures -e WRITE="$WRITE" "$IMAGE" sh -eu -c '
  caddy version
  status=0
  for f in $(find valid -name "*Caddyfile" | sort); do
    if ! caddy adapt --config "$f" --adapter caddyfile >/dev/null 2>/tmp/err; then
      echo "adapt failed: $f"; grep -o "\"msg\":\"[^\"]*\"" /tmp/err | tail -1; status=1
    fi
  done
  for f in rejected/*.Caddyfile; do
    if caddy adapt --config "$f" --adapter caddyfile >/dev/null 2>&1; then echo "adapt accepts: $f"; status=1; fi
  done
  for f in bad-gateway/*.Caddyfile; do
    caddy run --config "$f" --adapter caddyfile 2>/tmp/log & pid=$!
    for _ in 1 2 3 4 5 6 7 8 9 10; do
      answer=$(wget -qO- http://127.0.0.1:8080/ 2>&1 || true)
      case "$answer" in *"onnection refused"*) sleep 0.3 ;; *) break ;; esac
    done
    kill "$pid"; wait "$pid" || true
    case "$answer" in *" 502 "*) grep -q "unknown network" /tmp/log && continue ;; esac
    echo "not a 502 for an unknown network: $f: $answer"; status=1
  done
  for f in $(find valid plugins -name "*Caddyfile" | sort); do
    [ "$f" = plugins/caddy-website-demo.Caddyfile ] && continue # caddy fmt mangles its backtick tokens
    caddy fmt "$f" > /tmp/fmt 2>/dev/null || true
    if cmp -s "$f" /tmp/fmt || [ "$(wc -l < "$f")" != "$(wc -l < /tmp/fmt)" ]; then
      if [ -e "caddy-fmt/$f" ] && [ -z "$WRITE" ]; then echo "stale: caddy-fmt/$f"; status=1; fi
      continue
    fi
    if [ -n "$WRITE" ]; then mkdir -p "caddy-fmt/$(dirname "$f")"; cp /tmp/fmt "caddy-fmt/$f";
    elif ! cmp -s /tmp/fmt "caddy-fmt/$f"; then echo "caddy fmt differs: $f"; status=1; fi
  done
  exit $status
'
echo "Caddy accepts and rejects the expected Caddyfiles, and test/fixtures/caddy-fmt matches caddy fmt."
