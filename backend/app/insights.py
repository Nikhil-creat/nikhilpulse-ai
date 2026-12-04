"""Week-over-week comparison, anomalies, achievements and category breakdown."""
from collections import Counter
from statistics import median
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from .models import AppActivity, BreakEvent, User


def week(days: list[dict]) -> dict:
    active = [d for d in days if d["active"]]
    n = len(active)
    avg = lambda k: round(sum(d[k] for d in active) / n, 1) if n else None
    return {"active_days": n, "minutes": avg("minutes"), "compliance": avg("compliance"), "strain": avg("strain"), "score": avg("score")}


def anomalies(calendar: list[dict]) -> list[dict]:
    """Robust z-score (median absolute deviation) on daily screen minutes and strain."""
    active = [d for d in calendar if d["active"]]
    found = []
    if len(active) < 7:
        return found
    for key, label in (("minutes", "screen time"), ("strain", "eye strain")):
        values = [d[key] for d in active]
        mid = median(values)
        mad = median(abs(v - mid) for v in values)
        if not mad:
            continue
        found += [{"date": d["date"], "metric": label, "value": d[key], "typical": mid}
                  for d in active if 0.6745 * (d[key] - mid) / mad > 3]
    return found


async def build(db: AsyncSession, user: User, data: dict) -> dict:
    completed = (await db.execute(select(func.count()).select_from(BreakEvent).where(BreakEvent.user_id == user.id, BreakEvent.outcome == "completed"))).scalar_one()
    cats = Counter()
    for category, seconds in (await db.execute(select(AppActivity.category, func.sum(AppActivity.seconds)).where(AppActivity.user_id == user.id).group_by(AppActivity.category))).all():
        cats[category] = seconds
    badges = [
        ("first_break", "First Rest", "Complete one break", completed, 1),
        ("ten_breaks", "Rhythm Keeper", "Complete 10 breaks", completed, 10),
        ("century", "Century Club", "Complete 100 breaks", completed, 100),
        ("streak3", "Three-Day Pulse", "3 healthy days in a row", data["streak"], 3),
        ("streak14", "Fortnight Focus", "14 healthy days in a row", data["streak"], 14),
        ("xp500", "Focus Adept", "Earn 500 XP", data["xp"], 500),
    ]
    return {
        "this_week": week(data["calendar"][-7:]),
        "last_week": week(data["calendar"][-14:-7]),
        "anomalies": anomalies(data["calendar"]),
        "achievements": [{"id": i, "title": t, "goal": g, "progress": min(v, n), "target": n, "earned": v >= n} for i, t, g, v, n in badges],
        "categories": [{"category": c, "minutes": round(s / 60, 1)} for c, s in cats.most_common()],
    }
