# python-analytics

Plain Python business logic (`analytics.py`, class `Analytics`, static methods with type hints).
No web framework. Graftcode Gateway exposes it:

```bash
gg --modules ./services/python-analytics/ --runtime python --port 8001 --httpPort 8101 --corsConfig infrastructure/gateway/cors.config
```

MCP: http://localhost:8101/mcp · Vision: http://localhost:8001/GV
