import asyncio
import hmac
import json
import time
from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from pydantic import ValidationError
from .. import metrics, timer
from ..ai.cnn_vision import VisionAnalyzer
from ..config import get_settings
from ..db import SessionLocal
from ..models import TelemetrySample, User
from ..schemas import ActivityIn, TimerAction
from ..security import local_user, user_from_token
from ..ws import manager
from .core import do_action, record_activity

router = APIRouter()
SAMPLE_EVERY = 15


async def authorize(ws: WebSocket) -> int | None:
    """Browsers always send Origin; checking it blocks cross-site WebSocket hijacking."""
    origin = ws.headers.get("origin")
    if origin and origin not in get_settings().origins:
        await ws.close(code=4403)
        return None
    try:
        async with SessionLocal() as db:
            # Token travels in the first subprotocol so it stays out of URLs and logs.
            offered = ws.headers.get("sec-websocket-protocol", "")
            token = offered.split(",")[1].strip() if "," in offered else None
            return (await user_from_token(db, token)).id
    except Exception:
        await ws.close(code=4401)
        return None


async def accept(ws: WebSocket, channel: str, user_id: int) -> None:
    sub = "bearer" if ws.headers.get("sec-websocket-protocol", "").startswith("bearer") else None
    await ws.accept(subprotocol=sub)
    manager.channels[(channel, user_id)].add(ws)


@router.websocket("/ws/telemetry")
async def telemetry(ws: WebSocket):
    user_id = await authorize(ws)
    if user_id is None:
        return
    await accept(ws, "telemetry", user_id)
    analyzer, last_sample, last_strain_push = VisionAnalyzer(), 0.0, 0.0
    try:
        while True:
            try:
                msg = json.loads(await ws.receive_text())
                kind = msg.get("type")
                if kind == "ping":
                    await ws.send_json({"type": "pong", "t": msg.get("t")})
                elif kind == "calibrate":
                    await ws.send_json({"type": "calibrated", "baseline": analyzer.calibrate()})
                elif kind == "sensitivity":
                    analyzer.sensitivity = max(0.0, min(1.0, float(msg["value"])))
                elif kind == "camera_off":
                    analyzer = VisionAnalyzer(analyzer.sensitivity)
                    async with SessionLocal() as db:
                        await timer.patch(db, user_id, away=False)
                elif kind == "action":
                    async with SessionLocal() as db:
                        try:
                            await do_action(db, await db.get(User, user_id), TimerAction(**msg.get("payload", {})))
                        except (ValueError, ValidationError) as exc:
                            await ws.send_json({"type": "error", "message": str(exc)})
                elif kind == "vision":
                    started = time.perf_counter()
                    async with SessionLocal() as db:
                        row = await timer.load(db, user_id)
                        state = {**timer.fresh_state(), **row.state}
                        result = analyzer.process(msg, continuous_s=state["continuous"])
                        metrics.VISION_LATENCY.observe(time.perf_counter() - started)
                        metrics.VISION_FPS.set(max(0.0, min(120.0, float(msg.get("fps", 0)))))
                        away = not result["present"]
                        now = time.monotonic()
                        changed = away != state["away"]
                        if changed or (result["face"] and now - last_strain_push > 2):
                            last_strain_push = now
                            await timer.patch(db, user_id, away=away, strain=result.get("strain", state["strain"]))
                        if result["face"] and now - last_sample >= SAMPLE_EVERY:
                            last_sample = now
                            db.add(TelemetrySample(user_id=user_id, continuous_seconds=state["continuous"], blink_bpm=result["blink_bpm"],
                                                   neck_pitch=result["neck_deg"], distance_cm=result["distance_cm"], strain=result["strain"]))
                            await db.commit()
                    await ws.send_json({"type": "vision_result", "result": result})
            except (ValueError, KeyError, TypeError, IndexError, AttributeError):
                await ws.send_json({"type": "error", "message": "Malformed message"})
    except WebSocketDisconnect:
        pass
    finally:
        manager.disconnect("telemetry", user_id, ws)
        try:
            async with SessionLocal() as db:
                await timer.patch(db, user_id, away=False)
        except Exception:
            pass


@router.websocket("/ws/alerts")
async def alerts(ws: WebSocket):
    user_id = await authorize(ws)
    if user_id is None:
        return
    await accept(ws, "alerts", user_id)
    try:
        while True:
            await ws.receive_text()
    except WebSocketDisconnect:
        manager.disconnect("alerts", user_id, ws)


@router.websocket("/ws/daemon")
async def daemon(ws: WebSocket):
    """The OS daemon authenticates with DAEMON_TOKEN and feeds one account."""
    token = ws.headers.get("x-daemon-token", "")
    s = get_settings()
    if ws.headers.get("origin") or not s.daemon_token or not hmac.compare_digest(token.encode(), s.daemon_token.encode()):
        await ws.close(code=4401)
        return
    async with SessionLocal() as db:
        if s.local_mode:
            user_id = (await local_user(db)).id
        else:
            from sqlalchemy import select
            email = ws.headers.get("x-daemon-user", "").lower()
            user = (await db.execute(select(User).where(User.email == email))).scalar_one_or_none()
            if not user:
                await ws.close(code=4401)
                return
            user_id = user.id
    await accept(ws, "daemon", user_id)
    manager.daemons.add(user_id)
    try:
        while True:
            try:
                body = ActivityIn.model_validate_json(await asyncio.wait_for(ws.receive_text(), 60))
            except ValidationError:
                continue
            async with SessionLocal() as db:
                await record_activity(db, user_id, body)
    except (WebSocketDisconnect, asyncio.TimeoutError):
        pass
    finally:
        manager.disconnect("daemon", user_id, ws)
        manager.daemons.discard(user_id)
