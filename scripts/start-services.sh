#!/usr/bin/env sh
# Host both demo modules with the real Graftcode Gateway (gg). Requires gg on PATH and,
# ideally, GC_PROJECT_KEY in the environment (stable URLs across restarts).
set -e
cd "$(dirname "$0")/.."
(cd services/typescript-transforms && npx tsc -p tsconfig.json)
gg --modules ./services/python-analytics/ --runtime python --port 8001 --httpPort 8101 --corsConfig infrastructure/gateway/cors.config &
gg ./services/typescript-transforms/package.json --port 8002 --httpPort 8102 --corsConfig infrastructure/gateway/cors.config &
echo "Python MCP  http://localhost:8101/mcp   Vision http://localhost:8001/GV"
echo "Node   MCP  http://localhost:8102/mcp   Vision http://localhost:8002/GV"
wait
