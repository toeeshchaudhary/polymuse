# typescript-transforms

Plain TypeScript business logic (`src/transformations.ts`, class `Transformations`, static methods),
compiled to CommonJS in `dist/` (Gateway hosts Node modules via package.json; build TS first).

```bash
bun run --filter polymuse-transformations build
gg ./services/typescript-transforms/package.json --port 8002 --httpPort 8102 --corsConfig infrastructure/gateway/cors.config
```

MCP: http://localhost:8102/mcp · Graft WS: ws://localhost:8002/ws · Vision: http://localhost:8002/GV

## Adding a node

Add a public static method to `Transformations`, save, rebuild this module and restart the Gateway.
The method appears as a node; there is no registration step. Polymuse generates the `.d.ts` that
Graftcode needs for Node discovery.

MCP carries scalars only in Graftcode 1.5, so collections cross as JSON text:

```ts
  /** values arrives as a JSON array string; the result is also JSON text. */
  static doubleAll(values: string): string {
    const items: number[] = typeof values === "string" ? JSON.parse(values) : values;
    return JSON.stringify(items.map((v) => Number(v) * 2));
  }
```

Gateway's embedded Node has no `Intl`; format numbers by hand. See
`docs/CREATING-NODES.md` and `docs/GRAFTCODE.md`.
