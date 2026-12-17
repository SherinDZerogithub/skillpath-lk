import logging
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from fastapi.middleware.cors import CORSMiddleware

from .config import get_settings
from .db import get_db, get_engine
from .routers import admin, auth, careers, marketplace, profile, research

logging.basicConfig(level=logging.INFO)
settings = get_settings()
settings.check_production()

log = logging.getLogger("skillpath")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Push approved prerequisite edges from PostgreSQL into the graph at start-up, so the graph
    always matches the governance records (also needed for the in-memory graph backend)."""
    try:
        from .graph import get_graph
        from .routers.admin import sync_prerequisites
        with Session(get_engine()) as db:
            log.info("Synced %d approved prerequisite edges into the graph", sync_prerequisites(db, get_graph()))
    except Exception as e:  # database not ready yet: the app still starts
        log.warning("Prerequisite sync skipped: %s", e)
    yield


# The interactive API docs are for development; staff use the CGU and IT admin panels in production.
_docs = settings.environment != "production"
app = FastAPI(title=settings.app_name, version="1.0.0", lifespan=lifespan,
              docs_url="/docs" if _docs else None, redoc_url="/redoc" if _docs else None,
              openapi_url="/openapi.json" if _docs else None)
app.add_middleware(CORSMiddleware, allow_origins=settings.cors_origins, allow_credentials=True,
                   allow_methods=["*"], allow_headers=["*"])

for r in (auth.router, profile.router, careers.router, marketplace.router, admin.cgu, admin.it, research.router):
    app.include_router(r, prefix="/api")


@app.get("/api/health")
def health():
    return {"status": "ok", "graph_backend": settings.graph_backend}


@app.get("/api/config")
def public_config():
    return {"allow_paid_sessions": settings.allow_paid_sessions, "research_info_url": settings.research_info_url,
            "research_consent_version": settings.research_consent_version,
            "research_collection": settings.research_collection}


@app.get("/api/demo-status")
def demo_status(db: Session = Depends(get_db)):
    """The UI shows a 'demo data' banner while any synthetic record is loaded."""
    from .models import LearningResource, Listing, PrerequisiteReview, SalaryObservation, User

    counts = {m.__tablename__: db.scalar(select(func.count()).select_from(m).where(m.is_demo.is_(True)))
              for m in (User, PrerequisiteReview, SalaryObservation, LearningResource, Listing)}
    return {"demo_data_loaded": any(counts.values()), "counts": counts}
