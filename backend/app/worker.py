"""Celery worker and beat: backup break reminders, daily digest, webhooks."""
import asyncio
import json
import redis
from celery import Celery
from celery.schedules import crontab
from sqlalchemy import select
from .analytics import collect
from .config import get_settings
from .db import SessionLocal, engine
from .models import AuditLog, TimerState, User, utcnow
from .services import post_webhook
from .timer import get_rules

url = get_settings().redis_url or "redis://localhost:6379/0"
celery = Celery("nikhilpulse", broker=url, backend=url)
celery.conf.beat_schedule = {
    "reminders": {"task": "app.worker.due_reminders", "schedule": 15.0},
    "digest": {"task": "app.worker.daily_digest", "schedule": crontab(hour=16, minute=0)},  # 21:30 IST
}


def run(coro):
    async def wrapper():
        try:
            return await coro
        finally:
            await engine.dispose()
    return asyncio.run(wrapper())


async def _due() -> list[int]:
    async with SessionLocal() as db:
        rows = (await db.execute(select(TimerState).where(TimerState.break_due_at <= utcnow(), TimerState.reminded.is_(False)))).scalars().all()
        for row in rows:
            row.reminded = True
        await db.commit()
        return [r.user_id for r in rows]


@celery.task(name="app.worker.due_reminders")
def due_reminders() -> int:
    client = redis.from_url(url)
    client.setex("np:beat", 60, "1")
    users = run(_due())
    for uid in users:
        client.publish("np:alerts", json.dumps({"user_id": uid, "type": "reminder"}))
    return len(users)


async def _digest() -> int:
    async with SessionLocal() as db:
        users = (await db.execute(select(User))).scalars().all()
        for user in users:
            data = await collect(db, user)
            t = data["today"]
            if not t["active"]:
                continue
            summary = (f"{t['date']}: {t['minutes']} screen minutes, compliance {t['compliance']}%, "
                       f"strain {t['strain']}%, {t['snoozed']} snoozed breaks")
            db.add(AuditLog(user_id=user.id, action="digest", detail={"date": t["date"], "summary": summary}))
            rules = await get_rules(db, user.id)
            post_webhook(rules.status_webhook, {"content": summary, "text": summary})
        await db.commit()
        return len(users)


@celery.task(name="app.worker.daily_digest")
def daily_digest() -> int:
    return run(_digest())


@celery.task(name="app.worker.send_webhook")
def send_webhook(target: str, payload: dict) -> None:
    post_webhook(target, payload)
