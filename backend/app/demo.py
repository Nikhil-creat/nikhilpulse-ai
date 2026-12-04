"""Clearly flagged sample data for screenshots and exploration. Only for empty accounts."""
import random
from datetime import timedelta
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from .models import AppActivity, AuditLog, BreakEvent, SOTSession, TelemetrySample, User, utcnow

APPS = [("Code", "pipeline.py", "High Cognitive Load"), ("Browser", "GitHub pull request", "High Cognitive Load"),
        ("Slack", "team-standup", "Communication"), ("Browser", "YouTube lofi", "Passive Consumption")]


async def seed(db: AsyncSession, user: User) -> None:
    for model in (SOTSession, TelemetrySample, BreakEvent):
        if (await db.execute(select(func.count()).select_from(model).where(model.user_id == user.id))).scalar_one():
            raise ValueError("Demo data can only be loaded into an empty account. Purge telemetry first.")
    rng = random.Random(42)
    now = utcnow()
    for days_ago in range(20, 0, -1):
        start = (now - timedelta(days=days_ago)).replace(hour=4, minute=0, second=0, microsecond=0)
        for block in range(rng.randint(2, 5)):
            begin = start + timedelta(hours=block * 2)
            length = rng.randint(30, 75)
            db.add(SOTSession(user_id=user.id, mode="Deep Coding", started_at=begin, ended_at=begin + timedelta(minutes=length), active_seconds=length * 60))
            for minute in range(0, length, 2):
                strain = min(100, 12 + minute * 0.65 + rng.uniform(-4, 4))
                db.add(TelemetrySample(user_id=user.id, at=begin + timedelta(minutes=minute), continuous_seconds=minute * 60,
                                       blink_bpm=round(max(4, 18 - minute / 7 + rng.uniform(-2, 2)), 1),
                                       neck_pitch=round(max(0, 4 + minute / 6 + rng.uniform(-2, 2)), 1), distance_cm=55, strain=round(strain, 1)))
            db.add(BreakEvent(user_id=user.id, at=begin + timedelta(minutes=length), kind="micro",
                              outcome="completed" if rng.random() < 0.82 else "snoozed"))
    for app, title, category in APPS:
        db.add(AppActivity(user_id=user.id, app=app, title=title, category=category, seconds=rng.randint(600, 7200)))
    db.add(AuditLog(user_id=user.id, action="demo:seeded", detail={}))
    await db.commit()
