"""Server-authoritative screen-on timer, persisted so restarts do not lose it."""
import asyncio
import random
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from .models import BreakEvent, ErgoRule, SOTSession, TimerState, User, utcnow
from .schemas import Rules

PHRASE_WORDS = 10
# State is a read-modify-write blob; serialise writers per user (single API process).
_locks: defaultdict[int, asyncio.Lock] = defaultdict(asyncio.Lock)


def fresh_state() -> dict:
    return {
        "running": False, "away": False, "idle": False, "on_break": False, "break_kind": "micro", "break_left": 0,
        "continuous": 0, "since_break": 0, "cycles": 0, "snoozes": 0, "extra": 0, "extended": False,
        "lockout": False, "strain": 10.0, "session_id": None, "last_tick": None, "puzzle": "", "warmth": "neutral",
    }


async def get_rules(db: AsyncSession, user_id: int) -> Rules:
    row = (await db.execute(select(ErgoRule).where(ErgoRule.user_id == user_id))).scalar_one_or_none()
    return Rules(**row.config) if row else Rules()


async def load(db: AsyncSession, user_id: int) -> TimerState:
    row = await db.get(TimerState, user_id, populate_existing=True)
    if not row:
        row = TimerState(user_id=user_id, state=fresh_state(), reminded=False)
        db.add(row)
        await db.flush()
    return row


def in_window(rules: Rules, now: datetime) -> bool:
    local = now.astimezone(ZoneInfo(rules.timezone))
    hm, start, end = local.strftime("%H:%M"), rules.window_start, rules.window_end
    inside = start <= hm <= end if start <= end else hm >= start or hm <= end
    return local.weekday() in rules.active_days and inside


def advance(state: dict, rules: Rules, now: datetime) -> tuple[dict, str | None, int]:
    """Pure step function. Returns (state, event, active_seconds_added)."""
    s = {**fresh_state(), **state}
    last = datetime.fromisoformat(s["last_tick"]) if s["last_tick"] else now
    delta = max(0, int((now - last).total_seconds()))
    if delta or not s["last_tick"]:
        s["last_tick"] = now.isoformat()
    if delta > 120:  # backend or machine was off; do not count the gap
        s.update(continuous=0, since_break=0)
        return s, None, 0
    if s["on_break"]:
        s["break_left"] = max(0, s["break_left"] - delta)
        return s, None, 0
    if not s["running"] or s["away"] or s["idle"]:
        return s, None, 0
    s["continuous"] += delta
    s["since_break"] += delta
    if s["since_break"] >= rules.work_minutes * 60 + s["extra"] and in_window(rules, now):
        start_break(s, rules)
        return s, "break_due", delta
    return s, None, delta


def start_break(s: dict, rules: Rules) -> None:
    deep = (s["cycles"] + 1) % rules.deep_every_cycles == 0
    length = rules.deep_break_minutes * 60 if deep else rules.micro_break_seconds
    if s["extended"]:
        length += s["extra"] // 10
    s.update(on_break=True, break_kind="deep" if deep else "micro", break_left=length,
             puzzle="".join(random.choice("▲●■◆") for _ in range(5)))


def next_break_in(s: dict, rules: Rules) -> int:
    return max(0, rules.work_minutes * 60 + s["extra"] - s["since_break"])


def public(s: dict, rules: Rules) -> dict:
    return {
        **{k: v for k, v in s.items() if k not in ("last_tick", "session_id")},
        "next_break_in": next_break_in(s, rules),
        "tier": 4 if s["lockout"] else rules.enforcement_tier,
        "work_seconds": rules.work_minutes * 60 + s["extra"],
    }


async def tick(db: AsyncSession, user_id: int, now: datetime | None = None) -> tuple[dict, str | None]:
    async with _locks[user_id]:
        return await _tick(db, user_id, now)


async def _tick(db: AsyncSession, user_id: int, now: datetime | None = None) -> tuple[dict, str | None]:
    now = now or utcnow()
    row, rules = await load(db, user_id), await get_rules(db, user_id)
    state, event, added = advance(row.state, rules, now)
    if added and state["session_id"]:
        session = await db.get(SOTSession, state["session_id"])
        if session:
            session.active_seconds += added
    _store(row, state, rules, now, event)
    await db.commit()
    return public(state, rules), event


def _store(row: TimerState, state: dict, rules: Rules, now: datetime, event: str | None) -> None:
    row.state = state
    active = state["running"] and not (state["on_break"] or state["away"] or state["idle"])
    row.break_due_at = now + timedelta(seconds=next_break_in(state, rules)) if active else None
    if event or active:
        row.reminded = bool(event)


async def act(db: AsyncSession, user: User, action: str, reason: str = "", puzzle_answer: str = "") -> dict:
    async with _locks[user.id]:
        return await _act(db, user, action, reason, puzzle_answer)


async def _act(db: AsyncSession, user: User, action: str, reason: str, puzzle_answer: str) -> dict:
    await _tick(db, user.id)
    row, rules, now = await load(db, user.id), await get_rules(db, user.id), utcnow()
    s = {**row.state}
    if action == "start":
        if not s["running"]:
            session = SOTSession(user_id=user.id, mode=rules.session_mode)
            db.add(session)
            await db.flush()
            s.update(running=True, session_id=session.id)
    elif action == "pause":
        if s["on_break"]:
            raise ValueError("Finish or snooze the break first")
        if s["session_id"] and (session := await db.get(SOTSession, s["session_id"])):
            session.ended_at = now
        s.update(running=False, session_id=None)
    elif action == "break_now":
        if not s["on_break"]:
            start_break(s, rules)
    elif action == "complete_break":
        if not s["on_break"]:
            raise ValueError("No break in progress")
        if s["break_left"] > 0:
            raise ValueError(f"{s['break_left']} seconds of break remaining")
        db.add(BreakEvent(user_id=user.id, kind=s["break_kind"], outcome="completed"))
        user.xp += 50 if s["break_kind"] == "deep" else 10
        s.update(on_break=False, continuous=0 if s["break_kind"] == "deep" else s["continuous"], since_break=0,
                 cycles=s["cycles"] + 1, snoozes=0, extra=0, extended=False, lockout=False)
    elif action == "snooze":
        if not s["on_break"]:
            raise ValueError("No break in progress")
        tier = 4 if s["lockout"] else rules.enforcement_tier
        if tier >= 3:
            solved = puzzle_answer == s["puzzle"]
            if not solved and len(reason.split()) < PHRASE_WORDS:
                raise ValueError(f"Type at least {PHRASE_WORDS} words or repeat the pattern")
        db.add(BreakEvent(user_id=user.id, kind=s["break_kind"], outcome="snoozed", reason=reason))
        s.update(on_break=False, snoozes=s["snoozes"] + 1, since_break=max(0, rules.work_minutes * 60 + s["extra"] - 300))
        if s["snoozes"] >= 3 and s["strain"] >= 60:
            s["lockout"] = True
    s["last_tick"] = now.isoformat()
    _store(row, s, rules, now, None)
    if action == "break_now":
        row.reminded = True
    await db.commit()
    return public(s, rules)


async def patch(db: AsyncSession, user_id: int, **changes) -> None:
    async with _locks[user_id]:
        row = await load(db, user_id)
        await db.refresh(row)
        row.state = {**fresh_state(), **row.state, **changes}
        await db.commit()
