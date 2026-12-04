import re
from typing import Literal
from urllib.parse import urlparse
from zoneinfo import ZoneInfo
from pydantic import BaseModel, EmailStr, Field, field_validator

MODES = Literal["Deep Coding", "AI/Data Engineering", "Design & Video", "Academic Reading", "Gaming", "Custom"]
HHMM = r"^([01]\d|2[0-3]):[0-5]\d$"


class Rules(BaseModel):
    session_mode: MODES = "Deep Coding"
    work_minutes: int = Field(45, ge=10, le=120)
    micro_break_seconds: int = Field(20, ge=15, le=120)
    deep_every_cycles: int = Field(3, ge=1, le=12)
    deep_break_minutes: int = Field(10, ge=5, le=30)
    enforcement_tier: int = Field(2, ge=1, le=4)
    window_start: str = Field("07:00", pattern=HHMM)
    window_end: str = Field("23:00", pattern=HHMM)
    timezone: str = "Asia/Kolkata"
    active_days: list[int] = Field(default_factory=lambda: [0, 1, 2, 3, 4, 5, 6])
    daily_budget_minutes: int = Field(480, ge=30, le=1200)
    smart_light_webhook: str = ""
    status_webhook: str = ""
    browser_push: bool = True
    os_notification: bool = False
    pause_on_fullscreen: bool = True

    @field_validator("timezone")
    @classmethod
    def tz_ok(cls, v: str) -> str:
        try:
            ZoneInfo(v)
        except Exception as exc:
            raise ValueError("Unknown timezone") from exc
        return v

    @field_validator("active_days")
    @classmethod
    def days_ok(cls, v: list[int]) -> list[int]:
        if not v or any(d < 0 or d > 6 for d in v):
            raise ValueError("Pick at least one day (0=Mon .. 6=Sun)")
        return sorted(set(v))

    @field_validator("smart_light_webhook", "status_webhook")
    @classmethod
    def url_ok(cls, v: str) -> str:
        if not v:
            return v
        p = urlparse(v)
        if p.scheme not in ("http", "https") or not p.hostname:
            raise ValueError("Webhook must be an http(s) URL")
        if re.match(r"^(169\.254\.|metadata|\[?fe80)", p.hostname):
            raise ValueError("Link-local targets are not allowed")
        return v


class Credentials(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=72)


class Register(Credentials):
    display_name: str = Field(min_length=1, max_length=80)


class RefreshIn(BaseModel):
    refresh_token: str


class TimerAction(BaseModel):
    action: Literal["start", "pause", "break_now", "complete_break", "snooze"]
    reason: str = Field("", max_length=500)
    puzzle_answer: str = Field("", max_length=40)


class ActivityIn(BaseModel):
    app: str = Field(min_length=1, max_length=120)
    title: str = Field("", max_length=300)
    seconds: int = Field(5, ge=1, le=3600)
    idle_seconds: int = Field(0, ge=0)
    fullscreen_media: bool = False


class KeyIn(BaseModel):
    provider: Literal["groq", "gemini"]
    api_key: str = Field("", max_length=200)
    model: str = Field("", max_length=100)
    pinned: bool = False


class ChatIn(BaseModel):
    message: str = Field(min_length=1, max_length=2000)


class TeamIn(BaseModel):
    share_with_team: bool
    display_name: str = Field(min_length=1, max_length=80)
