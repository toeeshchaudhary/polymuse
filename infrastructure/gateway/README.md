`cors.config` is passed to every Gateway with `--corsConfig` so the editor (http://localhost:5173) can call MCP
directly. Explicit origins only, MCP headers exposed, `allowCredentials=false`. CORS is not authentication.

For how a plain method becomes a node through these Gateways, see
[`docs/CREATING-NODES.md`](../../docs/CREATING-NODES.md).
