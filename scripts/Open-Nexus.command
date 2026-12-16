#!/bin/zsh
set -eu
cd "$(dirname "$0")/.."
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
club="http://127.0.0.1:3100/"
ready() {
  curl -fs --max-time 2 "$club" | grep -q 'Try the test club'
}
if ready; then
  open "$club"
  exit 0
fi
if ! supabase status -o json >/dev/null 2>&1; then
  echo "Start Docker Desktop and the existing local Nexus Supabase stack first."
  exit 1
fi
echo "Building the local test club. Leave this window open while testing."
(
  for attempt in {1..120}; do
    if ready; then open "$club"; exit 0; fi
    sleep 1
  done
) &
watcher=$!
trap 'kill "$watcher" 2>/dev/null || true' EXIT
npm run preview:lab
