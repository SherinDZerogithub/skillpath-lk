from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, EmailStr
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from ..config import get_settings
from ..db import get_db
from ..models import OtpCode, StudentProfile, User
from ..security import create_token, current_user, hash_otp, is_university_email, new_otp, send_otp

router = APIRouter(prefix="/auth", tags=["auth"])


class OtpRequest(BaseModel):
    email: EmailStr


class OtpVerify(BaseModel):
    email: EmailStr
    code: str


class Me(BaseModel):
    id: int
    email: str
    full_name: str | None
    role: str


@router.post("/request-otp", status_code=202)
def request_otp(body: OtpRequest, db: Session = Depends(get_db)):
    email = body.email.lower()
    if not is_university_email(email):
        raise HTTPException(400, "Use your university e-mail address")
    db.execute(update(OtpCode).where(OtpCode.email == email, OtpCode.used.is_(False)).values(used=True))
    code = new_otp()
    db.add(OtpCode(email=email, code_hash=hash_otp(email, code),
                   expires_at=datetime.now(timezone.utc) + timedelta(minutes=get_settings().otp_minutes)))
    db.commit()
    send_otp(email, code)
    return {"detail": "If the address is valid, a code has been sent."}


@router.post("/verify-otp")
def verify_otp(body: OtpVerify, db: Session = Depends(get_db)):
    email = body.email.lower()
    otp = db.scalars(
        select(OtpCode).where(OtpCode.email == email, OtpCode.used.is_(False)).order_by(OtpCode.id.desc())
    ).first()
    if otp is None or otp.expires_at < datetime.now(timezone.utc):
        raise HTTPException(400, "Code expired. Request a new one.")
    otp.attempts += 1
    if otp.attempts > get_settings().otp_max_attempts:
        otp.used = True
        db.commit()
        raise HTTPException(429, "Too many attempts. Request a new code.")
    if otp.code_hash != hash_otp(email, body.code.strip()):
        db.commit()
        raise HTTPException(400, "Incorrect code")
    otp.used = True
    user = db.scalars(select(User).where(User.email == email)).first()
    if user is None:
        user = User(email=email)
        db.add(user)
        db.flush()
        db.add(StudentProfile(user_id=user.id))
    user.email_verified_at = datetime.now(timezone.utc)
    db.commit()
    return {"access_token": create_token(user), "token_type": "bearer", "role": user.role.value}


@router.get("/me", response_model=Me)
def me(user: User = Depends(current_user)):
    return Me(id=user.id, email=user.email, full_name=user.full_name, role=user.role.value)
