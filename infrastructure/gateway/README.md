`cors.config` is passed to every Gateway with `--corsConfig` so the editor (http://localhost:5173) can call MCP
directly. Explicit origins only, MCP headers exposed, `allowCredentials=false`. CORS is not authentication.
