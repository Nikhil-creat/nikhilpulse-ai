import pytest
from starlette.websockets import WebSocketDisconnect


def test_health_rules_and_validation(client):
    assert client.get("/api/health").json()["db"] == "healthy"
    rules = client.get("/api/rules").json()
    assert rules["work_minutes"] == 45
    assert client.put("/api/rules", json={**rules, "work_minutes": 30, "enforcement_tier": 3}).status_code == 200
    assert client.put("/api/rules", json={**rules, "work_minutes": 500}).status_code == 422
    assert client.put("/api/rules", json={**rules, "smart_light_webhook": "file:///etc/passwd"}).status_code == 422


def test_break_flow_with_friction(client):
    assert client.post("/api/timer", json={"action": "start"}).json()["running"]
    state = client.post("/api/timer", json={"action": "break_now"}).json()
    assert state["on_break"]
    assert client.post("/api/timer", json={"action": "complete_break"}).status_code == 409
    assert client.post("/api/timer", json={"action": "snooze", "reason": "no"}).status_code == 409
    done = client.post("/api/timer", json={"action": "snooze", "puzzle_answer": state["puzzle"]}).json()
    assert done["snoozes"] == 1 and not done["on_break"]
    assert client.get("/api/analytics").json()["today"]["snoozed"] == 1


def test_coach_offline_and_exports(client):
    out = client.post("/api/coach/chat", json={"message": "Prescribe a 2-min desk stretch for my neck"}).json()
    assert out["engine"].startswith("Offline") and out["effects"][0]["effect"] == "routine"
    assert out["citations"]
    assert client.get("/api/export/csv").text.startswith("timestamp_utc")
    assert client.get("/api/export/pdf").content.startswith(b"%PDF")
    assert "sot_sessions" in client.get("/api/export/json").json()


def test_keys_are_encrypted_and_never_returned(client):
    assert client.put("/api/keys", json={"provider": "groq", "api_key": "gsk_secret_value"}).status_code == 200
    body = client.get("/api/keys").text
    assert "gsk_secret_value" not in body and '"groq"' in body
    client.delete("/api/keys/groq")


def test_websockets_and_daemon(client):
    with client.websocket_connect("/ws/telemetry") as ws:
        ws.send_json({"type": "ping", "t": 5})
        msg = ws.receive_json()
        while msg["type"] != "pong":
            msg = ws.receive_json()
        assert msg["t"] == 5
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect("/ws/telemetry", headers={"origin": "http://evil.test"}) as ws:
            ws.receive_json()
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect("/ws/daemon", headers={"x-daemon-token": "wrong"}) as ws:
            ws.receive_json()
    with client.websocket_connect("/ws/daemon", headers={"x-daemon-token": "test-token"}) as ws:
        ws.send_json({"app": "Code", "title": "main.py", "seconds": 5})


def test_team_and_purge(client):
    client.put("/api/team/profile", json={"share_with_team": True, "display_name": "Nik"})
    assert client.get("/api/team").json()["members"][0]["name"] == "Nik"
    assert client.delete("/api/data").json()["purged"]
    assert client.get("/api/analytics").json()["today"]["snoozed"] == 0


def test_untrusted_host_rejected(client):
    assert client.get("/api/health", headers={"host": "attacker.test"}).status_code == 400


def test_vision_over_websocket(client):
    from tests.test_units import face
    with client.websocket_connect("/ws/telemetry") as ws:
        ws.send_json({"type": "vision", "fps": 10, **face()})
        msg = ws.receive_json()
        while msg["type"] != "vision_result":
            msg = ws.receive_json()
        assert msg["result"]["face"] and msg["result"]["distance_cm"]
        ws.send_json({"type": "vision", "landmarks": {"1": "bad"}})
        assert ws.receive_json()["type"] in ("error", "vision_result", "timer")
