#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
trap 'echo "verify: RED. The failing check is printed above. Fix the code, never the check." >&2' ERR
bun install --frozen-lockfile --offline || { echo "verify: the offline install failed; run .agents/setup once online" >&2; exit 1; }
node scripts/rules.mjs
git ls-files -co --exclude-standard -- '*.js' '*.mjs' | while read -r file; do
  if [ -f "$file" ]; then
    node --check "$file" || { echo "verify: $file does not parse" >&2; exit 1; }
  fi
done
node -e 'JSON.parse(require("node:fs").readFileSync("manifest.json", "utf8"))'
bun run test
echo "verify: green"
