import json
from datetime import timedelta
from types import SimpleNamespace
import pytest
from app.ai import agent_orchestrator as agent
from app.ai.blink_cnn import blink_probability, session
from app.ai.forecast import forecast
from app.insights import anomalies
from app.models import utcnow


def test_blink_cnn_separates_blink_from_squint():
    assert session() is not None
    open_eyes = [0.3] * 16
    blink = [0.3] * 7 + [0.08, 0.07] + [0.3] * 7
    squint = [0.3] * 4 + [0.15] * 12
    assert blink_probability(blink) > 0.8
    assert blink_probability(open_eyes) < 0.2
    assert blink_probability(squint) < 0.4


def test_forecast_baseline_then_model():
    assert forecast([], 20)["model"] == "baseline"
    start = utcnow()
    samples = [SimpleNamespace(at=start + timedelta(minutes=i), strain=10 + (i % 40) * 2, continuous_seconds=(i % 40) * 60,
                               blink_bpm=15, neck_pitch=5) for i in range(400)]
    out = forecast(samples, 50)
    assert out["model"] == "ridge" and out["mae"] < out["persistence_mae"] and out["predicted"] is not None
    for s in samples:
        s.at -= timedelta(days=2)
    assert forecast(samples, 50)["predicted"] is None


def test_anomaly_detection():
    days = [{"date": str(i), "active": True, "minutes": 200 + i % 3, "strain": 30 + i % 2} for i in range(10)]
    days[-1]["minutes"] = 900
    assert anomalies(days)[0]["metric"] == "screen time"


@pytest.mark.parametrize("first_fails", [False, True])
def test_agent_tool_loop_and_failover(monkeypatch, first_fails):
    """Exercises the real planner loop against a scripted model."""
    import asyncio
    replies = [{"content": None, "tool_calls": [{"id": "1", "function": {"name": "generate_custom_eye_routine", "arguments": '{"strain_type":"neck"}'}}]},
               {"content": "Done."}]

    async def fake_discover(provider, key):
        if first_fails and provider == "groq":
            raise RuntimeError("down")
        return ["openai/gpt-oss-120b", "gemini-3.8-flash"]

    async def fake_chat(provider, key, model, messages, tools):
        return replies.pop(0)

    monkeypatch.setattr(agent, "discover", fake_discover)
    monkeypatch.setattr(agent, "chat_completion", fake_chat)
    keys = {p: {"key": "k", "model": "", "pinned": False} for p in ("groq", "gemini")}
    seen = []
    out = asyncio.run(agent.run_agent("stretch", {}, [], keys, [], seen.append))
    assert out["answer"] == "Done." and out["effects"][0]["effect"] == "routine" and seen == out["trace"]
    assert out["engine"].startswith("gemini" if first_fails else "groq")


def test_stream_demo_insights(client):
    client.delete("/api/data")
    with client.stream("POST", "/api/coach/stream", json={"message": "optimize my schedule"}) as r:
        events = [json.loads(line) for line in r.iter_lines() if line]
    assert events[0]["type"] == "step" and events[-1]["type"] == "final"
    assert any(e["effect"] == "proposal" for e in events[-1]["effects"])
    assert client.post("/api/demo/seed").status_code == 200
    assert client.post("/api/demo/seed").status_code == 409
    insights = client.get("/api/insights").json()
    assert insights["demo"] and insights["forecast"]["model"] == "ridge"
    assert any(a["earned"] for a in insights["achievements"])
    assert client.get("/api/audit").json()
    client.delete("/api/data")
    assert client.get("/api/analytics").json()["demo"] is False
