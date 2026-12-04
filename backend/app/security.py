import base64
import hashlib
import uuid
from datetime import timedelta
import bcrypt
import jwt
from cryptography.fernet import Fernet
from fastapi import Depends, HTTPException, Request
from slowapi import Limiter
from slowapi.util import get_remote_address
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from .config import get_settings
from .db import get_db
from .models import RefreshToken, User, utcnow

limiter = Limiter(key_func=get_remote_address)
LOCAL_EMAIL = "local@nikhilpulse.app"


def hash_password(p: str) -> str:
    return bcrypt.hashpw(p.encode()[:72], bcrypt.gensalt()).decode()


def check_password(p: str, h: str) -> bool:
    try:
        return bcrypt.checkpw(p.encode()[:72], h.encode())
    except ValueError:
        return False


def _fernet() -> Fernet:
    s = get_settings()
    key = s.fernet_key.encode() if s.fernet_key else base64.urlsafe_b64encode(hashlib.sha256(s.secret_key.encode()).digest())
    return Fernet(key)


def encrypt(v: str) -> str:
    return _fernet().encrypt(v.encode()).decode()


def decrypt(v: str) -> str:
    return _fernet().decrypt(v.encode()).decode()


def make_token(user_id: int, kind: str, ttl: timedelta, jti: str | None = None) -> str:
    payload = {"sub": str(user_id), "type": kind, "exp": utcnow() + ttl, "jti": jti or uuid.uuid4().hex}
    return jwt.encode(payload, get_settings().secret_key, algorithm="HS256")


def read_token(token: str, kind: str) -> dict:
    try:
        data = jwt.decode(token, get_settings().secret_key, algorithms=["HS256"])
    except jwt.PyJWTError as exc:
        raise HTTPException(401, "Invalid or expired token") from exc
    if data.get("type") != kind:
        raise HTTPException(401, "Wrong token type")
    return data


async def issue_pair(db: AsyncSession, user: User) -> dict:
    s = get_settings()
    jti = uuid.uuid4().hex
    db.add(RefreshToken(jti=jti, user_id=user.id, expires_at=utcnow() + timedelta(days=s.refresh_days)))
    await db.commit()
    return {
        "access_token": make_token(user.id, "access", timedelta(minutes=s.access_minutes)),
        "refresh_token": make_token(user.id, "refresh", timedelta(days=s.refresh_days), jti),
        "token_type": "bearer",
    }


async def local_user(db: AsyncSession) -> User:
    user = (await db.execute(select(User).where(User.email == LOCAL_EMAIL))).scalar_one_or_none()
    if not user:
        user = User(email=LOCAL_EMAIL, password_hash="!", display_name="Local User")
        db.add(user)
        try:
            await db.commit()
        except IntegrityError:  # a parallel first request created it
            await db.rollback()
            user = (await db.execute(select(User).where(User.email == LOCAL_EMAIL))).scalar_one()
    return user


async def user_from_token(db: AsyncSession, token: str | None) -> User:
    if get_settings().local_mode:
        return await local_user(db)
    if not token:
        raise HTTPException(401, "Login required")
    user = await db.get(User, int(read_token(token, "access")["sub"]))
    if not user:
        raise HTTPException(401, "Unknown user")
    return user


async def current_user(request: Request, db: AsyncSession = Depends(get_db)) -> User:
    auth = request.headers.get("authorization", "")
    return await user_from_token(db, auth[7:] if auth.lower().startswith("bearer ") else None)
