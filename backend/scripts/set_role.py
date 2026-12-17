"""Give someone a staff role (or take it away) from the command line.

The first IT Admin and CGU accounts can't be created in the app, because only an IT Admin can change roles.

    python -m scripts.set_role someone@sjp.ac.lk it_admin
    python -m scripts.set_role someone@sjp.ac.lk cgu
    python -m scripts.set_role someone@sjp.ac.lk student

With Docker: docker compose exec backend python -m scripts.set_role someone@sjp.ac.lk it_admin
The account is created if it doesn't exist yet; the person then signs in with the usual e-mail code.
"""
import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sqlalchemy import select  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from app.db import get_engine, init_db  # noqa: E402
from app.models import AuditLog, Role, StudentProfile, User  # noqa: E402
from app.security import is_university_email  # noqa: E402


def set_role(email: str, role: Role) -> str:
    email = email.strip().lower()
    if not is_university_email(email):
        raise SystemExit(f"{email} is not a university address (ALLOWED_EMAIL_DOMAINS).")
    init_db()
    with Session(get_engine()) as db:
        user = db.scalars(select(User).where(User.email == email)).first()
        created = user is None
        if created:
            user = User(email=email)
            db.add(user)
            db.flush()
            db.add(StudentProfile(user_id=user.id))
        old = None if created else user.role
        user.role, user.is_active = role, True
        db.add(AuditLog(actor_id=None, action="account.role", target=str(user.id), detail=f"{role.value} (command line)"))
        db.commit()
    return f"{'Created' if created else 'Updated'} {email}: {old.value if old else 'new account'} -> {role.value}"


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="Set a user's role.")
    ap.add_argument("email")
    ap.add_argument("role", choices=[r.value for r in Role])
    a = ap.parse_args()
    print(set_role(a.email, Role(a.role)))
