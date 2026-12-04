"""Webhooks, app classification, key lookup and agent effects."""
import ipaddress
import logging
import socket
from urllib.parse import urlparse
import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from . import timer
from .config import get_settings
from .models import ApiKey, AuditLog, User
from .security import decrypt
from .ws import manager

log = logging.getLogger("services")

CATEGORIES = {
    "High Cognitive Load": ("code", "pycharm", "intellij", "terminal", "jupyter", "github", "stack overflow", "excel", "power bi", "figma", "overleaf", ".py", ".pdf"),
    "Communication": ("slack", "discord", "teams", "zoom", "gmail", "outlook", "whatsapp", "telegram", "meet"),
    "Passive Consumption": ("youtube", "netflix", "instagram", "reddit", "twitter", "facebook", "spotify", "prime video", "game"),
}


def classify(app: str, title: str) -> str:
    text = f"{app} {title}".lower()
    for category in ("Passive Consumption", "Communication", "High Cognitive Load"):
        if any(k in text for k in CATEGORIES[category]):
            return category
    return "Uncategorized"


def safe_target(url: str) -> bool:
    """LAN targets (Home Assistant, Hue) are allowed; link-local/metadata are not."""
    host = urlparse(url).hostname
    if not host:
        return False
    try:
        addresses = {i[4][0] for i in socket.getaddrinfo(host, None)}
    except OSError:
        return False
    return not any(ipaddress.ip_address(a.split("%")[0]).is_link_local for a in addresses)


def post_webhook(url: str, payload: dict) -> None:
    if not url or not safe_target(url):
        return
    try:
        httpx.post(url, json=payload, timeout=5, follow_redirects=False)
    except httpx.HTTPError as exc:
        log.warning("webhook failed: %s", type(exc).__name__)


def dispatch_webhook(url: str, payload: dict) -> None:
    if not url:
        return
    if get_settings().redis_url:
        try:
            from .worker import send_webhook
            send_webhook.apply_async(args=[url, payload], retry=False)
            return
        except Exception as exc:
            log.warning("queue unavailable: %s", type(exc).__name__)
    import threading
    threading.Thread(target=post_webhook, args=(url, payload), daemon=True).start()


async def llm_keys(db: AsyncSession, user: User) -> dict:
    s = get_settings()
    keys = {p: {"key": k, "model": "", "pinned": False} for p, k in (("groq", s.groq_api_key), ("gemini", s.gemini_api_key)) if k}
    for row in (await db.execute(select(ApiKey).where(ApiKey.user_id == user.id))).scalars():
        try:
            keys[row.provider] = {"key": decrypt(row.encrypted), "model": row.model, "pinned": row.pinned}
        except Exception:
            log.warning("stored %s key cannot be decrypted (secret changed?)", row.provider)
    return keys


async def apply_effects(db: AsyncSession, user: User, effects: list[dict]) -> None:
    rules = await timer.get_rules(db, user.id)
    for e in effects:
        if e["effect"] == "extend":
            await timer.patch(db, user.id, extra=e["extend_minutes"] * 60, extended=True)
        elif e["effect"] == "circadian":
            await timer.patch(db, user.id, warmth=e["warmth"])
            dispatch_webhook(rules.smart_light_webhook, {"event": "circadian_shift", "warmth": e["warmth"]})
        elif e["effect"] == "lockout":
            await timer.patch(db, user.id, lockout=True)
        # "proposal" is deliberately not applied here: the user approves it in the UI.
        db.add(AuditLog(user_id=user.id, action=f"agent:{e['effect']}", detail=e))
        await db.commit()
        await manager.send("alerts", user.id, {"type": "agent_effect", **e})
