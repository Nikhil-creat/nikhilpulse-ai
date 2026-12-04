from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from ..config import get_settings
from ..db import get_db
from ..models import RefreshToken, User
from ..schemas import Credentials, RefreshIn, Register
from ..security import check_password, current_user, hash_password, issue_pair, limiter, read_token

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.get("/mode")
async def mode():
    return {"local_mode": get_settings().local_mode}


@router.get("/me")
async def me(user: User = Depends(current_user)):
    return {"id": user.id, "email": user.email, "display_name": user.display_name, "share_with_team": user.share_with_team}


@router.post("/register", status_code=201)
@limiter.limit("5/minute")
async def register(request: Request, body: Register, db: AsyncSession = Depends(get_db)):
    if (await db.execute(select(User).where(User.email == body.email.lower()))).scalar_one_or_none():
        raise HTTPException(409, "Email already registered")
    user = User(email=body.email.lower(), password_hash=hash_password(body.password), display_name=body.display_name)
    db.add(user)
    await db.commit()
    return await issue_pair(db, user)


@router.post("/login")
@limiter.limit("10/minute")
async def login(request: Request, body: Credentials, db: AsyncSession = Depends(get_db)):
    user = (await db.execute(select(User).where(User.email == body.email.lower()))).scalar_one_or_none()
    if not user or not check_password(body.password, user.password_hash):
        raise HTTPException(401, "Wrong email or password")
    return await issue_pair(db, user)


@router.post("/refresh")
@limiter.limit("30/minute")
async def refresh(request: Request, body: RefreshIn, db: AsyncSession = Depends(get_db)):
    data = read_token(body.refresh_token, "refresh")
    row = await db.get(RefreshToken, data["jti"])
    if not row or row.revoked:
        raise HTTPException(401, "Refresh token revoked")
    row.revoked = True  # rotation: each refresh token works once
    return await issue_pair(db, await db.get(User, row.user_id))
