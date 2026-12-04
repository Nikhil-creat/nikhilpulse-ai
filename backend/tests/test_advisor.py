from types import SimpleNamespace
from app.ai.advisor import adaptive_interval
from app.ai.agent_orchestrator import parse_protocol


def test_adaptive_interval_finds_crossing():
    assert adaptive_interval([], 45)["ready"] is False
    samples = [SimpleNamespace(continuous_seconds=m * 60, strain=10 + m) for m in range(60) for _ in range(2)]
    assert adaptive_interval(samples, 45)["work_minutes"] == 30


def test_plain_language_timings():
    assert parse_protocol("use 30 minute work and 40 second breaks") == {"work_minutes": 30, "micro_break_seconds": 40}
    assert parse_protocol("how are my eyes") == {}


def test_briefing_and_advisor_routes(client):
    out = client.post("/api/briefing").json()
    assert out["engine"].startswith("Offline") and out["briefing"]
    assert "ready" in client.get("/api/advisor").json()
    chat = client.post("/api/coach/chat", json={"message": "set 25 minute focus and 45 second breaks"}).json()
    proposal = next(e for e in chat["effects"] if e["effect"] == "proposal")
    assert (proposal["work_minutes"], proposal["micro_break_seconds"]) == (25, 45)
