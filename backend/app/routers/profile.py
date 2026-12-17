import re
from datetime import datetime, timezone

import httpx
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.orm import Session

from ..config import get_settings
from ..db import get_db
from ..graph import get_graph
from ..graph.store import GraphStore
from ..models import (AuditLog, Department, LearningResource, Listing, Message, Milestone, MilestoneStatus, OtpCode, PostalLocation,
                      Report, ResearchParticipant, ResearchSample, SessionRequest, SkillSource, StudentProfile,
                      StudentSkill, User)
from ..security import current_user
from . import research
from ..services.extraction import get_extractor
from ..services.extraction.dictionary import normalise
from ..services.extraction.sources import (
    GitHubRateLimited, SourceDocument, certificate_document, github_documents, linkedin_document,
    linkedin_documents,
)

router = APIRouter(prefix="/profile", tags=["profile"])
MAX_UPLOAD = 5 * 1024 * 1024
MAX_LINKEDIN_ZIP = 50 * 1024 * 1024   # the full LinkedIn archive includes messages etc.
ROADMAP_EVIDENCE = "completed roadmap milestone"
AVATAR_COLOURS = {"sun", "brand", "hib", "leaf", "sky"}
GITHUB_USERNAME_PATTERN = r"^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$"   # same rule as the web and mobile forms
GITHUB_USERNAME = re.compile(GITHUB_USERNAME_PATTERN)


def profile_of(db: Session, user: User) -> StudentProfile:
    p = db.scalars(select(StudentProfile).where(StudentProfile.user_id == user.id)).first()
    if p is None:
        p = StudentProfile(user_id=user.id)
        db.add(p)
        db.flush()
    return p


def confirmed_skill_uris(db: Session, user: User) -> set[str]:
    p = profile_of(db, user)
    return set(db.scalars(select(StudentSkill.skill_uri).where(
        StudentSkill.profile_id == p.id, StudentSkill.confirmed.is_(True))).all())


class ProfileUpdate(BaseModel):
    # Limits match the columns (users.full_name String(200), student_profiles.github_username String(100)),
    # so an over-long value is a 422 here instead of a database error (a 500 on PostgreSQL).
    full_name: str | None = Field(default=None, max_length=200)
    # Just the username: "@serini", "https://github.com/serini" or "serini/" are rejected, not stored.
    github_username: str | None = Field(default=None, max_length=39, pattern=GITHUB_USERNAME_PATTERN)
    target_occupation_uri: str | None = Field(default=None, max_length=300)
    riasec_code: str | None = Field(default=None, pattern="^[RIASEC]{1,6}$")   # Holland code from onboarding, e.g. "ICR"
    postal_code: str | None = Field(default=None, pattern=r"^\d{5}$")   # Sri Lankan postal codes have 5 digits
    research_consent: bool | None = None
    avatar_colour: str | None = Field(default=None, pattern="^(sun|brand|hib|leaf|sky)$")
    department_id: int | None = None   # shown to other students on peer-session cards

    @field_validator("full_name", "github_username", "postal_code", "target_occupation_uri", "riasec_code", mode="before")
    @classmethod
    def blank_is_none(cls, v):
        """Trim, and treat an empty value as None, so clearing a field still works."""
        if isinstance(v, str):
            return v.strip() or None
        return v


class SkillIn(BaseModel):
    skill_uri: str = Field(max_length=300)


class ConfirmIn(BaseModel):
    skill_uri: str = Field(max_length=300)
    source: SkillSource
    evidence_text: str | None = None   # trimmed to 300 characters when stored
    confidence: float | None = Field(default=None, ge=0, le=1)


class ConfirmManyIn(BaseModel):
    items: list[ConfirmIn] = Field(max_length=200)


class LinkedInIn(BaseModel):
    text: str = Field(max_length=200_000)   # only the first 50,000 characters are read


class GitHubScanIn(BaseModel):
    username: str | None = None   # saved to the profile when given
    refresh: bool = False         # skip the 30-minute cache


class MilestoneIn(BaseModel):
    occupation_uri: str = Field(max_length=300)
    skill_uri: str = Field(max_length=300)
    status: MilestoneStatus


@router.get("")
def get_profile(user: User = Depends(current_user), db: Session = Depends(get_db), graph: GraphStore = Depends(get_graph)):
    p = profile_of(db, user)
    if p.research_consent and p.research_consent_version != get_settings().research_consent_version:
        # An old information sheet does not authorize use under the current version.
        p.research_consent = False
        p.research_consent_at = None
    db.commit()
    skills = db.scalars(select(StudentSkill).where(StudentSkill.profile_id == p.id)).all()
    labels = graph.skills({s.skill_uri for s in skills})
    department = db.get(Department, user.department_id) if user.department_id else None
    postal_location = db.scalars(select(PostalLocation).where(PostalLocation.postal_code == p.postal_code)).first() if p.postal_code else None
    return {
        "email": user.email, "full_name": user.full_name, "github_username": p.github_username,
        "target_occupation_uri": p.target_occupation_uri, "riasec_code": p.riasec_code,
        "postal_code": p.postal_code,
        "postal_area_label": f"{postal_location.place_name}, {postal_location.district}" if postal_location else None,
        "research_consent": p.research_consent, "avatar_colour": p.avatar_colour,
        "research_consent_at": p.research_consent_at, "research_consent_version": p.research_consent_version,
        "department": department.name if department else None, "faculty": department.faculty if department else None,
        "department_id": user.department_id,
        "research_samples": db.scalar(select(func.count(ResearchSample.id)).join(
            ResearchParticipant, ResearchParticipant.id == ResearchSample.participant_id)
            .where(ResearchParticipant.user_id == user.id)) or 0,
        "skills": [{"skill_uri": s.skill_uri, "label": labels[s.skill_uri].label if s.skill_uri in labels else s.skill_uri,
                    "source": s.source.value, "origin": "roadmap" if s.source == SkillSource.manual and s.evidence_text == ROADMAP_EVIDENCE
                    else "typed" if s.source == SkillSource.manual else s.source.value,
                    "confirmed": s.confirmed, "evidence_text": s.evidence_text}
                   for s in skills],
    }


@router.get("/departments")
def departments(_user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Departments a student can choose on their profile (managed by the IT Admin)."""
    return [{"id": d.id, "name": d.name, "faculty": d.faculty}
            for d in db.scalars(select(Department).order_by(Department.faculty, Department.name))]


@router.patch("")
def update_profile(body: ProfileUpdate, user: User = Depends(current_user), db: Session = Depends(get_db),
                   graph: GraphStore = Depends(get_graph)):
    p = profile_of(db, user)
    data = body.model_dump(exclude_unset=True)
    postal_code = data.get("postal_code")
    if postal_code and not db.scalars(select(PostalLocation).where(PostalLocation.postal_code == postal_code)).first():
        raise HTTPException(422, "We don't recognise that postal code. Check it, or leave it empty.")
    if data.get("target_occupation_uri") and graph.occupation(data["target_occupation_uri"]) is None:
        raise HTTPException(422, "Unknown career. Pick one from the careers list.")
    postal_changed = "postal_code" in data and data["postal_code"] != p.postal_code
    if "department_id" in data:
        department_id = data.pop("department_id")
        if department_id is not None and db.get(Department, department_id) is None:
            raise HTTPException(422, "Unknown department. Pick one from the list.")
        user.department_id = department_id
    if "full_name" in data:
        user.full_name = data.pop("full_name")
    if "research_consent" in data:
        consent = data["research_consent"]
        settings = get_settings()
        has_valid_consent = p.research_consent and p.research_consent_version == settings.research_consent_version
        if consent and not has_valid_consent:
            # Consent without access to the participant information sheet is not informed consent.
            if not settings.research_info_url:
                raise HTTPException(422, "Research consent can't be given until the information sheet is available.")
            p.research_consent_at = datetime.now(timezone.utc)
            p.research_consent_version = settings.research_consent_version
        elif not consent and p.research_consent:
            p.research_consent_at = None
            research.erase_participant(db, user.id)   # withdrawing consent removes every stored research sample
    for k, v in data.items():
        setattr(p, k, v)
    if postal_changed:
        # Listings store a postal-area snapshot. Keep it in sync when the tutor moves,
        # otherwise distance searches use the old area until they edit/reopen a listing.
        db.execute(update(Listing).where(Listing.tutor_id == user.id).values(
            area=select(PostalLocation.point).where(PostalLocation.postal_code == data["postal_code"]).scalar_subquery(),
            area_label=select(PostalLocation.place_name + ", " + PostalLocation.district)
                .where(PostalLocation.postal_code == data["postal_code"]).scalar_subquery(),
        ))
    db.commit()
    return {"ok": True}


@router.get("/export")
def export_profile(user: User = Depends(current_user), db: Session = Depends(get_db)):
    p = profile_of(db, user)
    db.commit()
    department = db.get(Department, user.department_id) if user.department_id else None
    skills = db.scalars(select(StudentSkill).where(StudentSkill.profile_id == p.id).order_by(StudentSkill.id)).all()
    milestones = db.scalars(select(Milestone).where(Milestone.profile_id == p.id).order_by(Milestone.id)).all()
    listings = db.scalars(select(Listing).where(Listing.tutor_id == user.id).order_by(Listing.id)).all()
    requests = db.execute(select(SessionRequest, Listing).join(Listing, Listing.id == SessionRequest.listing_id).where(
        or_(SessionRequest.learner_id == user.id, Listing.tutor_id == user.id)).order_by(SessionRequest.id)).all()
    session_rows = []
    for req, listing in requests:
        messages = db.scalars(select(Message).where(Message.request_id == req.id).order_by(Message.id)).all()
        session_rows.append({"id": req.id, "listing_id": req.listing_id, "listing_title": listing.title,
            "learner_id": req.learner_id, "status": req.status.value, "note": req.note,
            "proposed_time": req.proposed_time, "created_at": req.created_at,
            "messages": [{"id": m.id, "sender": "you" if m.sender_id == user.id else "other student",
                          "body": "[message deleted]" if m.deleted else m.body, "created_at": m.created_at} for m in messages]})
    reports = db.scalars(select(Report).where(Report.reporter_id == user.id).order_by(Report.id)).all()
    profile = {k: getattr(p, k) for k in ("id", "user_id", "github_username", "target_occupation_uri", "riasec_code", "postal_code",
        "research_consent", "research_consent_at", "research_consent_version", "avatar_colour")}
    return {"account": {"email": user.email, "full_name": user.full_name, "role": user.role.value,
            "created_at": user.created_at, "department": department.name if department else None},
        "profile": profile,
        "skills": [{"id": s.id, "skill_uri": s.skill_uri, "source": s.source.value, "evidence_text": s.evidence_text,
                    "confidence": s.confidence, "confirmed": s.confirmed, "created_at": s.created_at} for s in skills],
        "milestones": [{"id": m.id, "occupation_uri": m.occupation_uri, "skill_uri": m.skill_uri,
                        "status": m.status.value, "updated_at": m.updated_at} for m in milestones],
        "listings": [{"id": l.id, "skill_uri": l.skill_uri, "title": l.title, "description": l.description,
                      "price_lkr": l.price_lkr, "mode": l.mode, "area_label": l.area_label, "status": l.status.value,
                      "created_at": l.created_at} for l in listings],
        "session_requests": session_rows,
        "reports": [{"reason": r.reason, "listing_id": r.listing_id, "message_id": r.message_id,
                     "status": r.status, "created_at": r.created_at} for r in reports],
        "exported_at": datetime.now(timezone.utc)}


class DeleteAccountIn(BaseModel):
    confirm: str


@router.delete("/account")
def delete_account(body: DeleteAccountIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if user.role.value in ("cgu", "it_admin", "researcher"):
        raise HTTPException(403, "Staff accounts are removed by the IT Admin.")
    if body.confirm != "DELETE":
        raise HTTPException(422, "Type DELETE to confirm account removal.")
    try:
        own_listing_ids = select(Listing.id).where(Listing.tutor_id == user.id)
        own_request_ids = select(SessionRequest.id).where(
            or_(SessionRequest.learner_id == user.id, SessionRequest.listing_id.in_(own_listing_ids)))
        # Preserve surviving threads, while removing this user's message contents.
        db.execute(update(Message).where(Message.sender_id == user.id, ~Message.request_id.in_(own_request_ids))
                   .values(body="", deleted=True, sender_id=None))
        db.execute(delete(Report).where(Report.reporter_id == user.id))
        db.execute(update(Report).where(Report.listing_id.in_(own_listing_ids)).values(listing_id=None))
        db.execute(update(Report).where(Report.message_id.in_(select(Message.id).where(Message.request_id.in_(own_request_ids)))).values(message_id=None))
        db.execute(update(Report).where(Report.handled_by == user.id).values(handled_by=None))
        db.execute(delete(Message).where(Message.request_id.in_(own_request_ids)))
        db.execute(delete(SessionRequest).where(SessionRequest.id.in_(own_request_ids)))
        db.execute(delete(Listing).where(Listing.tutor_id == user.id))
        profile = db.scalars(select(StudentProfile).where(StudentProfile.user_id == user.id)).first()
        if profile is not None:
            db.delete(profile)
        db.execute(delete(OtpCode).where(OtpCode.email == user.email))
        db.execute(update(AuditLog).where(AuditLog.actor_id == user.id).values(actor_id=None))
        db.execute(update(LearningResource).where(LearningResource.suggested_by == user.id).values(suggested_by=None))
        research.erase_participant(db, user.id)
        db.delete(user)
        db.commit()
    except Exception:
        db.rollback()
        raise
    return {"ok": True}


def _upsert_skill(db: Session, p: StudentProfile, uri: str, source: SkillSource, evidence=None, conf=None):
    row = db.scalars(select(StudentSkill).where(
        StudentSkill.profile_id == p.id, StudentSkill.skill_uri == uri, StudentSkill.source == source)).first()
    if row is None:
        row = StudentSkill(profile_id=p.id, skill_uri=uri, source=source)
        db.add(row)
    row.confirmed, row.evidence_text, row.confidence = True, evidence, conf


@router.post("/skills")
def add_manual_skill(body: SkillIn, user: User = Depends(current_user), db: Session = Depends(get_db),
                     graph: GraphStore = Depends(get_graph)):
    if graph.skill(body.skill_uri) is None:
        raise HTTPException(404, "Unknown ESCO skill")
    _upsert_skill(db, profile_of(db, user), body.skill_uri, SkillSource.manual)
    db.commit()
    return {"ok": True}


@router.delete("/skills")
def remove_skill(skill_uri: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    p = profile_of(db, user)
    for row in db.scalars(select(StudentSkill).where(StudentSkill.profile_id == p.id, StudentSkill.skill_uri == skill_uri)):
        db.delete(row)
    db.commit()
    return {"ok": True}


KIND_RANK = {"skill": 0, "language": 0, "topic": 1, "text": 2}
SIGNAL_TITLE = {"skill": "Listed skill", "language": "Language", "topic": "Topic"}


def _snippet(text: str, start: int, end: int, width: int = 70) -> str:
    a, b = max(0, start - width), min(len(text), end + width)
    body = " ".join(text[a:b].split())
    return ("…" if a else "") + body + ("…" if b < len(text) else "")


def _suggest(docs: list[SourceDocument], graph: GraphStore):
    """One suggestion per skill (or per set of possible skills), with every place it was found.

    The extractor reports each occurrence separately ("Python" in five READMEs = five hits); students
    only need to confirm the skill once, so hits are grouped by the ESCO skills they map to.
    """
    extractor = get_extractor()
    groups: dict[tuple[str, ...], dict] = {}

    def add(uris, text, confidence, method, doc, kind, snippet):
        if not uris:
            return
        key = tuple(sorted(uris))
        g = groups.setdefault(key, {"uris": key, "texts": {}, "confidence": 0.0, "method": method,
                                    "mentions": 0, "evidence": {}})
        g["texts"].setdefault(normalise(text), text)
        g["confidence"] = max(g["confidence"], confidence)
        g["mentions"] += 1
        ev = g["evidence"].get(doc.ref)
        if ev is None or KIND_RANK[kind] < KIND_RANK[ev["kind"]]:
            g["evidence"][doc.ref] = {"source": doc.source, "ref": doc.ref, "url": doc.url, "kind": kind,
                                      "snippet": snippet}

    for d in docs:
        for kind, value in d.signals:
            uris = extractor.dictionary.lookup(value)
            snippet = f"{SIGNAL_TITLE[kind]}: {value}"
            if uris:
                add(uris, value, 1.0 if len(uris) == 1 else 0.5, f"{d.source}-{kind}", d, kind, snippet)
            else:
                # Not an exact ESCO name ("Python (Programming Language)"): look inside it instead.
                for c in extractor.extract(value):
                    add(c.skill_uris, c.text, c.confidence, c.method, d, kind, snippet)
        for c in extractor.extract(d.text):
            add(c.skill_uris, c.text, c.confidence, c.method, d, "text", _snippet(d.text, c.start, c.end))

    labels = graph.skills({u for k in groups for u in k})
    out = []
    for g in groups.values():
        options = [{"uri": u, "label": labels[u].label if u in labels else u} for u in g["uris"]]
        texts = list(g["texts"].values())
        evidence = sorted(g["evidence"].values(), key=lambda e: KIND_RANK[e["kind"]])
        # Pre-tick only what the student obviously means: the skill named exactly as found ("CSS" -> CSS,
        # "Python" -> Python (computer programming)), or the only match for a GitHub language/topic.
        # Looser matches ("software design" -> computer engineering) are left for the student to decide.
        found = set(g["texts"])
        structured = evidence[0]["kind"] != "text"

        def obvious(label: str) -> bool:
            if normalise(label) in found:
                return True
            # "Python" -> "Python (computer programming)" only when there is no other reading: for "ML",
            # "ML (computer programming)" is a different language from machine learning.
            return len(options) == 1 and normalise(re.sub(r"\s*\(.*\)\s*$", "", label)) in found

        preferred = [o["uri"] for o in options if obvious(o["label"])]
        if not preferred and len(options) == 1 and structured:
            preferred = [options[0]["uri"]]
        out.append({"key": "|".join(g["uris"]), "text": texts[0], "texts": texts, "options": options,
                    "preferred": preferred, "confidence": round(g["confidence"], 3), "method": g["method"],
                    "mentions": g["mentions"], "evidence": evidence,
                    # kept for older clients: first place found
                    "source": evidence[0]["source"], "ref": evidence[0]["ref"]})
    out.sort(key=lambda x: (KIND_RANK[x["evidence"][0]["kind"]] == 2, -len(x["evidence"]), -x["mentions"],
                            -x["confidence"], x["options"][0]["label"].lower()))
    return {"method": extractor.method, "suggestions": out,
            "documents": [{"source": d.source, "ref": d.ref, "url": d.url} for d in docs]}


@router.post("/extract/github")
def extract_github(body: GitHubScanIn | None = None, user: User = Depends(current_user), db: Session = Depends(get_db),
                   graph: GraphStore = Depends(get_graph)):
    p = profile_of(db, user)
    body = body or GitHubScanIn()
    if body.username is not None:
        name = body.username.strip().removeprefix("@").rstrip("/").rsplit("/", 1)[-1]  # accepts a profile URL too
        if name and not GITHUB_USERNAME.match(name):
            raise HTTPException(400, "That doesn't look like a GitHub username.")
        p.github_username = name or None
        db.commit()
    if not p.github_username:
        raise HTTPException(400, "Type your GitHub username first")
    try:
        s = get_settings()
        docs = github_documents(p.github_username, s.github_token, demo_dir=s.github_demo_dir,
                                refresh=body.refresh, allow_demo_github=s.allow_demo_github)
    except ValueError as e:
        raise HTTPException(400, str(e))
    except GitHubRateLimited as e:
        when = f" It resets at {e.reset_at.strftime('%H:%M')} UTC." if e.reset_at else ""
        raise HTTPException(429, "GitHub's hourly limit for this computer was reached." + when +
                                 " Add a GITHUB_TOKEN in backend/.env for 5,000 requests an hour.")
    except httpx.HTTPStatusError as e:
        raise HTTPException(502, f"GitHub answered {e.response.status_code}. Try again later.")
    except httpx.HTTPError:
        raise HTTPException(502, "Could not reach GitHub. Check the internet connection.")
    research.capture(db, user, docs, get_extractor())
    return _suggest(docs, graph)


@router.post("/extract/linkedin")
def extract_linkedin(body: LinkedInIn, user: User = Depends(current_user), db: Session = Depends(get_db),
                     graph: GraphStore = Depends(get_graph)):
    try:
        docs = [linkedin_document(body.text)]
    except ValueError as e:
        raise HTTPException(400, str(e))
    research.capture(db, user, docs, get_extractor())
    return _suggest(docs, graph)


@router.post("/extract/linkedin/file")
async def extract_linkedin_file(file: UploadFile = File(...), user: User = Depends(current_user),
                                db: Session = Depends(get_db), graph: GraphStore = Depends(get_graph)):
    """The student's own LinkedIn data: the "Get a copy of your data" ZIP, or the profile "Save to PDF" file."""
    data = await file.read(MAX_LINKEDIN_ZIP + 1)
    if len(data) > MAX_LINKEDIN_ZIP:
        raise HTTPException(413, "File larger than 50 MB. Ask LinkedIn for only Profile, Skills, Positions, "
                                 "Certifications and Education.")
    try:
        docs = linkedin_documents(file.filename or "linkedin", data)
    except ValueError as e:
        raise HTTPException(400, str(e))
    research.capture(db, user, docs, get_extractor())
    return _suggest(docs, graph)


@router.post("/extract/certificate")
async def extract_certificate(file: UploadFile = File(...), user: User = Depends(current_user),
                              db: Session = Depends(get_db), graph: GraphStore = Depends(get_graph)):
    data = await file.read(MAX_UPLOAD + 1)
    if len(data) > MAX_UPLOAD:
        raise HTTPException(413, "File larger than 5 MB")
    try:
        docs = [certificate_document(file.filename or "certificate", data)]
    except ValueError as e:
        raise HTTPException(400, str(e))
    research.capture(db, user, docs, get_extractor())
    return _suggest(docs, graph)


@router.post("/skills/confirm")
def confirm_suggestion(body: ConfirmIn, user: User = Depends(current_user), db: Session = Depends(get_db),
                       graph: GraphStore = Depends(get_graph)):
    """Extraction suggestions only enter the profile when the student confirms a specific ESCO skill."""
    if graph.skill(body.skill_uri) is None:
        raise HTTPException(404, "Unknown ESCO skill")
    _upsert_skill(db, profile_of(db, user), body.skill_uri, body.source, (body.evidence_text or "")[:300], body.confidence)
    db.commit()
    return {"ok": True}


@router.post("/skills/confirm-many")
def confirm_many(body: ConfirmManyIn, user: User = Depends(current_user), db: Session = Depends(get_db),
                 graph: GraphStore = Depends(get_graph)):
    """Confirm several suggestions in one go (the student ticked them in the import list)."""
    known = graph.skills({i.skill_uri for i in body.items})
    unknown = [i.skill_uri for i in body.items if i.skill_uri not in known]
    if unknown:
        raise HTTPException(404, f"Unknown ESCO skill: {unknown[0]}")
    p = profile_of(db, user)
    for i in body.items:
        _upsert_skill(db, p, i.skill_uri, i.source, (i.evidence_text or "")[:300], i.confidence)
    db.commit()
    return {"ok": True, "added": len(body.items)}


@router.get("/milestones")
def milestones(occupation_uri: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    p = profile_of(db, user)
    rows = db.scalars(select(Milestone).where(Milestone.profile_id == p.id, Milestone.occupation_uri == occupation_uri))
    return {m.skill_uri: m.status.value for m in rows}


@router.put("/milestones")
def set_milestone(body: MilestoneIn, user: User = Depends(current_user), db: Session = Depends(get_db),
                  graph: GraphStore = Depends(get_graph)):
    """Completing a milestone adds the skill to the profile, so the roadmap recalculates."""
    if graph.occupation(body.occupation_uri) is None:
        raise HTTPException(404, "Unknown occupation")
    if graph.skill(body.skill_uri) is None:
        raise HTTPException(404, "Unknown ESCO skill")
    p = profile_of(db, user)
    m = db.scalars(select(Milestone).where(Milestone.profile_id == p.id, Milestone.occupation_uri == body.occupation_uri,
                                           Milestone.skill_uri == body.skill_uri)).first()
    if m is None:
        m = Milestone(profile_id=p.id, occupation_uri=body.occupation_uri, skill_uri=body.skill_uri)
        db.add(m)
    m.status = body.status
    if body.status == MilestoneStatus.completed:
        manual = db.scalars(select(StudentSkill).where(
            StudentSkill.profile_id == p.id, StudentSkill.skill_uri == body.skill_uri,
            StudentSkill.source == SkillSource.manual)).first()
        # Preserve an existing typed manual entry; the unique key allows only one manual row per skill.
        if manual is None or manual.evidence_text == ROADMAP_EVIDENCE:
            _upsert_skill(db, p, body.skill_uri, SkillSource.manual, ROADMAP_EVIDENCE)
    else:
        for row in db.scalars(select(StudentSkill).where(
                StudentSkill.profile_id == p.id, StudentSkill.skill_uri == body.skill_uri,
                StudentSkill.source == SkillSource.manual, StudentSkill.evidence_text == ROADMAP_EVIDENCE)):
            db.delete(row)
    db.commit()
    return {"ok": True}
