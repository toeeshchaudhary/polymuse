# python-analytics

Plain Python business logic (`analytics.py`, class `Analytics`, static methods with type hints).
No web framework. Graftcode Gateway exposes it:

```bash
gg --modules ./services/python-analytics/ --runtime python --port 8001 --httpPort 8101 --corsConfig infrastructure/gateway/cors.config
```

MCP: http://localhost:8101/mcp · Vision: http://localhost:8001/GV

## Adding a node

Add a public `@staticmethod` to `Analytics`, type every parameter, save, restart this Gateway and
refresh the Python service in Polymuse. The method appears as a node; there is no registration step.

MCP carries scalars only in Graftcode 1.5, so collections cross as JSON text:

```python
import json

    @staticmethod
    def calculate_median(numbers: str) -> float:
        """Median of the values. `numbers` arrives as a JSON array string."""
        xs = sorted(json.loads(numbers) if isinstance(numbers, str) else numbers)
        mid = len(xs) // 2
        return xs[mid] if len(xs) % 2 else (xs[mid - 1] + xs[mid]) / 2

    @staticmethod
    def double_all(numbers: str) -> str:
        xs = json.loads(numbers) if isinstance(numbers, str) else numbers
        return json.dumps([float(x) * 2 for x in xs])
```

`str` parameters and returns are the wire format, not the canvas type: Polymuse encodes arrays and
decodes the JSON text on the way back. See `docs/CREATING-NODES.md` and `docs/GRAFTCODE.md`.
