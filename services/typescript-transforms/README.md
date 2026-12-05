# typescript-transforms

Plain TypeScript business logic (`src/transformations.ts`, class `Transformations`, static methods),
compiled to CommonJS in `dist/` (Gateway hosts Node modules via package.json; build TS first).

```bash
pnpm --filter polymuse-transformations build
gg ./services/typescript-transforms/package.json --port 8002 --httpPort 8102 --corsConfig infrastructure/gateway/cors.config
```

MCP: http://localhost:8102/mcp · Graft WS: ws://localhost:8002/ws · Vision: http://localhost:8002/GV
