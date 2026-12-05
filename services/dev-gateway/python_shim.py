"""DEV STAND-IN for Graftcode Gateway (Python). NOT part of the Graftcode path.

Use it only when `gg` is not installed (CI, quick UI work). Like Gateway, it reflects
public static methods of the module's classes into MCP tools (Streamable HTTP at /mcp),
so the module itself stays plain business logic. It never hand-writes a per-function
endpoint.

It mirrors Gateway 1.5's observed schemas: `int` -> integer, `float` -> number,
`bool` -> boolean, everything else -> ["string","integer","number"], so Polymuse
exercises the same JSON-text wire convention for collections as with the real `gg`.

    uv run --with "mcp<2" --with uvicorn python services/dev-gateway/python_shim.py \
        --module services/python-analytics/analytics.py --port 8101

With the real Gateway instead:  gg --modules ./services/python-analytics/
"""

from __future__ import annotations

import argparse
import importlib.util
import inspect
import os
import sys
import typing


def load_module(path: str):
    path = os.path.abspath(path)
    sys.path.insert(0, os.path.dirname(path))
    spec = importlib.util.spec_from_file_location(os.path.splitext(os.path.basename(path))[0], path)
    if spec is None or spec.loader is None:
        raise SystemExit(f"cannot load {path}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def static_methods(module):
    for cls_name, cls in inspect.getmembers(module, inspect.isclass):
        if cls.__module__ != module.__name__ or cls_name.startswith("_"):
            continue
        for name, raw in cls.__dict__.items():
            if name.startswith("_") or not isinstance(raw, staticmethod):
                continue
            yield cls_name, name, raw.__func__


GG_UNKNOWN = {"type": ["string", "integer", "number"]}


def gg_schema(hint) -> dict:
    """Gateway 1.5 schema for a Python annotation (as observed via tools/list)."""
    if hint is bool:
        return {"type": "boolean"}
    if hint is int:
        return {"type": "integer"}
    if hint is float:
        return {"type": "number"}
    return dict(GG_UNKNOWN)


def gg_input_schema(fn) -> dict:
    hints = typing.get_type_hints(fn)
    sig = inspect.signature(fn)
    props = {name: gg_schema(hints.get(name)) for name in sig.parameters}
    required = [n for n, p in sig.parameters.items() if p.default is inspect.Parameter.empty]
    return {"type": "object", "properties": props, "required": required}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--module", required=True)
    ap.add_argument("--port", type=int, default=8101)
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--cors", default="http://localhost:5173,http://127.0.0.1:5173")
    args = ap.parse_args()

    from mcp.server.fastmcp import FastMCP
    from starlette.middleware.cors import CORSMiddleware
    import uvicorn

    module = load_module(args.module)
    server = FastMCP("polymuse-dev-python", stateless_http=True, json_response=True)
    count = 0
    for cls_name, name, fn in static_methods(module):
        server.add_tool(fn, name=name, description=inspect.getdoc(fn) or f"{cls_name}.{name}")
        # Advertise Gateway-style schemas; FastMCP still validates calls against the signature.
        tool = server._tool_manager.get_tool(name)
        tool.parameters = gg_input_schema(fn)
        ret = typing.get_type_hints(fn).get("return")
        tool.__dict__["output_schema"] = {"type": "object", "properties": {"result": gg_schema(ret)}, "required": ["result"]}
        count += 1
        print(f"  tool  {cls_name}.{name}{inspect.signature(fn)}", flush=True)

    app = server.streamable_http_app()
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[o.strip() for o in args.cors.split(",") if o.strip()],
        allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
        allow_headers=["content-type", "authorization", "mcp-protocol-version", "mcp-session-id", "last-event-id"],
        expose_headers=["Mcp-Session-Id", "MCP-Protocol-Version"],
        allow_credentials=False,
    )
    print(f"[dev-gateway:python] {count} tools  ->  http://{args.host}:{args.port}/mcp  (DEV STAND-IN, not Graftcode)", flush=True)
    uvicorn.run(app, host=args.host, port=args.port, log_level="warning")


if __name__ == "__main__":
    main()
