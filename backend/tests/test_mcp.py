import importlib.util
from pathlib import Path

spec = importlib.util.spec_from_file_location("np_mcp", Path(__file__).parents[2] / "mcp" / "nikhilpulse_mcp.py")
mcp = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mcp)


def test_mcp_protocol(monkeypatch):
    init = mcp.handle({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}})
    assert init["result"]["serverInfo"]["name"] == "nikhilpulse"
    assert len(mcp.handle({"id": 2, "method": "tools/list"})["result"]["tools"]) == 5
    monkeypatch.setattr(mcp, "call_api", lambda *a: {"today": {"minutes": 1}})
    out = mcp.handle({"id": 3, "method": "tools/call", "params": {"name": "get_today"}})
    assert '"minutes": 1' in out["result"]["content"][0]["text"]
    assert mcp.handle({"method": "notifications/initialized"}) is None
    assert "error" in mcp.handle({"id": 4, "method": "nope"})
