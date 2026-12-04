import asyncio
import json
import logging
from datetime import timedelta
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import StreamingResponse
from sqlalchemy import delete, select, text
from sqlalchemy.ext.asyncio import AsyncSession
from .. import demo, insights, timer
from ..ai.forecast import forecast
from ..ai import advisor
from ..ai.agent_orchestrator import choose_model, complete_text, discover, run_agent
from ..ai.rag_engine import rag, sanitize
from ..analytics import collect
from ..config import get_settings
from ..db import SessionLocal, get_db
from ..models import (ApiKey, AppActivity, AuditLog, BreakEvent, ErgoRule, SOTSession, TelemetrySample, TimerState, User, utcnow)
from ..reports import csv_dump, pdf_report
from ..schemas import ActivityIn, ChatIn, KeyIn, Rules, TeamIn, TimerAction
from ..security import current_user, encrypt, limiter
from ..services import apply_effects, classify, dispatch_webhook, llm_keys
from ..ws import manager

router = APIRouter(prefix="/api")
DATA_MODELS = (SOTSession, BreakEvent, TelemetrySample, AppActivity, AuditLog, TimerState)


@router.get("/health", tags=["system"])
async def health(db: AsyncSession = Depends(get_db)):
    status = {"api": "healthy", "db": "down", "redis": "disabled", "celery": "disabled", "rag": rag.backend}
    try:
        await db.execute(text("SELECT 1"))
        status["db"] = "healthy"
    except Exception:
        pass
    url = get_settings().redis_url
    if url:
        import redis.asyncio as aioredis
        client = aioredis.from_url(url, socket_connect_timeout=1, socket_timeout=1)
        try:
            await client.ping()
            status["redis"] = "healthy"
            status["celery"] = "active" if await client.get("np:beat") else "down"
        except Exception:
            status.update(redis="down", celery="down")
        finally:
            await client.aclose()
    return status


@router.get("/rules", response_model=Rules, tags=["rules"])
async def read_rules(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    return await timer.get_rules(db, user.id)


@router.put("/rules", response_model=Rules, tags=["rules"])
async def save_rules(body: Rules, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    row = (await db.execute(select(ErgoRule).where(ErgoRule.user_id == user.id))).scalar_one_or_none()
    if row:
        row.config = body.model_dump()
    else:
        db.add(ErgoRule(user_id=user.id, config=body.model_dump()))
    db.add(AuditLog(user_id=user.id, action="rules:saved", detail={"mode": body.session_mode}))
    await db.commit()
    await manager.send("telemetry", user.id, {"type": "rules", "rules": body.model_dump()})
    return body


async def do_action(db: AsyncSession, user: User, body: TimerAction) -> dict:
    state = await timer.act(db, user, body.action, body.reason, body.puzzle_answer)
    rules = await timer.get_rules(db, user.id)
    if body.action in ("start", "pause"):
        dispatch_webhook(rules.status_webhook, {"content": f"NikhilPulse: focus sprint {body.action}ed",
                                               "text": f"NikhilPulse: focus sprint {body.action}ed"})
    await manager.send("telemetry", user.id, {"type": "timer", "timer": state})
    if state["on_break"] and body.action == "break_now":
        await manager.send("alerts", user.id, {"type": "break_due", "timer": state})
    return state


@router.get("/timer", tags=["timer"])
async def read_timer(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    state, _ = await timer.tick(db, user.id)
    return state


@router.post("/timer", tags=["timer"])
async def timer_action(body: TimerAction, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    try:
        return await do_action(db, user, body)
    except ValueError as exc:
        raise HTTPException(409, str(exc)) from exc


async def record_activity(db: AsyncSession, user_id: int, body: ActivityIn) -> None:
    category = classify(body.app, body.title)
    last = (await db.execute(select(AppActivity).where(AppActivity.user_id == user_id).order_by(AppActivity.id.desc()).limit(1))).scalar_one_or_none()
    if body.idle_seconds < 60:
        if last and last.app == body.app and last.title == body.title:
            last.seconds += body.seconds
            last.at = utcnow()
        else:
            db.add(AppActivity(user_id=user_id, app=body.app, title=body.title, category=category, seconds=body.seconds))
    rules = await timer.get_rules(db, user_id)
    watching = body.fullscreen_media and rules.pause_on_fullscreen
    await db.commit()
    await timer.patch(db, user_id, idle=body.idle_seconds >= 120 or watching)


@router.post("/activity", tags=["activity"])
async def activity(body: ActivityIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    await record_activity(db, user.id, body)
    return {"category": classify(body.app, body.title)}


@router.get("/analytics", tags=["analytics"])
async def analytics(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    return await collect(db, user)


async def samples_for(db: AsyncSession, user_id: int):
    q = select(TelemetrySample).where(TelemetrySample.user_id == user_id).order_by(TelemetrySample.at)
    return (await db.execute(q)).scalars().all()


@router.get("/export/csv", tags=["export"])
async def export_csv(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    return Response(csv_dump(await samples_for(db, user.id)), media_type="text/csv",
                    headers={"Content-Disposition": "attachment; filename=nikhilpulse_telemetry.csv"})


@router.get("/export/pdf", tags=["export"])
async def export_pdf(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    pdf = pdf_report(user.display_name, await collect(db, user))
    return Response(pdf, media_type="application/pdf",
                    headers={"Content-Disposition": "attachment; filename=nikhilpulse_report.pdf"})


@router.get("/export/json", tags=["export"])
async def export_json(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    dump = {"user": {"email": user.email, "display_name": user.display_name, "xp": user.xp},
            "rules": (await timer.get_rules(db, user.id)).model_dump()}
    for model in DATA_MODELS:
        rows = (await db.execute(select(model).where(model.user_id == user.id))).scalars().all()
        dump[model.__tablename__] = [{c.name: getattr(r, c.name) for c in model.__table__.columns} for r in rows]
    return Response(json.dumps(dump, default=str, indent=2), media_type="application/json",
                    headers={"Content-Disposition": "attachment; filename=nikhilpulse_data.json"})


@router.delete("/data", tags=["export"])
async def purge(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    for model in DATA_MODELS:
        await db.execute(delete(model).where(model.user_id == user.id))
    user = await db.merge(user)
    user.xp = 0
    await db.commit()
    await asyncio.to_thread(rag.forget_user, user.id)
    return {"purged": True}


@router.get("/keys", tags=["keys"])
async def list_keys(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(ApiKey).where(ApiKey.user_id == user.id))).scalars().all()
    stored = {r.provider: {"saved": True, "model": r.model, "pinned": r.pinned} for r in rows}
    available = await llm_keys(db, user)
    engine = "Offline • rules"
    for p in sorted(available, key=lambda p: (not available[p]["pinned"], p != "groq")):
        engine = f"{'Groq' if p == 'groq' else 'Gemini'} • {available[p]['model'] or 'auto'}"
        break
    return {"stored": stored, "configured": sorted(available), "engine": engine}


@router.post("/keys/test", tags=["keys"])
@limiter.limit("10/minute")
async def test_key(request: Request, body: KeyIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    key = body.api_key or (await llm_keys(db, user)).get(body.provider, {}).get("key")
    if not key:
        raise HTTPException(400, "Enter an API key first")
    try:
        models = await discover(body.provider, key)
    except Exception as exc:
        raise HTTPException(502, f"{body.provider} rejected the request ({type(exc).__name__})") from exc
    return {"models": models, "recommended": choose_model(body.provider, models)}


@router.put("/keys", tags=["keys"])
@limiter.limit("10/minute")
async def save_key(request: Request, body: KeyIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    row = (await db.execute(select(ApiKey).where(ApiKey.user_id == user.id, ApiKey.provider == body.provider))).scalar_one_or_none()
    if not row and not body.api_key:
        raise HTTPException(400, "Enter an API key first")
    if not row:
        row = ApiKey(user_id=user.id, provider=body.provider, encrypted="")
        db.add(row)
    if body.api_key:
        row.encrypted = encrypt(body.api_key)
    row.model, row.pinned = body.model, body.pinned
    await db.commit()
    return {"saved": True}


@router.delete("/keys/{provider}", tags=["keys"])
async def delete_key(provider: str, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    await db.execute(delete(ApiKey).where(ApiKey.user_id == user.id, ApiKey.provider == provider))
    await db.commit()
    return {"deleted": True}


async def observe(db: AsyncSession, user: User) -> dict:
    state, _ = await timer.tick(db, user.id)
    data = await collect(db, user)
    recent = data["apps"][:5]
    high = sum(a["category"] == "High Cognitive Load" for a in recent)
    return {
        "today_minutes": data["today"]["minutes"], "compliance": data["today"]["compliance"],
        "strain": state["strain"], "snoozes": state["snoozes"], "continuous_minutes": state["continuous"] // 60,
        "extended": state["extended"], "streak": data["streak"],
        "flow_state": bool(state["running"] and state["continuous"] >= 900 and high >= 3 and state["strain"] < 60),
    }


async def run_coach(db: AsyncSession, user: User, raw: str, on_step=None) -> dict:
    message = sanitize(raw)
    chunks = await asyncio.to_thread(rag.retrieve, message)
    obs = await observe(db, user)
    digests = (await db.execute(select(AuditLog).where(AuditLog.user_id == user.id, AuditLog.action == "digest")
                                .order_by(AuditLog.id.desc()).limit(30))).scalars().all()
    for d in digests:  # the API process is the only ChromaDB writer
        await asyncio.to_thread(rag.remember_fatigue, user.id, d.detail["date"], d.detail["summary"])
    history = await asyncio.to_thread(rag.recall_fatigue, user.id, message)
    result = await run_agent(message, obs, chunks, await llm_keys(db, user), history, on_step)
    await apply_effects(db, user, result["effects"])
    return {**result, "citations": chunks}


@router.post("/coach/chat", tags=["coach"])
@limiter.limit("15/minute")
async def coach(request: Request, body: ChatIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    return await run_coach(db, user, body.message)


@router.post("/coach/stream", tags=["coach"])
@limiter.limit("15/minute")
async def coach_stream(request: Request, body: ChatIn, user: User = Depends(current_user)):
    """Newline-delimited JSON: each agent step as it happens, then the final reply."""
    queue: asyncio.Queue = asyncio.Queue()
    user_id = user.id

    async def work():
        try:
            async with SessionLocal() as db:
                result = await run_coach(db, await db.get(User, user_id), body.message,
                                         lambda s: queue.put_nowait({"type": "step", "step": s}))
            queue.put_nowait({"type": "final", **result})
        except Exception:
            logging.getLogger("coach").exception("coach stream failed")
            queue.put_nowait({"type": "error", "message": "The coach could not complete this request"})
        queue.put_nowait(None)

    async def lines():
        task = asyncio.create_task(work())
        try:
            while (item := await queue.get()) is not None:
                yield json.dumps(item, default=str) + "\n"
        finally:
            await task

    return StreamingResponse(lines(), media_type="application/x-ndjson")


@router.get("/insights", tags=["analytics"])
async def get_insights(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    state, _ = await timer.tick(db, user.id)
    data = await collect(db, user)
    samples = (await samples_for(db, user.id))[-3000:]
    return {**await insights.build(db, user, data), "demo": data["demo"],
            "forecast": await asyncio.to_thread(forecast, samples, state["strain"])}


@router.get("/advisor", tags=["coach"])
async def get_advisor(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    rules = await timer.get_rules(db, user.id)
    return advisor.adaptive_interval((await samples_for(db, user.id))[-3000:], rules.work_minutes)


@router.post("/briefing", tags=["coach"])
@limiter.limit("6/minute")
async def briefing(request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    data = await collect(db, user)
    facts = advisor.briefing_facts(data, await insights.build(db, user, data))
    written = await complete_text(advisor.briefing_messages(facts), await llm_keys(db, user))
    text_, engine_ = written or (advisor.offline_briefing(facts), "Offline • rules")
    return {"briefing": text_, "engine": engine_}


@router.get("/audit", tags=["analytics"])
async def audit(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(AuditLog).where(AuditLog.user_id == user.id).order_by(AuditLog.id.desc()).limit(30))).scalars().all()
    return [{"at": r.at.isoformat(), "action": r.action, "detail": r.detail} for r in rows]


@router.post("/demo/seed", tags=["system"])
async def seed_demo(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    try:
        await demo.seed(db, user)
    except ValueError as exc:
        raise HTTPException(409, str(exc)) from exc
    return {"seeded": True}


@router.get("/knowledge", tags=["coach"])
async def knowledge():
    if not rag.chunks:
        await asyncio.to_thread(rag.ingest)
    return rag.chunks


@router.put("/team/profile", tags=["team"])
async def team_profile(body: TeamIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    user = await db.merge(user)
    user.share_with_team, user.display_name = body.share_with_team, body.display_name
    await db.commit()
    return body


@router.get("/team", tags=["team"])
async def team(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    members = (await db.execute(select(User).where(User.share_with_team.is_(True)))).scalars().all()
    board = []
    for m in members:
        data = await collect(db, m, days=7)
        active = [d for d in data["calendar"] if d["active"]]
        board.append({"name": m.display_name, "streak": data["streak"], "xp": m.xp, "you": m.id == user.id,
                      "score": round(sum(d["score"] for d in active) / len(active)) if active else None})
    board.sort(key=lambda r: (-(r["score"] or 0), -r["xp"]))
    return {"members": board}
