import { defineConfig } from "@playwright/test";

// Starts the DEV STAND-IN gateways (or reuses real `gg` gateways already on these ports),
// the execution host and the editor, then drives the UI.
export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  use: { baseURL: "http://127.0.0.1:5173", viewport: { width: 1600, height: 950 } },
  webServer: [
    {
      command: 'uv run --no-project --with "mcp<2" --with uvicorn python services/dev-gateway/python_shim.py --module services/python-analytics/analytics.py --port 8101',
      port: 8101,
      reuseExistingServer: true,
      timeout: 120_000
    },
    { command: "bun x tsx services/dev-gateway/ts_shim.ts --package services/typescript-transforms --port 8102", port: 8102, reuseExistingServer: true },
    { command: "bun run --filter @polymuse/execution-host start:dev", port: 7077, reuseExistingServer: true },
    { command: "bun run --filter @polymuse/editor dev", port: 5173, reuseExistingServer: true }
  ]
});
