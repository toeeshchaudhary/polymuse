#!/usr/bin/env sh
set -e
cd "$(dirname "$0")/.."
bun install
bun run --filter polymuse-transformations build
bun run test
echo "Next: start gateways (scripts/start-services.sh, or 'bun dev:shims' without gg), then 'bun host' and 'bun dev'."
