import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { host: "127.0.0.1", port: 5173, strictPort: true },
  // Only POLYMUSE_PUBLIC_* reaches the browser. Secrets (project keys, AI keys) never do.
  envPrefix: "POLYMUSE_PUBLIC_"
});
