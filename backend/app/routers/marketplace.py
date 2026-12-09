"""Objective 4: university-verified peer skill marketplace with approximate location filtering."""
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Response
from fastapi.responses import JSONResponse
from geoalchemy2.functions import ST_Distance, ST_DWithin
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..config import get_settings
from ..graph import get_graph
from ..graph.store import GraphStore
from ..models import (
    Department, Listing, ListingStatus, Message, PostalLocation, Report, RequestStatus, SessionRequest, StudentProfile, User,
)
from ..security import current_user

router = APIRouter(prefix="/marketplace", tags=["marketplace"])


def public_name(user: User) -> str:
    return (user.full_name or "").strip().split(maxsplit=1)[0] if (user.full_name or "").strip() else "A SkillPath student"


def _public_people(db: Session, user_ids: set[int]):
    if not user_ids:
        return {}
    rows = db.execute(select(User, Department.name, StudentProfile.avatar_colour)
                      .outerjoin(Department, Department.id == User.department_id)
                      .outerjoin(StudentProfile, StudentProfile.user_id == User.id)
                      .where(User.id.in_(user_ids))).all()
    return {u.id: {"name": public_name(u), "department": department,
                   "avatar_colour": avatar_colour or "sun"}
            for u, department, avatar_colour in rows}


class ListingIn(BaseModel):
    skill_uri: str
    title: str = Field(max_length=200)
    description: str = Field(max_length=4000)
    price_lkr: float = Field(ge=0, le=100000)
    mode: str = Field(pattern="^(online|in_person|both)$")


class RequestIn(BaseModel):
    note: str | None = Field(default=None, max_length=1000)
    proposed_time: datetime | None = None


class MessageIn(BaseModel):
    body: str = Field(min_length=1, max_length=2000)


class ReportIn(BaseModel):
    reason: str = Field(min_length=5, max_length=1000)
    listing_id: int | None = None
    message_id: int | None = None


def _postal(db: Session, user: User) -> PostalLocation | None:
    p = db.scalars(select(StudentProfile).where(StudentProfile.user_id == user.id)).first()
    if not p or not p.postal_code:
        return None
    return db.scalars(select(PostalLocation).where(PostalLocation.postal_code == p.postal_code)).first()


def _point_of(loc: PostalLocation):
    """SQL expression for a postal location's point (keeps geography values inside PostGIS)."""
    return select(PostalLocation.point).where(PostalLocation.id == loc.id).scalar_subquery()


@router.get("/location")
def marketplace_location(user: User = Depends(current_user), db: Session = Depends(get_db)):
    p = db.scalars(select(StudentProfile).where(StudentProfile.user_id == user.id)).first()
    if not p or not p.postal_code:
        return {"status": "missing", "area_label": None}
    loc = _postal(db, user)
    if loc is None:
        return {"status": "unknown", "area_label": None}
    return {"status": "ok", "area_label": f"{loc.place_name}, {loc.district}"}


@router.post("/listings")
def create_listing(body: ListingIn, user: User = Depends(current_user), db: Session = Depends(get_db),
                   graph: GraphStore = Depends(get_graph)):
    if not get_settings().allow_paid_sessions and body.price_lkr > 0:
        raise HTTPException(422, "Peer sessions are free during the test period.")
    if graph.skill(body.skill_uri) is None:
        raise HTTPException(404, "Unknown ESCO skill")
    loc = _postal(db, user)
    listing = Listing(tutor_id=user.id, **body.model_dump(),
                      area=_point_of(loc) if loc else None, area_label=f"{loc.place_name}, {loc.district}" if loc else None)
    db.add(listing)
    db.commit()
    return {"id": listing.id}


@router.get("/listings")
def search_listings(response: Response, skill_uri: str | None = None, max_price_lkr: float | None = None, within_km: float | None = None,
                    user: User = Depends(current_user), db: Session = Depends(get_db),
                    graph: GraphStore = Depends(get_graph)):
    q = select(Listing).where(Listing.status == ListingStatus.active, Listing.tutor_id != user.id)
    if not get_settings().allow_paid_sessions:
        q = q.where(Listing.price_lkr == 0)
    if skill_uri:
        q = q.where(Listing.skill_uri == skill_uri)
    if max_price_lkr is not None:
        q = q.where(Listing.price_lkr <= max_price_lkr)
    me = _postal(db, user)
    if within_km is not None and me is None:
        response.headers["X-Distance-Filter"] = "ignored"
    dist = None
    if me is not None:
        here = _point_of(me)
        dist = ST_Distance(Listing.area, here)
        q = q.add_columns(dist.label("distance_m"))
        if within_km is not None:
            q = q.where(or_(Listing.mode == "online", ST_DWithin(Listing.area, here, within_km * 1000)))
        q = q.order_by(dist.asc().nulls_last())
    rows = db.execute(q.limit(100)).all()
    labels = graph.skills({r[0].skill_uri for r in rows})
    tutor_ids = {r[0].tutor_id for r in rows}
    people = _public_people(db, tutor_ids)
    completed = dict(db.execute(select(Listing.tutor_id, func.count(SessionRequest.id))
        .join(SessionRequest, SessionRequest.listing_id == Listing.id)
        .where(Listing.tutor_id.in_(tutor_ids), SessionRequest.status == RequestStatus.completed)
        .group_by(Listing.tutor_id)).all()) if tutor_ids else {}
    return [{
        "id": l.id, "title": l.title, "description": l.description, "price_lkr": float(l.price_lkr), "mode": l.mode,
        "skill_uri": l.skill_uri, "skill_label": labels[l.skill_uri].label if l.skill_uri in labels else l.skill_uri,
        "area_label": l.area_label,
        "tutor": {**people.get(l.tutor_id, {"name": "A SkillPath student", "department": None, "avatar_colour": "sun"}),
                  "sessions_completed": completed.get(l.tutor_id, 0)},
        "distance_km": round(r[1] / 1000, 1) if dist is not None and len(r) > 1 and r[1] is not None else None,
    } for r in rows for l in [r[0]]]


@router.post("/listings/{listing_id}/requests")
def request_session(listing_id: int, body: RequestIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    listing = db.get(Listing, listing_id)
    if listing is None or listing.status != ListingStatus.active:
        raise HTTPException(404, "Listing not available")
    if not get_settings().allow_paid_sessions and listing.price_lkr > 0:
        raise HTTPException(404, "Listing not available")
    if listing.tutor_id == user.id:
        raise HTTPException(400, "You cannot request your own listing")
    existing = db.scalars(select(SessionRequest).where(
        SessionRequest.listing_id == listing_id,
        SessionRequest.learner_id == user.id,
        SessionRequest.status.in_([RequestStatus.requested, RequestStatus.accepted]),
    )).first()
    if existing is not None:
        return JSONResponse(status_code=409, content={
            "detail": "You already have an open request for this session.", "request_id": existing.id,
        })
    req = SessionRequest(listing_id=listing_id, learner_id=user.id, **body.model_dump())
    db.add(req)
    db.commit()
    return {"id": req.id}


def _request_for_participant(db: Session, request_id: int, user: User) -> tuple[SessionRequest, Listing]:
    req = db.get(SessionRequest, request_id)
    if req is None:
        raise HTTPException(404, "Request not found")
    listing = db.get(Listing, req.listing_id)
    if user.id not in (req.learner_id, listing.tutor_id):
        raise HTTPException(403, "Not your request")
    return req, listing


@router.get("/requests")
def my_requests(user: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.execute(select(SessionRequest, Listing).join(Listing, Listing.id == SessionRequest.listing_id).where(
        or_(SessionRequest.learner_id == user.id, Listing.tutor_id == user.id))).all()
    newest = dict(db.execute(select(Message.request_id, func.max(Message.id)).group_by(Message.request_id)).all())
    other_ids = {l.tutor_id if r.learner_id == user.id else r.learner_id for r, l in rows}
    people = _public_people(db, other_ids)
    return [{"id": r.id, "listing_id": l.id, "listing_title": l.title, "status": r.status.value,
             "price_lkr": float(l.price_lkr),
             "role": "tutor" if l.tutor_id == user.id else "learner", "note": r.note,
             "other_name": people.get(l.tutor_id if r.learner_id == user.id else r.learner_id, {}).get("name", "A SkillPath student"),
             "other_avatar_colour": people.get(l.tutor_id if r.learner_id == user.id else r.learner_id, {}).get("avatar_colour", "sun"),
             "newest_message_id": newest.get(r.id)} for r, l in rows]


@router.post("/requests/{request_id}/status")
def set_request_status(request_id: int, status: RequestStatus, user: User = Depends(current_user),
                       db: Session = Depends(get_db)):
    req, listing = _request_for_participant(db, request_id, user)
    tutor_only = {RequestStatus.accepted, RequestStatus.declined, RequestStatus.completed}
    if status in tutor_only and user.id != listing.tutor_id:
        raise HTTPException(403, "Only the tutor can do that")
    if status == RequestStatus.cancelled and user.id != req.learner_id:
        raise HTTPException(403, "Only the learner can cancel")
    req.status = status
    db.commit()
    return {"ok": True}


@router.get("/requests/{request_id}/messages")
def messages(request_id: int, after_id: int | None = None, user: User = Depends(current_user), db: Session = Depends(get_db)):
    _request_for_participant(db, request_id, user)
    query = select(Message).where(Message.request_id == request_id)
    if after_id is not None:
        query = query.where(Message.id > after_id)
    rows = db.scalars(query.order_by(Message.id))
    return [{"id": m.id, "mine": m.sender_id == user.id,
             "body": "[message deleted]" if m.deleted else m.body, "created_at": m.created_at} for m in rows]


@router.post("/requests/{request_id}/messages")
def send_message(request_id: int, body: MessageIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    req, _ = _request_for_participant(db, request_id, user)
    if req.status in (RequestStatus.declined, RequestStatus.cancelled):
        raise HTTPException(400, "This request is closed")
    m = Message(request_id=request_id, sender_id=user.id, body=body.body)
    db.add(m)
    db.commit()
    return {"id": m.id}


@router.post("/reports")
def report(body: ReportIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if not (body.listing_id or body.message_id):
        raise HTTPException(400, "Say what you are reporting")
    r = Report(reporter_id=user.id, **body.model_dump())
    db.add(r)
    db.commit()
    return {"id": r.id}
