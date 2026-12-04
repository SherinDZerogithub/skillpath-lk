"""Two-tier governance (Objective 3).

* CGU      - reviews career content (prerequisites, salaries, learning resources) and moderates the marketplace.
* IT Admin - manages accounts, roles and departments. IT Admin cannot approve career content, and CGU
             cannot change roles, so the responsibilities stay separated.
"""
from datetime import date, datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, HttpUrl
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..graph import get_graph
from ..graph.store import GraphStore
from ..models import (
    AuditLog, Department, LearningResource, Listing, ListingStatus, PrerequisiteReview, Report, ReviewStatus, Role,
    SalaryObservation, User,
)
from ..security import require_role

cgu = APIRouter(prefix="/cgu", tags=["cgu"], dependencies=[Depends(require_role(Role.cgu))])
it = APIRouter(prefix="/it-admin", tags=["it-admin"], dependencies=[Depends(require_role(Role.it_admin))])


def row_dict(obj) -> dict:
    out = {}
    for c in obj.__table__.columns:
        v = getattr(obj, c.name)
        out[c.name] = v.value if hasattr(v, "value") else (str(v) if isinstance(v, (date, datetime)) else v)
        if c.name in ("min_lkr", "max_lkr", "cost_lkr") and v is not None:
            out[c.name] = float(v)
    return out


def audit(db: Session, actor: User, action: str, target: str, detail: str = ""):
    db.add(AuditLog(actor_id=actor.id, action=action, target=target, detail=detail))


class PrerequisiteIn(BaseModel):
    prerequisite_skill_uri: str
    dependent_skill_uri: str
    scope: str = "global"
    evidence_url: HttpUrl
    evidence_location: str
    rationale: str


class SalaryIn(BaseModel):
    occupation_uri: str
    job_title: str
    experience_level: str
    min_lkr: float | None = None
    max_lkr: float | None = None
    period: str = "month"
    gross_or_net: str = "gross"
    observation_date: date
    location: str | None = None
    source_name: str
    source_url: HttpUrl
    method: str


class ResourceIn(BaseModel):
    title: str
    provider: str
    url: HttpUrl
    skill_uri: str
    is_local: bool = False
    cost_lkr: float | None = None
    page_checked: date | None = None


class Decision(BaseModel):
    status: ReviewStatus


def sync_prerequisites(db: Session, graph: GraphStore) -> int:
    """Push all approved edges to the graph; reject the batch if it would create a cycle."""
    from ..services.roadmap import topological_layers

    rows = db.scalars(select(PrerequisiteReview).where(PrerequisiteReview.review_status == ReviewStatus.approved)).all()
    edges = [(r.prerequisite_skill_uri, r.dependent_skill_uri, r.scope) for r in rows]
    for scope in {e[2] for e in edges} | {"global"}:
        scoped = [(a, b) for a, b, s in edges if s in ("global", scope)]
        topological_layers({n for e in scoped for n in e}, scoped)  # raises PrerequisiteCycle
    graph.replace_prerequisites(edges)
    return len(edges)


@cgu.post("/prerequisites")
def propose_prerequisite(body: PrerequisiteIn, user: User = Depends(require_role(Role.cgu)), db: Session = Depends(get_db),
                         graph: GraphStore = Depends(get_graph)):
    if body.prerequisite_skill_uri == body.dependent_skill_uri:
        raise HTTPException(400, "A skill cannot be its own prerequisite")
    for uri in (body.prerequisite_skill_uri, body.dependent_skill_uri):
        if graph.skill(uri) is None:
            raise HTTPException(404, f"Unknown ESCO skill {uri}")
    row = PrerequisiteReview(**{**body.model_dump(), "evidence_url": str(body.evidence_url)})
    db.add(row)
    db.commit()
    return {"id": row.id}


@cgu.get("/queue")
def review_queue(db: Session = Depends(get_db)):
    pending = ReviewStatus.pending
    return {
        "prerequisites": [row_dict(r) for r in db.scalars(select(PrerequisiteReview).where(PrerequisiteReview.review_status == pending))],
        "salaries": [row_dict(r) for r in db.scalars(select(SalaryObservation).where(SalaryObservation.review_status == pending))],
        "resources": [row_dict(r) for r in db.scalars(select(LearningResource).where(LearningResource.review_status == pending))],
        "reports": [row_dict(r) for r in db.scalars(select(Report).where(Report.status == "open"))],
    }


MODELS = {"prerequisites": PrerequisiteReview, "salaries": SalaryObservation, "resources": LearningResource}


@cgu.post("/{kind}/{item_id}/decision")
def decide(kind: str, item_id: int, body: Decision, user: User = Depends(require_role(Role.cgu)),
           db: Session = Depends(get_db), graph: GraphStore = Depends(get_graph)):
    model = MODELS.get(kind)
    if model is None:
        raise HTTPException(404, "Unknown review type")
    row = db.get(model, item_id)
    if row is None:
        raise HTTPException(404, "Not found")
    row.review_status, row.reviewer_id, row.reviewed_at = body.status, user.id, datetime.now(timezone.utc)
    audit(db, user, f"review.{kind}", str(item_id), body.status.value)
    db.flush()
    if kind == "prerequisites":
        from ..services.roadmap import PrerequisiteCycle
        try:
            sync_prerequisites(db, graph)
        except PrerequisiteCycle as e:
            db.rollback()
            raise HTTPException(409, str(e))
    db.commit()
    return {"ok": True}


@cgu.post("/salaries")
def add_salary(body: SalaryIn, db: Session = Depends(get_db)):
    row = SalaryObservation(**{**body.model_dump(), "source_url": str(body.source_url)})
    db.add(row)
    db.commit()
    return {"id": row.id}


@cgu.post("/resources")
def add_resource(body: ResourceIn, db: Session = Depends(get_db)):
    row = LearningResource(**{**body.model_dump(), "url": str(body.url)})
    db.add(row)
    db.commit()
    return {"id": row.id}


@cgu.post("/listings/{listing_id}/hide")
def hide_listing(listing_id: int, user: User = Depends(require_role(Role.cgu)), db: Session = Depends(get_db)):
    listing = db.get(Listing, listing_id)
    if listing is None:
        raise HTTPException(404, "Not found")
    listing.status = ListingStatus.hidden
    audit(db, user, "moderation.hide_listing", str(listing_id))
    db.commit()
    return {"ok": True}


@cgu.post("/reports/{report_id}")
def close_report(report_id: int, outcome: str, user: User = Depends(require_role(Role.cgu)), db: Session = Depends(get_db)):
    r = db.get(Report, report_id)
    if r is None or outcome not in ("actioned", "dismissed"):
        raise HTTPException(400, "Unknown report or outcome")
    r.status, r.handled_by = outcome, user.id
    audit(db, user, "moderation.report", str(report_id), outcome)
    db.commit()
    return {"ok": True}


class RoleIn(BaseModel):
    role: Role


@it.get("/users")
def users(db: Session = Depends(get_db)):
    return [{"id": u.id, "email": u.email, "role": u.role.value, "active": u.is_active} for u in db.scalars(select(User))]


@it.post("/users/{user_id}/role")
def set_role(user_id: int, body: RoleIn, actor: User = Depends(require_role(Role.it_admin)), db: Session = Depends(get_db)):
    u = db.get(User, user_id)
    if u is None:
        raise HTTPException(404, "Not found")
    u.role = body.role
    audit(db, actor, "account.role", str(user_id), body.role.value)
    db.commit()
    return {"ok": True}


@it.post("/users/{user_id}/active")
def set_active(user_id: int, active: bool, actor: User = Depends(require_role(Role.it_admin)), db: Session = Depends(get_db)):
    u = db.get(User, user_id)
    if u is None:
        raise HTTPException(404, "Not found")
    u.is_active = active
    audit(db, actor, "account.active", str(user_id), str(active))
    db.commit()
    return {"ok": True}


@it.post("/departments")
def add_department(name: str, faculty: str, db: Session = Depends(get_db)):
    d = Department(name=name, faculty=faculty)
    db.add(d)
    db.commit()
    return {"id": d.id}
