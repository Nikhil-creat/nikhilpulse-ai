#!/usr/bin/env python3
"""Minimal MCP server (stdio, JSON-RPC 2.0) exposing NikhilPulse to MCP-capable assistants.

Env: NIKHILPULSE_API (default http://127.0.0.1:8000), NIKHILPULSE_TOKEN (only when LOCAL_MODE=false).
Standard library only.
"""
import json
import os
import sys
import urllib.request

API = os.getenv("NIKHILPULSE_API", "http://127.0.0.1:8000")
TOOLS = {
    "get_timer": ("Current screen-on timer and strain index.", "GET", "/api/timer", {}),
    "get_today": ("Today's screen time, breaks, compliance and score.", "GET", "/api/analytics", {}),
    "get_insights": ("Strain forecast, anomalies and achievements.", "GET", "/api/insights", {}),
    "take_break": ("Start a 20-20-20 break now.", "POST", "/api/timer", {"action": "break_now"}),
    "start_sprint": ("Start a focus sprint.", "POST", "/api/timer", {"action": "start"}),
}


def call_api(method: str, path: str, body: dict) -> dict:
    headers = {"Content-Type": "application/json"}
    if token := os.getenv("NIKHILPULSE_TOKEN"):
        headers["Authorization"] = f"Bearer {token}"
    request = urllib.request.Request(API + path, data=json.dumps(body).encode() if body else None, headers=headers, method=method)
    with urllib.request.urlopen(request, timeout=10) as response:
        return json.load(response)


def handle(msg: dict) -> dict | None:
    method, rid = msg.get("method"), msg.get("id")
    if rid is None:  # notification
        return None
    if method == "initialize":
        version = msg.get("params", {}).get("protocolVersion", "2025-06-18")
        result = {"protocolVersion": version, "capabilities": {"tools": {}}, "serverInfo": {"name": "nikhilpulse", "version": "4.0.0"}}
    elif method == "tools/list":
        result = {"tools": [{"name": n, "description": t[0], "inputSchema": {"type": "object", "properties": {}}} for n, t in TOOLS.items()]}
    elif method == "tools/call":
        name = msg.get("params", {}).get("name")
        if name not in TOOLS:
            return {"jsonrpc": "2.0", "id": rid, "error": {"code": -32602, "message": "Unknown tool"}}
        _, verb, path, body = TOOLS[name]
        try:
            data = call_api(verb, path, body)
            if name == "get_today":
                data = data["today"]
            result = {"content": [{"type": "text", "text": json.dumps(data)}], "isError": False}
        except Exception as exc:
            result = {"content": [{"type": "text", "text": f"NikhilPulse API error: {exc}"}], "isError": True}
    elif method == "ping":
        result = {}
    else:
        return {"jsonrpc": "2.0", "id": rid, "error": {"code": -32601, "message": "Method not found"}}
    return {"jsonrpc": "2.0", "id": rid, "result": result}


def main() -> None:
    for line in sys.stdin:
        try:
            reply = handle(json.loads(line))
        except (ValueError, AttributeError):
            reply = {"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "Parse error"}}
        if reply:
            print(json.dumps(reply), flush=True)


if __name__ == "__main__":
    main()
