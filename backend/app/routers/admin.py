"""Two-tier governance (Objective 3).

* CGU      - reviews career content (prerequisites, salaries, learning resources) and moderates the marketplace.
* IT Admin - manages accounts, roles and departments. IT Admin cannot approve career content, and CGU
             cannot change roles, so the responsibilities stay separated.
"""
from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field, HttpUrl, model_validator
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..db import get_db
from ..graph import get_graph
from ..graph.store import GraphStore
from ..models import (
    AuditLog, Department, LearningResource, Listing, ListingStatus, Message, Milestone, MilestoneStatus, PrerequisiteReview,
    Report, ReviewStatus, Role, SalaryObservation, SessionRequest, SkillSource, StudentProfile, StudentSkill, User,
)
from ..services.gap import compare_careers, skill_gap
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
    if listing.status == ListingStatus.hidden:
        return {"ok": True}   # already hidden (e.g. a second report on it): nothing to change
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
    rows = db.execute(select(User, Department.name).outerjoin(Department, Department.id == User.department_id)
                      .order_by(User.role, User.email)).all()
    return [{"id": u.id, "email": u.email, "full_name": u.full_name, "role": u.role.value, "active": u.is_active,
             "department": department, "is_demo": u.is_demo,
             "created_at": u.created_at.isoformat() if u.created_at else None} for u, department in rows]


@it.get("/departments")
def list_departments(db: Session = Depends(get_db)):
    counts = dict(db.execute(select(User.department_id, func.count(User.id)).where(User.department_id.is_not(None))
                             .group_by(User.department_id)).all())
    return [{"id": d.id, "name": d.name, "faculty": d.faculty, "members": counts.get(d.id, 0)}
            for d in db.scalars(select(Department).order_by(Department.faculty, Department.name))]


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


# ---------- CGU panel: published content, withdrawals, listings, overview ----------

class Withdraw(BaseModel):
    reason: str = Field(min_length=3, max_length=500)


@cgu.get("/overview")
def cgu_overview(db: Session = Depends(get_db)):
    """Counts for the CGU panel's front page."""
    def count(model, *where):
        return db.scalar(select(func.count()).select_from(model).where(*where)) or 0
    pending, approved = ReviewStatus.pending, ReviewStatus.approved
    return {
        "pending": {"prerequisites": count(PrerequisiteReview, PrerequisiteReview.review_status == pending),
                    "salaries": count(SalaryObservation, SalaryObservation.review_status == pending),
                    "resources": count(LearningResource, LearningResource.review_status == pending),
                    "reports": count(Report, Report.status == "open")},
        "published": {"prerequisites": count(PrerequisiteReview, PrerequisiteReview.review_status == approved),
                      "salaries": count(SalaryObservation, SalaryObservation.review_status == approved,
                                        SalaryObservation.is_demo.is_(False)),
                      "resources": count(LearningResource, LearningResource.review_status == approved)},
        "listings": {"active": count(Listing, Listing.status == ListingStatus.active),
                     "hidden": count(Listing, Listing.status == ListingStatus.hidden)},
    }


@cgu.get("/content/{kind}")
def published_content(kind: str, q: str | None = None, limit: int = 200, db: Session = Depends(get_db),
                      graph: GraphStore = Depends(get_graph)):
    """Approved items students can see, newest review first, so CGU staff can check and withdraw them."""
    model = MODELS.get(kind)
    if model is None:
        raise HTTPException(404, "Unknown content type")
    limit = max(1, min(limit, 500))
    rows = db.scalars(select(model).where(model.review_status == ReviewStatus.approved)
                      .order_by(model.reviewed_at.desc().nulls_last(), model.id.desc())).all()
    out = []
    needle = (q or "").strip().lower()
    for row in rows:
        r = row_dict(row)
        if kind == "prerequisites":
            first, second = graph.skill(row.prerequisite_skill_uri), graph.skill(row.dependent_skill_uri)
            occ = graph.occupation(row.scope) if row.scope != "global" else None
            r["summary"] = f"{first.label if first else row.prerequisite_skill_uri} → {second.label if second else row.dependent_skill_uri}"
            r["detail"] = "All careers" if row.scope == "global" else (occ.display_name if occ else row.scope)
        elif kind == "salaries":
            occ = graph.occupation(row.occupation_uri)
            r["summary"] = f"{row.job_title} · {occ.display_name if occ else row.occupation_uri}"
            r["detail"] = f"{row.experience_level} · {row.source_name}"
        else:
            skill = graph.skill(row.skill_uri)
            r["summary"] = row.title
            r["detail"] = f"{skill.label if skill else row.skill_uri} · {row.provider}"
        if needle and needle not in (r["summary"] + " " + r["detail"]).lower():
            continue
        out.append(r)
        if len(out) >= limit:
            break
    return out


@cgu.post("/{kind}/{item_id}/withdraw")
def withdraw(kind: str, item_id: int, body: Withdraw, user: User = Depends(require_role(Role.cgu)),
             db: Session = Depends(get_db), graph: GraphStore = Depends(get_graph)):
    """Take an approved item away from students (outdated salary, dead link, wrong prerequisite).
    It becomes 'rejected', so it stays on record and can't be re-imported silently."""
    model = MODELS.get(kind)
    if model is None:
        raise HTTPException(404, "Unknown content type")
    row = db.scalar(select(model).where(model.id == item_id).with_for_update())
    if row is None:
        raise HTTPException(404, "Not found")
    if row.review_status != ReviewStatus.approved:
        raise HTTPException(409, "Only published items can be withdrawn.")
    row.review_status, row.reviewer_id, row.reviewed_at = ReviewStatus.rejected, user.id, datetime.now(timezone.utc)
    audit(db, user, f"review.{kind}", str(item_id), f"withdrawn | {body.reason.strip()}")
    db.flush()
    if kind == "prerequisites":
        sync_prerequisites(db, graph)   # removing an edge can't create a cycle
    db.commit()
    return {"ok": True}


@cgu.get("/listings")
def moderated_listings(status: str = Query("hidden", pattern="^(hidden|active|closed)$"), db: Session = Depends(get_db),
                       graph: GraphStore = Depends(get_graph)):
    rows = db.execute(select(Listing, User).join(User, User.id == Listing.tutor_id).where(Listing.status == ListingStatus(status))
                      .order_by(Listing.created_at.desc(), Listing.id.desc()).limit(300)).all()
    labels = graph.skills({l.skill_uri for l, _ in rows})
    open_reports = dict(db.execute(select(Report.listing_id, func.count(Report.id)).where(Report.status == "open")
                                   .group_by(Report.listing_id)).all())
    hide_reasons = {log.target: log.detail for log in db.scalars(
        select(AuditLog).where(AuditLog.action == "moderation.hide_listing").order_by(AuditLog.id))}
    return [{"id": l.id, "title": l.title, "description": l.description, "mode": l.mode, "area_label": l.area_label,
             "skill_label": labels[l.skill_uri].label if l.skill_uri in labels else l.skill_uri,
             "tutor_name": u.full_name or u.email, "tutor_email": u.email, "status": l.status.value,
             "created_at": l.created_at.isoformat() if l.created_at else None,
             "open_reports": open_reports.get(l.id, 0), "hide_reason": hide_reasons.get(str(l.id))} for l, u in rows]


@cgu.post("/listings/{listing_id}/unhide")
def unhide_listing(listing_id: int, user: User = Depends(require_role(Role.cgu)), db: Session = Depends(get_db)):
    listing = db.get(Listing, listing_id)
    if listing is None:
        raise HTTPException(404, "Not found")
    if listing.status != ListingStatus.hidden:
        raise HTTPException(409, "This listing is not hidden.")
    listing.status = ListingStatus.closed   # the tutor reopens it themselves when they're ready
    audit(db, user, "moderation.unhide_listing", str(listing_id))
    db.commit()
    return {"ok": True}


# ---------- IT Admin panel: overview, departments, activity log ----------

@it.get("/overview")
def it_overview(db: Session = Depends(get_db)):
    by_role = dict(db.execute(select(User.role, func.count(User.id)).group_by(User.role)).all())
    week_ago = datetime.now(timezone.utc) - timedelta(days=7)
    return {
        "users": db.scalar(select(func.count(User.id))) or 0,
        "active": db.scalar(select(func.count(User.id)).where(User.is_active.is_(True))) or 0,
        "by_role": {r.value: by_role.get(r, 0) for r in Role},
        "new_this_week": db.scalar(select(func.count(User.id)).where(User.created_at >= week_ago)) or 0,
        "demo_users": db.scalar(select(func.count(User.id)).where(User.is_demo.is_(True))) or 0,
        "departments": db.scalar(select(func.count(Department.id))) or 0,
        "listings": db.scalar(select(func.count(Listing.id))) or 0,
    }


class DepartmentPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    faculty: str | None = Field(default=None, min_length=1, max_length=200)


@it.patch("/departments/{department_id}")
def rename_department(department_id: int, body: DepartmentPatch, actor: User = Depends(require_role(Role.it_admin)),
                      db: Session = Depends(get_db)):
    d = db.get(Department, department_id)
    if d is None:
        raise HTTPException(404, "Not found")
    for key, value in body.model_dump(exclude_unset=True, exclude_none=True).items():
        setattr(d, key, value.strip())
    audit(db, actor, "department.update", str(department_id), f"{d.name} | {d.faculty}")
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "A department with that name already exists.")
    return {"ok": True}


@it.delete("/departments/{department_id}")
def delete_department(department_id: int, actor: User = Depends(require_role(Role.it_admin)), db: Session = Depends(get_db)):
    d = db.get(Department, department_id)
    if d is None:
        raise HTTPException(404, "Not found")
    if db.scalar(select(func.count(User.id)).where(User.department_id == department_id)):
        raise HTTPException(409, "People still belong to this department. Move them first.")
    audit(db, actor, "department.delete", str(department_id), d.name)
    db.delete(d)
    db.commit()
    return {"ok": True}


@it.get("/audit")
def audit_log(limit: int = 100, action: str | None = None, db: Session = Depends(get_db)):
    """Recent staff actions (role changes, reviews, moderation), newest first."""
    limit = max(1, min(limit, 500))
    query = select(AuditLog, User.email).outerjoin(User, User.id == AuditLog.actor_id)
    if action:
        query = query.where(AuditLog.action.like(f"{action}%"))
    rows = db.execute(query.order_by(AuditLog.created_at.desc(), AuditLog.id.desc()).limit(limit)).all()
    return [{"id": log.id, "action": log.action, "target": log.target, "detail": log.detail,
             "actor": email or ("command line" if log.actor_id is None else "deleted user"),
             "created_at": log.created_at.isoformat() if log.created_at else None} for log, email in rows]


# ---------- CGU panel: students' career progress (read-only) ----------
# Career guidance needs each student's goal, skills and progress. Private items stay out: messages, postal code,
# GitHub username, consent details and research samples.

def _student_rows(db: Session):
    return db.execute(select(User, StudentProfile, Department.name)
                      .join(StudentProfile, StudentProfile.user_id == User.id)
                      .outerjoin(Department, Department.id == User.department_id)
                      .where(User.role == Role.student, User.is_active.is_(True))
                      .order_by(User.full_name.nulls_last(), User.email)).all()


@cgu.get("/students")
def students(q: str | None = None, department: str | None = None, db: Session = Depends(get_db),
             graph: GraphStore = Depends(get_graph)):
    rows = _student_rows(db)
    pids = [p.id for _, p, _ in rows]
    skills: dict[int, set[str]] = {}
    sources: dict[int, set[str]] = {}
    for pid, uri, source in db.execute(select(StudentSkill.profile_id, StudentSkill.skill_uri, StudentSkill.source)
                                       .where(StudentSkill.profile_id.in_(pids), StudentSkill.confirmed.is_(True))).all() if pids else []:
        skills.setdefault(pid, set()).add(uri)
        if source != SkillSource.manual:
            sources.setdefault(pid, set()).add(source.value)
    done = dict(db.execute(select(Milestone.profile_id, func.count(Milestone.id))
                           .where(Milestone.profile_id.in_(pids), Milestone.status == MilestoneStatus.completed)
                           .group_by(Milestone.profile_id)).all()) if pids else {}
    needle = (q or "").strip().lower()
    occs: dict[str, object] = {}
    out = []
    for u, p, dept in rows:
        if department and dept != department:
            continue
        name = u.full_name or u.email.split("@")[0]
        if needle and needle not in f"{name} {u.email}".lower():
            continue
        uri = p.target_occupation_uri
        if uri and uri not in occs:
            o = graph.occupation(uri)
            occs[uri] = (o, graph.requirements(uri).essential) if o else None
        goal = occs.get(uri) if uri else None
        coverage = None
        if goal:
            essential = goal[1]
            coverage = round(len(essential & skills.get(p.id, set())) / len(essential), 4) if essential else 0.0
        out.append({"id": u.id, "name": name, "email": u.email, "department": dept,
                    "goal": (goal[0].display_name or goal[0].label) if goal else None, "coverage": coverage,
                    "skills": len(skills.get(p.id, set())), "evidence_sources": sorted(sources.get(p.id, set())),
                    "milestones_done": done.get(p.id, 0),
                    "joined": u.created_at.isoformat() if u.created_at else None})
    return out


@cgu.get("/students/{user_id}")
def student_detail(user_id: int, db: Session = Depends(get_db), graph: GraphStore = Depends(get_graph)):
    u = db.get(User, user_id)
    p = db.scalars(select(StudentProfile).where(StudentProfile.user_id == user_id)).first()
    if u is None or p is None or u.role != Role.student:
        raise HTTPException(404, "Student not found")
    dept = db.get(Department, u.department_id) if u.department_id else None
    rows = db.scalars(select(StudentSkill).where(StudentSkill.profile_id == p.id, StudentSkill.confirmed.is_(True))).all()
    known = {r.skill_uri for r in rows}
    by_skill: dict[str, set[str]] = {}
    for r in rows:
        by_skill.setdefault(r.skill_uri, set()).add(r.source.value)
    labels = graph.skills(known)
    occ = graph.occupation(p.target_occupation_uri) if p.target_occupation_uri else None
    gap = skill_gap(graph, occ.uri, known) if occ else None
    missing_labels = graph.skills(set(gap.missing_essential)) if gap else {}
    milestones = db.scalars(select(Milestone).where(Milestone.profile_id == p.id, Milestone.occupation_uri == (occ.uri if occ else ""))).all()
    targets = [o.uri for o in graph.occupations(targets_only=True)]
    top = compare_careers(graph, known, targets)[:3]
    return {
        "id": u.id, "name": u.full_name or u.email.split("@")[0], "email": u.email,
        "department": dept.name if dept else None, "interests": p.riasec_code,
        "joined": u.created_at.isoformat() if u.created_at else None,
        "goal": {"name": occ.display_name or occ.label, "coverage": gap.essential_coverage,
                 "have": len(gap.have_essential), "missing": sorted((missing_labels[m].label if m in missing_labels else m)
                                                                    for m in gap.missing_essential)} if occ else None,
        "milestones": {s: sum(m.status.value == s for m in milestones) for s in ("not_started", "in_progress", "completed")},
        "skills": sorted(({"label": labels[k].label if k in labels else k, "sources": sorted(v)} for k, v in by_skill.items()),
                         key=lambda x: x["label"].lower()),
        "best_matches": [{"name": graph.occupation(r.occupation_uri).display_name or graph.occupation(r.occupation_uri).label, "coverage": r.essential_coverage} for r in top],
    }
