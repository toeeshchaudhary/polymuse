/**
 * Starts the DEV STAND-IN MCP hosts (only for machines without Graftcode Gateway).
 * Same ports as scripts/start-services.*, so the editor and examples work unchanged.
 *
 *   pnpm dev:shims
 */
import { spawn } from "node:child_process";

const procs = [
  {
    name: "python",
    cmd: "uv",
    args: ["run", "--no-project", "--with", "mcp<2", "--with", "uvicorn", "python", "services/dev-gateway/python_shim.py", "--module", "services/python-analytics/analytics.py", "--port", "8101"]
  },
  { name: "node", cmd: "pnpm", args: ["exec", "tsx", "services/dev-gateway/ts_shim.ts", "--package", "services/typescript-transforms", "--port", "8102"] }
];

console.log("⚠  DEV STAND-INS: these are not Graftcode. Use scripts/start-services.* when gg is installed.\n");
const children = procs.map((p) => {
  const child = spawn(p.cmd, p.args, { stdio: ["ignore", "pipe", "pipe"], shell: process.platform === "win32" });
  const tag = `[${p.name}] `;
  child.stdout.on("data", (d) => process.stdout.write(String(d).replace(/^(?=.)/gm, tag)));
  child.stderr.on("data", (d) => process.stderr.write(String(d).replace(/^(?=.)/gm, tag)));
  child.on("exit", (code) => console.log(`${tag}exited (${code})`));
  return child;
});
const stop = () => {
  children.forEach((c) => c.kill());
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
