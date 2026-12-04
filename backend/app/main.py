import asyncio
import logging
import time
from contextlib import asynccontextmanager
from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from prometheus_client import CONTENT_TYPE_LATEST, generate_latest
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from . import metrics, models, timer  # noqa: F401  (models registers tables)
from .ai.rag_engine import rag
from .api import auth, core, realtime
from .config import get_settings
from .db import Base, SessionLocal, engine
from .security import limiter
from .ws import manager

log = logging.getLogger("nikhilpulse")


async def ticker() -> None:
    """Push timer state every second to users with an open telemetry socket."""
    while True:
        await asyncio.sleep(1)
        users = {uid for (channel, uid), sockets in list(manager.channels.items()) if channel in ("telemetry", "alerts") and sockets}
        for uid in users:
            try:
                async with SessionLocal() as db:
                    state, event = await timer.tick(db, uid)
                await manager.send("telemetry", uid, {"type": "timer", "timer": state, "daemon": uid in manager.daemons})
                if event:
                    await manager.send("alerts", uid, {"type": event, "timer": state})
                    async with SessionLocal() as db:
                        rules = await timer.get_rules(db, uid)
                    if rules.os_notification:
                        await manager.send("daemon", uid, {"type": "notify", "title": "NikhilPulse break",
                                                           "message": "Look 20 feet away and relax your eyes."})
            except Exception:
                log.exception("tick failed")


async def relay() -> None:
    """Forward Celery-published reminders from Redis to browsers."""
    import json
    import redis.asyncio as aioredis
    while True:
        try:
            async with aioredis.from_url(get_settings().redis_url).pubsub() as pubsub:
                await pubsub.subscribe("np:alerts")
                async for msg in pubsub.listen():
                    if msg["type"] == "message":
                        data = json.loads(msg["data"])
                        uid = data.pop("user_id")
                        await manager.send("alerts", uid, data)
                        async with SessionLocal() as db:
                            rules = await timer.get_rules(db, uid)
                        if rules.os_notification:
                            await manager.send("daemon", uid, {"type": "notify", "title": "NikhilPulse break", "message": "A break is due."})
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            log.warning("redis relay retry: %s", type(exc).__name__)
            await asyncio.sleep(5)


@asynccontextmanager
async def lifespan(app: FastAPI):
    if get_settings().auto_create_tables:
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
    await asyncio.to_thread(rag.ingest)
    tasks = [asyncio.create_task(ticker())]
    if get_settings().redis_url:
        tasks.append(asyncio.create_task(relay()))
    yield
    for t in tasks:
        t.cancel()
    await asyncio.gather(*tasks, return_exceptions=True)


app = FastAPI(title="NikhilPulse AI", version="4.0.0", lifespan=lifespan)
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)


@app.middleware("http")
async def guard(request: Request, call_next):
    started = time.perf_counter()
    response = await call_next(request)
    route = request.scope.get("route")
    metrics.HTTP_LATENCY.labels(request.method, getattr(route, "path", "unmatched"), response.status_code).observe(time.perf_counter() - started)
    response.headers.update({"X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY",
                             "Referrer-Policy": "no-referrer", "Cache-Control": "no-store"})
    return response


app.add_middleware(CORSMiddleware, allow_origins=get_settings().origins, allow_methods=["*"], allow_headers=["Authorization", "Content-Type"])
# Host allowlist blocks DNS-rebinding attacks against local mode.
app.add_middleware(TrustedHostMiddleware, allowed_hosts=[h.strip() for h in get_settings().allowed_hosts.split(",")])
app.include_router(auth.router)
app.include_router(core.router)
app.include_router(realtime.router)


@app.get("/metrics", include_in_schema=False)
async def prometheus_metrics():
    return Response(generate_latest(), media_type=CONTENT_TYPE_LATEST)
