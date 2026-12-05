import type { NextConfig } from "next";

const config: NextConfig = {
  // Keep Next from walking up into the bun monorepo for its workspace root.
  turbopack: { root: __dirname },
  outputFileTracingRoot: __dirname
};

export default config;
