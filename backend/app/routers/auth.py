import hmac
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from ..config import get_settings
from ..db import get_db
from ..models import OtpCode, StudentProfile, User
from ..security import create_token, current_user, hash_otp, is_university_email, new_otp, send_otp

router = APIRouter(prefix="/auth", tags=["auth"])
OTP_WINDOW_MINUTES = 15


class OtpRequest(BaseModel):
    email: EmailStr


class OtpVerify(BaseModel):
    email: EmailStr
    code: str = Field(max_length=20)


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
    # Each code allows only a few guesses, so cap how many codes one address can get: otherwise a
    # script could keep requesting new codes and guessing, and flood the student's inbox.
    s = get_settings()
    since = datetime.now(timezone.utc) - timedelta(minutes=OTP_WINDOW_MINUTES)
    recent = db.scalar(select(func.count()).select_from(OtpCode).where(
        OtpCode.email == email, OtpCode.created_at >= since))
    if recent >= s.otp_max_requests:
        raise HTTPException(429, f"Too many codes requested. Wait {OTP_WINDOW_MINUTES} minutes and try again.")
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
    if not hmac.compare_digest(otp.code_hash, hash_otp(email, body.code.strip())):
        db.commit()
        raise HTTPException(400, "Incorrect code")
    otp.used = True
    user = db.scalars(select(User).where(User.email == email)).first()
    if user is not None and not user.is_active:
        db.commit()
        raise HTTPException(403, "This account has been deactivated. Contact the IT Admin.")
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
