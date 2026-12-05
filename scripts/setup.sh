#!/usr/bin/env sh
set -e
cd "$(dirname "$0")/.."
pnpm install
pnpm --filter polymuse-transformations build
pnpm test
echo "Next: start gateways (scripts/start-services.sh, or 'pnpm dev:shims' without gg), then 'pnpm host' and 'pnpm dev'."
