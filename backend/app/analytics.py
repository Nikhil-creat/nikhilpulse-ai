"""Aggregations over telemetry, shared by the API, reports, coach and worker."""
from collections import defaultdict
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from .models import AppActivity, AuditLog, BreakEvent, SOTSession, TelemetrySample, User, utcnow
from .timer import get_rules


def _local(dt: datetime, tz: ZoneInfo) -> datetime:
    if dt.tzinfo is None:  # SQLite drops tzinfo; values are stored as UTC
        dt = dt.replace(tzinfo=ZoneInfo("UTC"))
    return dt.astimezone(tz)


async def collect(db: AsyncSession, user: User, days: int = 30) -> dict:
    rules = await get_rules(db, user.id)
    tz = ZoneInfo(rules.timezone)
    since = utcnow() - timedelta(days=days)

    async def rows(model, column):
        return (await db.execute(select(model).where(model.user_id == user.id, column >= since).order_by(column))).scalars().all()

    sessions = await rows(SOTSession, SOTSession.started_at)
    breaks = await rows(BreakEvent, BreakEvent.at)
    samples = await rows(TelemetrySample, TelemetrySample.at)

    daily = defaultdict(lambda: {"seconds": 0, "completed": 0, "snoozed": 0, "strain_sum": 0.0, "n": 0})
    hourly = [{"hour": h, "screen_minutes": 0.0, "completed": 0, "snoozed": 0} for h in range(24)]
    for s in sessions:
        local = _local(s.started_at, tz)
        daily[local.date().isoformat()]["seconds"] += s.active_seconds
        remaining, cursor = s.active_seconds, local
        while remaining > 0:  # spread session minutes over the hours it covered
            chunk = min(remaining, 3600 - cursor.minute * 60 - cursor.second)
            hourly[cursor.hour]["screen_minutes"] += chunk / 60
            cursor += timedelta(seconds=chunk)
            remaining -= chunk
    for b in breaks:
        local = _local(b.at, tz)
        daily[local.date().isoformat()][b.outcome] += 1
        hourly[local.hour][b.outcome] += 1
    curve = defaultdict(lambda: {"blink": [], "neck": []})
    for t in samples:
        day = daily[_local(t.at, tz).date().isoformat()]
        day["strain_sum"] += t.strain
        day["n"] += 1
        bucket = curve[min(8, t.continuous_seconds // 900) * 0.25]
        if t.blink_bpm is not None:
            bucket["blink"].append(t.blink_bpm)
        if t.neck_pitch is not None:
            bucket["neck"].append(t.neck_pitch)

    def avg(v):
        return round(sum(v) / len(v), 1) if v else None

    def day_summary(key):
        d = daily.get(key, {"seconds": 0, "completed": 0, "snoozed": 0, "strain_sum": 0, "n": 0})
        total = d["completed"] + d["snoozed"]
        compliance = round(100 * d["completed"] / total) if total else 100
        strain = round(d["strain_sum"] / d["n"], 1) if d["n"] else 0
        minutes = round(d["seconds"] / 60)
        over = max(0, minutes - rules.daily_budget_minutes) / 10
        score = max(0, min(100, round(100 - (100 - compliance) * 0.5 - strain * 0.25 - over)))
        return {"date": key, "minutes": minutes, "completed": d["completed"], "snoozed": d["snoozed"],
                "compliance": compliance, "strain": strain, "score": score,
                "active": bool(d["seconds"] or total or d["n"])}

    today = _local(utcnow(), tz).date()
    calendar = [day_summary((today - timedelta(days=i)).isoformat()) for i in range(days - 1, -1, -1)]

    # Streak: consecutive healthy days; each freeze shield forgives one unhealthy day.
    streak, shields = 0, user.freeze_shields
    for i, d in enumerate(reversed(calendar)):
        if d["active"] and d["score"] >= 70:
            streak += 1
        elif i == 0:
            continue
        elif d["active"] and shields:
            shields -= 1
        else:
            break

    apps = (await db.execute(select(AppActivity).where(AppActivity.user_id == user.id).order_by(AppActivity.at.desc()).limit(25))).scalars().all()
    demo = (await db.execute(select(AuditLog.id).where(AuditLog.user_id == user.id, AuditLog.action == "demo:seeded").limit(1))).first()
    return {
        "demo": bool(demo),
        "today": {**calendar[-1], "budget_minutes": rules.daily_budget_minutes},
        "calendar": calendar,
        "hourly": [{**h, "screen_minutes": round(h["screen_minutes"], 1)} for h in hourly],
        "curve": [{"hours": k, "blink_bpm": avg(v["blink"]), "neck_deg": avg(v["neck"])} for k, v in sorted(curve.items())],
        "streak": streak,
        "xp": user.xp,
        "shields": user.freeze_shields,
        "apps": [{"at": _local(a.at, tz).isoformat(), "app": a.app, "title": a.title, "category": a.category, "seconds": a.seconds} for a in apps],
    }
