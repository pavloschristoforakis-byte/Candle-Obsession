#!/usr/bin/env bash
# Runs the whole site for development, in one terminal (macOS and Linux; dev.ps1 is the Windows version):
#   - the front end (ClientApp) rebuilds itself whenever you save a file in ClientApp/src
#   - the website restarts itself whenever C# or Razor files change
# Usage (from this folder):   ./dev.sh              -> http://localhost:5199
#                             ./dev.sh --port 5300
# Press Ctrl+C to stop both. After editing Data/products.json, stop and start again.
# If macOS says "permission denied", run it once as:  bash dev.sh
set -euo pipefail

PORT=5199
while [ $# -gt 0 ]; do
  case "$1" in
    -p|--port) PORT="${2:?--port needs a number}"; shift 2 ;;
    -h|--help) sed -n '2,8p' "$0"; exit 0 ;;
    *) echo "Unknown option: $1 (try --help)" >&2; exit 2 ;;
  esac
done

ROOT="$(cd "$(dirname "$0")" && pwd)"
CLIENT="$ROOT/ClientApp"

for tool in dotnet node npm; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    echo "'$tool' isn't installed (or isn't on your PATH). See README.md → Prerequisites." >&2
    exit 1
  fi
done

# A copy of the site left running from an earlier session keeps serving the old version. Stop it first.
if command -v pgrep >/dev/null 2>&1; then
  for pid in $(pgrep -f "$ROOT/bin/Debug/net10.0/Candle_Obsession" || true); do
    echo "Stopping a copy of the site left running earlier (process $pid)..."
    kill "$pid" 2>/dev/null || true
  done
fi

export ASPNETCORE_ENVIRONMENT=Development
# Local-only password so /admin works while developing. Never use this on the live site.
export Admin__Password="${Admin__Password:-local-dev-password-only}"

if [ ! -d "$CLIENT/node_modules" ]; then
  echo 'Installing front-end packages (first run only)...'
  npm ci --prefix "$CLIENT"
fi
echo 'Building the front end...'
npm run build --prefix "$CLIENT"

# Stops a process and everything it started (npm starts node, which runs vite).
kill_tree() {
  local child
  for child in $(pgrep -P "$1" 2>/dev/null || true); do kill_tree "$child"; done
  kill "$1" 2>/dev/null || true
}

# Front-end rebuild-on-save, in the background of this same window.
npm run watch --prefix "$CLIENT" &
WATCHER=$!
cleanup() {
  trap - EXIT INT TERM
  kill_tree "$WATCHER"
}
trap cleanup EXIT
trap 'cleanup; exit 130' INT TERM

echo
echo "Site: http://localhost:$PORT   Admin: http://localhost:$PORT/admin (password: $Admin__Password)"
echo 'Press Ctrl+C to stop.'
echo
dotnet watch run --project "$ROOT/Candle_Obsession.csproj" --no-launch-profile --urls "http://localhost:$PORT"
