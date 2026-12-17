"""Two-tier governance (Objective 3).

* CGU      - reviews career content (prerequisites, salaries, learning resources) and moderates the marketplace.
* IT Admin - manages accounts, roles and departments. IT Admin cannot approve career content, and CGU
             cannot change roles, so the responsibilities stay separated.
"""
from datetime import date, datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field, HttpUrl, model_validator
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..db import get_db
from ..graph import get_graph
from ..graph.store import GraphStore
from ..models import (
    AuditLog, Department, LearningResource, Listing, ListingStatus, Message, PrerequisiteReview, Report, ReviewStatus, Role,
    SalaryObservation, SessionRequest, User,
)
from ..security import require_role
from .marketplace import public_name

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


# Field limits match the database columns, so bad input is a 422 instead of a database error (500).
class PrerequisiteIn(BaseModel):
    prerequisite_skill_uri: str = Field(max_length=300)
    dependent_skill_uri: str = Field(max_length=300)
    scope: str = Field(default="global", max_length=300)   # "global" or a target occupation URI
    evidence_url: HttpUrl
    evidence_location: str = Field(max_length=200)
    rationale: str = Field(max_length=4000)


class SalaryIn(BaseModel):
    occupation_uri: str = Field(max_length=300)
    job_title: str = Field(min_length=1, max_length=200)
    experience_level: str = Field(pattern="^(entry|mid|senior)$")
    min_lkr: float | None = Field(default=None, ge=0, le=9_999_999_999)
    max_lkr: float | None = Field(default=None, ge=0, le=9_999_999_999)
    period: str = Field(default="month", pattern="^(month|year)$")
    gross_or_net: str = Field(default="gross", pattern="^(gross|net)$")
    observation_date: date
    location: str | None = Field(default=None, max_length=100)
    source_name: str = Field(min_length=1, max_length=200)
    source_url: HttpUrl
    method: str = Field(pattern="^(job_ad|official_statistic|survey|other)$")

    @model_validator(mode="after")
    def _range(self):
        if self.min_lkr is None and self.max_lkr is None:
            raise ValueError("Give a minimum or a maximum salary")
        if self.min_lkr is not None and self.max_lkr is not None and self.min_lkr > self.max_lkr:
            raise ValueError("The minimum salary is higher than the maximum")
        if self.observation_date > date.today():
            raise ValueError("The observation date is in the future")
        return self


class ResourceIn(BaseModel):
    title: str = Field(min_length=1, max_length=300)
    provider: str = Field(min_length=1, max_length=200)
    url: HttpUrl
    skill_uri: str = Field(max_length=300)
    is_local: bool = False
    cost_lkr: float | None = Field(default=None, ge=0, le=9_999_999_999)
    page_checked: date | None = None


class Decision(BaseModel):
    status: ReviewStatus
    reason: str | None = Field(default=None, max_length=500)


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
    if body.scope != "global" and graph.occupation(body.scope) is None:
        raise HTTPException(404, "Unknown career scope: use \"global\" or a career's ESCO URI")
    evidence_url = str(body.evidence_url)
    if len(evidence_url) > 500:
        raise HTTPException(422, "Evidence link must be 500 characters or fewer")
    row = PrerequisiteReview(**{**body.model_dump(), "evidence_url": evidence_url}, proposed_by=user.id, submitted_by=user.id)
    db.add(row)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "This prerequisite has already been proposed for that scope.")
    return {"id": row.id}


@cgu.get("/queue")
def review_queue(db: Session = Depends(get_db), graph: GraphStore = Depends(get_graph)):
    pending = ReviewStatus.pending
    prereqs = [row_dict(r) for r in db.scalars(select(PrerequisiteReview).where(PrerequisiteReview.review_status == pending))]
    for r in prereqs:
        r["prerequisite_label"] = (graph.skill(r["prerequisite_skill_uri"]) or type("S", (), {"label": r["prerequisite_skill_uri"]})()).label
        r["dependent_label"] = (graph.skill(r["dependent_skill_uri"]) or type("S", (), {"label": r["dependent_skill_uri"]})()).label
        occ = graph.occupation(r["scope"])
        r["scope_label"] = "All careers" if r["scope"] == "global" else (occ.display_name if occ else r["scope"])
        submitter = db.get(User, r["proposed_by"] or r["submitted_by"]) if (r["proposed_by"] or r["submitted_by"]) else None
        r["submitted_by_name"] = (submitter.full_name or submitter.email) if submitter else None
    salaries = [row_dict(r) for r in db.scalars(select(SalaryObservation).where(SalaryObservation.review_status == pending))]
    for r in salaries:
        occ = graph.occupation(r["occupation_uri"])
        r["occupation_display_name"] = occ.display_name if occ else r["occupation_uri"]
        proposer = db.get(User, r["submitted_by"]) if r["submitted_by"] else None
        r["submitted_by_name"] = (proposer.full_name or proposer.email) if proposer else None
    resources = [row_dict(r) for r in db.scalars(select(LearningResource).where(LearningResource.review_status == pending))]
    for r in resources:
        skill = graph.skill(r["skill_uri"])
        r["skill_label"] = skill.label if skill else r["skill_uri"]
        proposer_id = r["submitted_by"] or r["suggested_by"]
        proposer = db.get(User, proposer_id) if proposer_id else None
        r["submitted_by_name"] = (proposer.full_name or proposer.email) if proposer else None
        proposer = db.get(User, r["suggested_by"]) if r["suggested_by"] else None
        r["suggested_by_name"] = (proposer.full_name or proposer.email) if proposer else None
        r["suggested_by_role"] = ("CGU staff" if proposer.role == Role.cgu else "Student") if proposer else None
    reports = [row_dict(r) for r in db.scalars(select(Report).where(Report.status == "open"))]
    for r in reports:
        message = db.get(Message, r["message_id"]) if r["message_id"] else None
        request = db.get(SessionRequest, message.request_id) if message else None
        listing_id = r["listing_id"] or (request.listing_id if request else None)
        listing = db.get(Listing, listing_id) if listing_id else None
        tutor = db.get(User, listing.tutor_id) if listing else None
        reporter = db.get(User, r["reporter_id"])
        r.update(listing_id=listing_id, listing_title=listing.title if listing else None,
                 tutor_public_name=public_name(tutor) if tutor else None,
                 message_body=message.body if message and not message.deleted else None,
                 reporter_name=(reporter.full_name or reporter.email) if reporter else None)
    return {
        "prerequisites": prereqs, "salaries": salaries, "resources": resources, "reports": reports,
    }


@cgu.get("/history")
def review_history(limit: int = 50, db: Session = Depends(get_db), graph: GraphStore = Depends(get_graph)):
    limit = max(1, min(limit, 200))
    logs = db.scalars(select(AuditLog).where(AuditLog.action.like("review.%"))
                      .order_by(AuditLog.created_at.desc(), AuditLog.id.desc()).limit(limit)).all()
    result = []
    for log in logs:
        kind = log.action.removeprefix("review.")
        try:
            item_id = int(log.target or "")
        except ValueError:
            item_id = None
        model = MODELS.get(kind)
        row = db.get(model, item_id) if model and item_id is not None else None
        reviewer = db.get(User, log.actor_id) if log.actor_id else None
        if row is None:
            summary = f"{kind.title()} #{log.target or 'unknown'}"
        elif kind == "prerequisites":
            first = graph.skill(row.prerequisite_skill_uri)
            second = graph.skill(row.dependent_skill_uri)
            summary = f"{first.label if first else row.prerequisite_skill_uri} → {second.label if second else row.dependent_skill_uri}"
        elif kind == "salaries":
            occ = graph.occupation(row.occupation_uri)
            summary = f"{row.job_title} · {occ.display_name if occ else row.occupation_uri}"
        else:
            skill = graph.skill(row.skill_uri)
            summary = f"{row.title} · {skill.label if skill else row.skill_uri}"
        result.append({"id": log.id, "kind": kind, "target": log.target, "status": (log.detail or "").split(" | ", 1)[0],
                       "reason": (log.detail or "").partition(" | ")[2] or None, "summary": summary,
                       "reviewer_name": (reviewer.full_name or reviewer.email) if reviewer else "Deleted user",
                       "created_at": log.created_at.isoformat() if log.created_at else None})
    return result


MODELS = {"prerequisites": PrerequisiteReview, "salaries": SalaryObservation, "resources": LearningResource}


@cgu.post("/{kind}/{item_id}/decision")
def decide(kind: str, item_id: int, body: Decision, user: User = Depends(require_role(Role.cgu)),
           db: Session = Depends(get_db), graph: GraphStore = Depends(get_graph)):
    if body.status == ReviewStatus.pending:
        raise HTTPException(422, "A review decision must approve or reject the item")
    model = MODELS.get(kind)
    if model is None:
        raise HTTPException(404, "Unknown review type")
    row = db.scalar(select(model).where(model.id == item_id).with_for_update())
    if row is None:
        raise HTTPException(404, "Not found")
    if row.review_status != ReviewStatus.pending:
        raise HTTPException(409, "Already decided by someone else. Refresh the queue.")
    submitter_id = (getattr(row, "proposed_by", None) or getattr(row, "suggested_by", None)
                    or getattr(row, "submitted_by", None))
    if submitter_id == user.id:
        raise HTTPException(403, "You can't approve your own submission.")
    row.review_status, row.reviewer_id, row.reviewed_at = body.status, user.id, datetime.now(timezone.utc)
    detail = body.status.value + (f" | {body.reason.strip()}" if body.reason and body.reason.strip() else "")
    audit(db, user, f"review.{kind}", str(item_id), detail)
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
def add_salary(body: SalaryIn, user: User = Depends(require_role(Role.cgu)), db: Session = Depends(get_db),
               graph: GraphStore = Depends(get_graph)):
    if graph.occupation(body.occupation_uri) is None:
        raise HTTPException(404, "Unknown occupation")
    source_url = str(body.source_url)
    if len(source_url) > 500:
        raise HTTPException(422, "Source link must be 500 characters or fewer")
    row = SalaryObservation(**{**body.model_dump(), "source_url": source_url}, submitted_by=user.id)
    db.add(row)
    db.commit()
    return {"id": row.id}


@cgu.post("/resources")
def add_resource(body: ResourceIn, user: User = Depends(require_role(Role.cgu)), db: Session = Depends(get_db),
                 graph: GraphStore = Depends(get_graph)):
    if graph.skill(body.skill_uri) is None:
        raise HTTPException(404, "Unknown ESCO skill")
    url = str(body.url)
    if len(url) > 500:
        raise HTTPException(422, "Resource link must be 500 characters or fewer")
    row = LearningResource(**{**body.model_dump(), "url": url}, submitted_by=user.id)
    db.add(row)
    db.commit()
    return {"id": row.id}


class HideListingIn(BaseModel):
    reason: str | None = Field(default=None, max_length=500)


@cgu.post("/listings/{listing_id}/hide")
def hide_listing(listing_id: int, body: HideListingIn | None = None, user: User = Depends(require_role(Role.cgu)), db: Session = Depends(get_db)):
    listing = db.get(Listing, listing_id)
    if listing is None:
        raise HTTPException(404, "Not found")
    listing.status = ListingStatus.hidden
    reason = body.reason.strip()[:500] if body and body.reason else ""
    audit(db, user, "moderation.hide_listing", str(listing_id), reason or None)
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


LAST_IT_ADMIN = "This is the last active IT admin account."


def _ensure_not_last_it_admin(db: Session, target: User):
    """Refuse to remove the last active IT admin, or nobody could manage accounts any more.

    The active IT admin rows are locked, so two admins demoting each other at the same time can't
    both succeed: the second waits for the first to commit, then sees one fewer admin."""
    ids = db.scalars(
        select(User.id).where(User.role == Role.it_admin, User.is_active.is_(True)).order_by(User.id).with_for_update()
    ).all()
    if target.id in ids and len(ids) <= 1:
        raise HTTPException(409, LAST_IT_ADMIN)


@it.post("/users/{user_id}/role")
def set_role(user_id: int, body: RoleIn, actor: User = Depends(require_role(Role.it_admin)), db: Session = Depends(get_db)):
    u = db.get(User, user_id)
    if u is None:
        raise HTTPException(404, "Not found")
    if user_id == actor.id and body.role != Role.it_admin:
        raise HTTPException(409, "You can't change your own role.")
    if u.role == body.role:
        return {"ok": True}
    if u.role == Role.it_admin and u.is_active:
        _ensure_not_last_it_admin(db, u)
    u.role = body.role
    audit(db, actor, "account.role", str(user_id), body.role.value)
    db.commit()
    return {"ok": True}


@it.post("/users/{user_id}/active")
def set_active(user_id: int, active: bool, actor: User = Depends(require_role(Role.it_admin)), db: Session = Depends(get_db)):
    u = db.get(User, user_id)
    if u is None:
        raise HTTPException(404, "Not found")
    if user_id == actor.id and not active:
        raise HTTPException(409, "You can't deactivate your own account.")
    if u.is_active == active:
        return {"ok": True}
    if not active and u.role == Role.it_admin:
        _ensure_not_last_it_admin(db, u)
    u.is_active = active
    audit(db, actor, "account.active", str(user_id), str(active))
    db.commit()
    return {"ok": True}


@it.post("/departments")
def add_department(name: str = Query(min_length=1, max_length=200), faculty: str = Query(min_length=1, max_length=200),
                   db: Session = Depends(get_db)):
    d = Department(name=name.strip(), faculty=faculty.strip())
    db.add(d)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "A department with that name already exists.")
    return {"id": d.id}
