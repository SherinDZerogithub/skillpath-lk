from collections.abc import Iterator

from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from .config import get_settings


class Base(DeclarativeBase):
    pass


_engine = None
_SessionLocal = None


def get_engine():
    global _engine, _SessionLocal
    if _engine is None:
        _engine = create_engine(get_settings().database_url, pool_pre_ping=True)
        _SessionLocal = sessionmaker(bind=_engine, expire_on_commit=False)
    return _engine


def get_db() -> Iterator[Session]:
    get_engine()
    db = _SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db() -> None:
    """Create PostGIS extension and all tables (use Alembic migrations once the schema settles)."""
    from sqlalchemy import text

    from . import models  # noqa: F401  (register models)

    engine = get_engine()
    with engine.begin() as conn:
        conn.execute(text("CREATE EXTENSION IF NOT EXISTS postgis"))
        Base.metadata.create_all(conn)
        # until Alembic is added
        conn.execute(text("ALTER TYPE role ADD VALUE IF NOT EXISTS 'researcher'"))
        conn.execute(text("ALTER TABLE otp_codes ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now()"))
        conn.execute(text("ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS avatar_colour VARCHAR(10)"))
        conn.execute(text("ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS research_consent_at TIMESTAMPTZ NULL"))
        conn.execute(text("ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS research_consent_version VARCHAR(20) NULL"))
        conn.execute(text("ALTER TABLE messages ADD COLUMN IF NOT EXISTS deleted BOOLEAN DEFAULT FALSE"))
        conn.execute(text("ALTER TABLE messages ALTER COLUMN sender_id DROP NOT NULL"))
        conn.execute(text("ALTER TABLE audit_log ALTER COLUMN actor_id DROP NOT NULL"))
        conn.execute(text("ALTER TABLE learning_resources ADD COLUMN IF NOT EXISTS suggested_by INTEGER REFERENCES users(id) ON DELETE SET NULL"))
        conn.execute(text("ALTER TABLE learning_resources ADD COLUMN IF NOT EXISTS note TEXT"))
        conn.execute(text("ALTER TABLE prerequisite_reviews ADD COLUMN IF NOT EXISTS proposed_by INTEGER REFERENCES users(id) ON DELETE SET NULL"))
        conn.execute(text("ALTER TABLE prerequisite_reviews ADD COLUMN IF NOT EXISTS submitted_by INTEGER REFERENCES users(id) ON DELETE SET NULL"))
        conn.execute(text("ALTER TABLE salary_observations ADD COLUMN IF NOT EXISTS submitted_by INTEGER REFERENCES users(id) ON DELETE SET NULL"))
        conn.execute(text("ALTER TABLE learning_resources ADD COLUMN IF NOT EXISTS submitted_by INTEGER REFERENCES users(id) ON DELETE SET NULL"))
