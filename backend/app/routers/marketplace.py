"""Objective 4: university-verified peer skill marketplace with approximate location filtering."""
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Response
from fastapi.responses import JSONResponse
from geoalchemy2.functions import ST_Distance, ST_DWithin
from pydantic import BaseModel, Field, field_validator
from pydantic_core import PydanticCustomError
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..config import get_settings
from ..graph import get_graph
from ..graph.store import GraphStore
from ..models import (
    Department, Listing, ListingStatus, Message, Notification, PostalLocation, Report, RequestStatus, Role, SessionRequest, StudentProfile, StudentSkill, User,
)
from ..security import current_user

router = APIRouter(prefix="/marketplace", tags=["marketplace"])

# Roles that may open any listing (to review reports), whatever its status.
MODERATOR_ROLES = {Role.cgu, Role.it_admin}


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
    skill_uri: str = Field(max_length=300)
    title: str = Field(min_length=1, max_length=200)
    description: str = Field(min_length=1, max_length=4000)
    price_lkr: float = Field(ge=0, le=100000)
    mode: str = Field(pattern="^(online|in_person|both)$")


class ListingPatch(BaseModel):
    title: str | None = Field(default=None, max_length=200)
    description: str | None = Field(default=None, max_length=4000)
    price_lkr: float | None = Field(default=None, ge=0, le=100000)
    mode: str | None = Field(default=None, pattern="^(online|in_person|both)$")
    status: str | None = Field(default=None, pattern="^(active|closed)$")


# How far a learner's clock may run ahead of the server's before a "now" time counts as past,
# and how far ahead a session may be proposed.
PROPOSED_TIME_DRIFT = timedelta(minutes=5)
PROPOSED_TIME_HORIZON = timedelta(days=180)


class RequestIn(BaseModel):
    note: str | None = Field(default=None, max_length=1000)
    proposed_time: datetime | None = None

    @field_validator("proposed_time")
    @classmethod
    def _check_proposed_time(cls, value: datetime | None) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is None or value.utcoffset() is None:
            raise PydanticCustomError("proposed_time", "Send the time with a timezone.")
        now = datetime.now(timezone.utc)
        if value < now - PROPOSED_TIME_DRIFT:
            raise PydanticCustomError("proposed_time", "Pick a time in the future.")
        if value > now + PROPOSED_TIME_HORIZON:
            raise PydanticCustomError("proposed_time", "Pick a time within the next 6 months.")
        return value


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


def _teaching_stats(db: Session, tutor_ids: set[int]) -> dict[int, tuple[int, int]]:
    """{tutor id: (different students taught, sessions completed)}, over all of a tutor's listings. Students are
    counted once each, so repeating sessions with the same friend doesn't make a tutor look more popular."""
    if not tutor_ids:
        return {}
    rows = db.execute(select(Listing.tutor_id, func.count(SessionRequest.learner_id.distinct()), func.count(SessionRequest.id))
                      .join(SessionRequest, SessionRequest.listing_id == Listing.id)
                      .where(Listing.tutor_id.in_(tutor_ids), SessionRequest.status == RequestStatus.completed)
                      .group_by(Listing.tutor_id)).all()
    return {tutor_id: (students, sessions) for tutor_id, students, sessions in rows}


def _listings_out(db: Session, graph: GraphStore, rows: list[tuple[Listing, float | None]]) -> list[dict]:
    """Public JSON for listings, given (listing, distance in metres or None) pairs. Batches the lookups."""
    labels = graph.skills({l.skill_uri for l, _ in rows})
    tutor_ids = {l.tutor_id for l, _ in rows}
    people = _public_people(db, tutor_ids)
    stats = _teaching_stats(db, tutor_ids)
    profile_sources = {(profile_user_id, skill_uri): source.value for profile_user_id, skill_uri, source in db.execute(
        select(StudentProfile.user_id, StudentSkill.skill_uri, StudentSkill.source)
        .join(StudentSkill, StudentSkill.profile_id == StudentProfile.id)
        .where(StudentProfile.user_id.in_(tutor_ids), StudentSkill.confirmed.is_(True))).all()} if tutor_ids else {}
    return [{
        "id": l.id, "title": l.title, "description": l.description, "price_lkr": float(l.price_lkr), "mode": l.mode,
        "skill_uri": l.skill_uri, "skill_label": labels[l.skill_uri].label if l.skill_uri in labels else l.skill_uri,
        "skill_profile_source": profile_sources.get((l.tutor_id, l.skill_uri)),
        "area_label": l.area_label,
        "tutor": {**people.get(l.tutor_id, {"name": "A SkillPath student", "department": None, "avatar_colour": "sun"}),
                  "students_taught": stats.get(l.tutor_id, (0, 0))[0],
                  "sessions_completed": stats.get(l.tutor_id, (0, 0))[1]},
        "distance_km": round(distance_m / 1000, 1) if distance_m is not None else None,
    } for l, distance_m in rows]


def _listing_out(db: Session, graph: GraphStore, user: User, listing: Listing, distance_m: float | None) -> dict:
    """Public JSON for one listing; the same fields search_listings returns for each row."""
    return _listings_out(db, graph, [(listing, distance_m)])[0]


@router.get("/location")
def marketplace_location(user: User = Depends(current_user), db: Session = Depends(get_db)):
    p = db.scalars(select(StudentProfile).where(StudentProfile.user_id == user.id)).first()
    if not p or not p.postal_code:
        return {"status": "missing", "area_label": None}
    loc = _postal(db, user)
    if loc is None:
        return {"status": "unknown", "area_label": None}
    return {"status": "ok", "area_label": f"{loc.place_name}, {loc.district}"}


@router.get("/locations")
def marketplace_locations(user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Places that currently have an active in-person peer session."""
    query = select(Listing.area_label).where(
        Listing.status == ListingStatus.active,
        Listing.tutor_id != user.id,
        Listing.mode.in_(["in_person", "both"]),
        Listing.area_label.is_not(None),
    )
    if not get_settings().allow_paid_sessions:
        query = query.where(Listing.price_lkr == 0)
    return db.scalars(query.distinct().order_by(Listing.area_label)).all()


@router.get("/popular")
def popular_tutors(user: User = Depends(current_user), db: Session = Depends(get_db),
                   graph: GraphStore = Depends(get_graph)):
    """Tutors with an open listing, by how many different students finished a session with them (new tutors
    come last, with 0). Only counts are shared, never who the students were."""
    query = select(Listing).where(Listing.status == ListingStatus.active)
    if not get_settings().allow_paid_sessions:
        query = query.where(Listing.price_lkr == 0)
    by_tutor: dict[int, list[Listing]] = {}
    for l in db.scalars(query.order_by(Listing.id)):
        by_tutor.setdefault(l.tutor_id, []).append(l)
    taught = _teaching_stats(db, set(by_tutor) | {user.id})
    stats = {t: taught.get(t, (0, 0)) for t in {*by_tutor, user.id}}
    ranked = sorted(by_tutor, key=lambda t: (-stats[t][0], -stats[t][1], t))[:5]
    people = _public_people(db, set(ranked))
    labels = graph.skills({l.skill_uri for t in ranked for l in by_tutor[t]})
    mine = stats[user.id]
    return {
        "tutors": [{**people[t], "students_taught": stats[t][0], "sessions_completed": stats[t][1], "is_me": t == user.id,
                    "skills": list(dict.fromkeys(labels[l.skill_uri].label for l in by_tutor[t] if l.skill_uri in labels)),
                    "listing_ids": [l.id for l in by_tutor[t]]} for t in ranked],
        "me": {"students_taught": mine[0], "sessions_completed": mine[1]},
    }


@router.post("/listings")
def create_listing(body: ListingIn, user: User = Depends(current_user), db: Session = Depends(get_db),
                   graph: GraphStore = Depends(get_graph)):
    if not get_settings().allow_paid_sessions and body.price_lkr > 0:
        raise HTTPException(422, "Peer sessions are free during the test period.")
    if graph.skill(body.skill_uri) is None:
        raise HTTPException(404, "Unknown ESCO skill")
    profile = db.scalars(select(StudentProfile).where(StudentProfile.user_id == user.id)).first()
    listed_skill = profile and db.scalars(select(StudentSkill).where(
        StudentSkill.profile_id == profile.id, StudentSkill.skill_uri == body.skill_uri,
        StudentSkill.confirmed.is_(True))).first()
    if not listed_skill:
        raise HTTPException(422, "Choose a confirmed skill from your profile before offering a session.")
    loc = _postal(db, user)
    listing = Listing(tutor_id=user.id, **body.model_dump(),
                      area=_point_of(loc) if loc else None, area_label=f"{loc.place_name}, {loc.district}" if loc else None)
    db.add(listing)
    db.commit()
    return {"id": listing.id}


@router.get("/listings")
def search_listings(response: Response, skill_uri: str | None = None, max_price_lkr: float | None = None, within_km: float | None = None,
                    more_than_km: float | None = None, session_mode: str | None = None, area_label: str | None = None,
                    user: User = Depends(current_user), db: Session = Depends(get_db),
                    graph: GraphStore = Depends(get_graph)):
    q = select(Listing).where(Listing.status == ListingStatus.active, Listing.tutor_id != user.id)
    if not get_settings().allow_paid_sessions:
        q = q.where(Listing.price_lkr == 0)
    if skill_uri:
        q = q.where(Listing.skill_uri == skill_uri)
    if max_price_lkr is not None:
        q = q.where(Listing.price_lkr <= max_price_lkr)
    if session_mode == "online":
        q = q.where(Listing.mode.in_(["online", "both"]))
    elif session_mode == "in_person":
        q = q.where(Listing.mode.in_(["in_person", "both"]))
    if area_label:
        q = q.where(Listing.area_label == area_label)
    me = _postal(db, user)
    if within_km is not None and me is None:
        response.headers["X-Distance-Filter"] = "ignored"
    dist = None
    if me is not None:
        here = _point_of(me)
        dist = ST_Distance(Listing.area, here)
        q = q.add_columns(dist.label("distance_m"))
        # Online-only sessions work at any distance, so a distance filter never hides them.
        if within_km is not None and session_mode != "online":
            q = q.where(or_(Listing.mode == "online", ST_DWithin(Listing.area, here, within_km * 1000)))
        if more_than_km is not None and session_mode != "online":
            q = q.where(or_(Listing.mode == "online", ST_Distance(Listing.area, here) > more_than_km * 1000))
        q = q.order_by(dist.asc().nulls_last())
    rows = db.execute(q.limit(100)).all()
    return _listings_out(db, graph, [(r[0], r[1] if dist is not None and len(r) > 1 else None) for r in rows])


@router.get("/listings/mine")
def my_listings(user: User = Depends(current_user), db: Session = Depends(get_db), graph: GraphStore = Depends(get_graph)):
    rows = db.scalars(select(Listing).where(Listing.tutor_id == user.id).order_by(Listing.created_at.desc(), Listing.id.desc())).all()
    labels = graph.skills({l.skill_uri for l in rows})
    counts = dict(db.execute(select(SessionRequest.listing_id, func.count(SessionRequest.id))
        .where(SessionRequest.listing_id.in_([l.id for l in rows]), SessionRequest.status.in_([RequestStatus.requested, RequestStatus.accepted]))
        .group_by(SessionRequest.listing_id)).all()) if rows else {}
    return [{"id": l.id, "title": l.title, "description": l.description, "skill_uri": l.skill_uri,
             "skill_label": labels[l.skill_uri].label if l.skill_uri in labels else l.skill_uri,
             "price_lkr": float(l.price_lkr), "mode": l.mode, "area_label": l.area_label,
             "status": l.status.value, "created_at": l.created_at, "open_requests": counts.get(l.id, 0)} for l in rows]


@router.get("/listings/{listing_id}")
def get_listing(listing_id: int, user: User = Depends(current_user), db: Session = Depends(get_db), graph: GraphStore = Depends(get_graph)):
    """One listing, as search returns it. Hidden, closed and (in free-only mode) paid listings are 404 except
    for their owner and for moderators, who need to see reported listings."""
    l = db.get(Listing, listing_id)
    if l is None:
        raise HTTPException(404, "Listing not found")
    visible = l.status == ListingStatus.active and (get_settings().allow_paid_sessions or l.price_lkr == 0)
    if not visible and l.tutor_id != user.id and user.role not in MODERATOR_ROLES:
        raise HTTPException(404, "Listing not found")
    distance_m = None
    me = _postal(db, user)
    if me is not None:
        distance_m = db.scalar(select(ST_Distance(Listing.area, _point_of(me))).where(Listing.id == l.id))
    return _listing_out(db, graph, user, l, distance_m)


@router.patch("/listings/{listing_id}")
def update_listing(listing_id: int, body: ListingPatch, user: User = Depends(current_user), db: Session = Depends(get_db), graph: GraphStore = Depends(get_graph)):
    l = db.get(Listing, listing_id)
    if l is None:
        raise HTTPException(404, "Listing not found")
    if l.tutor_id != user.id:
        raise HTTPException(403, "Not your listing")
    if l.status == ListingStatus.hidden:
        raise HTTPException(409, "This listing was hidden by the Career Guidance Unit.")
    values = body.model_dump(exclude_unset=True, exclude_none=True)
    if "status" in values:
        values["status"] = ListingStatus(values["status"])
    if values.get("price_lkr", l.price_lkr) > 0 and not get_settings().allow_paid_sessions:
        raise HTTPException(422, "Peer sessions are free during the test period.")
    for key, value in values.items():
        setattr(l, key, value)
    if ("mode" in values or values.get("status") == ListingStatus.active):
        loc = _postal(db, user)
        l.area = _point_of(loc) if loc else None
        l.area_label = f"{loc.place_name}, {loc.district}" if loc else None
    db.commit()
    labels = graph.skills({l.skill_uri})
    return {"id": l.id, "title": l.title, "description": l.description, "price_lkr": float(l.price_lkr), "mode": l.mode,
            "skill_uri": l.skill_uri, "skill_label": labels[l.skill_uri].label if l.skill_uri in labels else l.skill_uri, "area_label": l.area_label,
            "status": l.status.value}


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
    db.flush()
    db.add(Notification(recipient_id=listing.tutor_id, actor_id=user.id, request_id=req.id, kind="request"))
    db.commit()
    return {"id": req.id}


@router.get("/notifications")
def peer_notifications(user: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.execute(select(Notification, Listing.title).outerjoin(SessionRequest, SessionRequest.id == Notification.request_id)
        .outerjoin(Listing, Listing.id == SessionRequest.listing_id)
        .where(Notification.recipient_id == user.id).order_by(Notification.created_at.desc(), Notification.id.desc()).limit(50)).all()
    actors = _public_people(db, {n.actor_id for n, _ in rows if n.actor_id})
    return [{"id": n.id, "kind": n.kind, "request_id": n.request_id, "listing_title": title,
        "actor_name": actors.get(n.actor_id, {}).get("name", "A SkillPath student"), "created_at": n.created_at,
        "read": n.read_at is not None} for n, title in rows]


@router.post("/notifications/read")
def read_peer_notifications(user: User = Depends(current_user), db: Session = Depends(get_db)):
    db.query(Notification).filter(Notification.recipient_id == user.id, Notification.read_at.is_(None)).update(
        {Notification.read_at: datetime.now(timezone.utc)}, synchronize_session=False)
    db.commit()
    return {"ok": True}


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
    request_ids = [r.id for r, _ in rows]
    newest = dict(db.execute(select(Message.request_id, func.max(Message.id)).where(Message.request_id.in_(request_ids))
                             .group_by(Message.request_id)).all()) if request_ids else {}
    other_ids = {l.tutor_id if r.learner_id == user.id else r.learner_id for r, l in rows}
    people = _public_people(db, other_ids)
    return [{"id": r.id, "listing_id": l.id, "listing_title": l.title, "status": r.status.value,
             "price_lkr": float(l.price_lkr),
             "role": "tutor" if l.tutor_id == user.id else "learner", "note": r.note,
             "proposed_time": r.proposed_time.isoformat() if r.proposed_time else None,
             "other_name": people.get(l.tutor_id if r.learner_id == user.id else r.learner_id, {}).get("name", "A SkillPath student"),
             "other_avatar_colour": people.get(l.tutor_id if r.learner_id == user.id else r.learner_id, {}).get("avatar_colour", "sun"),
             "newest_message_id": newest.get(r.id)} for r, l in rows]


# The single source of truth for peer-session status changes. The web and mobile apps mirror this table
# (frontend/src/pages/Marketplace.tsx, mobile/src/lib/marketplace.ts) only to decide which buttons to show.
# Who may make each change is checked separately: the tutor accepts, declines and completes; the learner cancels.
ALLOWED_TRANSITIONS: dict[RequestStatus, frozenset[RequestStatus]] = {
    RequestStatus.requested: frozenset({RequestStatus.accepted, RequestStatus.declined, RequestStatus.cancelled}),
    RequestStatus.accepted: frozenset({RequestStatus.completed, RequestStatus.cancelled}),
    RequestStatus.completed: frozenset(),
    RequestStatus.declined: frozenset(),
    RequestStatus.cancelled: frozenset(),
}


@router.post("/requests/{request_id}/status")
def set_request_status(request_id: int, status: RequestStatus, user: User = Depends(current_user),
                       db: Session = Depends(get_db)):
    req, listing = _request_for_participant(db, request_id, user)
    tutor_only = {RequestStatus.accepted, RequestStatus.declined, RequestStatus.completed}
    if status in tutor_only and user.id != listing.tutor_id:
        raise HTTPException(403, "Only the tutor can do that")
    if status == RequestStatus.cancelled and user.id != req.learner_id:
        raise HTTPException(403, "Only the learner can cancel")
    if req.status == status:
        return {"ok": True}
    if status not in ALLOWED_TRANSITIONS[req.status]:
        raise HTTPException(409, f"This session is already {req.status.value}.")
    req.status = status
    recipient_id = listing.tutor_id if user.id == req.learner_id else req.learner_id
    db.add(Notification(recipient_id=recipient_id, actor_id=user.id, request_id=req.id, kind=f"status_{status.value}"))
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
    req, listing = _request_for_participant(db, request_id, user)
    if req.status in (RequestStatus.declined, RequestStatus.cancelled):
        raise HTTPException(400, "This request is closed")
    m = Message(request_id=request_id, sender_id=user.id, body=body.body)
    db.add(m)
    recipient_id = listing.tutor_id if user.id == req.learner_id else req.learner_id
    db.add(Notification(recipient_id=recipient_id, actor_id=user.id, request_id=req.id, kind="message"))
    db.commit()
    return {"id": m.id}


@router.post("/reports")
def report(body: ReportIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if not (body.listing_id or body.message_id):
        raise HTTPException(400, "Say what you are reporting")
    if body.listing_id is not None:
        listing = db.get(Listing, body.listing_id)
        if listing is None:
            raise HTTPException(404, "Listing not found")
    if body.message_id is not None:
        message = db.get(Message, body.message_id)
        if message is None:
            raise HTTPException(404, "Message not found")
        _request_for_participant(db, message.request_id, user)   # only people in the conversation can report it
    r = Report(reporter_id=user.id, **body.model_dump())
    db.add(r)
    db.commit()
    return {"id": r.id}
