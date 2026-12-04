import httpx
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..db import get_db
from ..graph import get_graph
from ..graph.store import GraphStore
from ..models import Milestone, MilestoneStatus, SkillSource, StudentProfile, StudentSkill, User
from ..security import current_user
from ..services.extraction import get_extractor
from ..services.extraction.sources import (
    SourceDocument, certificate_document, github_documents, linkedin_document,
)

router = APIRouter(prefix="/profile", tags=["profile"])
MAX_UPLOAD = 5 * 1024 * 1024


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
    full_name: str | None = None
    github_username: str | None = None
    target_occupation_uri: str | None = None
    riasec_code: str | None = None
    postal_code: str | None = None
    research_consent: bool | None = None


class SkillIn(BaseModel):
    skill_uri: str


class ConfirmIn(BaseModel):
    skill_uri: str
    source: SkillSource
    evidence_text: str | None = None
    confidence: float | None = None


class LinkedInIn(BaseModel):
    text: str


class MilestoneIn(BaseModel):
    occupation_uri: str
    skill_uri: str
    status: MilestoneStatus


@router.get("")
def get_profile(user: User = Depends(current_user), db: Session = Depends(get_db), graph: GraphStore = Depends(get_graph)):
    p = profile_of(db, user)
    db.commit()
    skills = db.scalars(select(StudentSkill).where(StudentSkill.profile_id == p.id)).all()
    labels = graph.skills({s.skill_uri for s in skills})
    return {
        "email": user.email, "full_name": user.full_name, "github_username": p.github_username,
        "target_occupation_uri": p.target_occupation_uri, "riasec_code": p.riasec_code,
        "postal_code": p.postal_code, "research_consent": p.research_consent,
        "skills": [{"skill_uri": s.skill_uri, "label": labels[s.skill_uri].label if s.skill_uri in labels else s.skill_uri,
                    "source": s.source.value, "confirmed": s.confirmed, "evidence_text": s.evidence_text}
                   for s in skills],
    }


@router.patch("")
def update_profile(body: ProfileUpdate, user: User = Depends(current_user), db: Session = Depends(get_db)):
    p = profile_of(db, user)
    data = body.model_dump(exclude_unset=True)
    if "full_name" in data:
        user.full_name = data.pop("full_name")
    for k, v in data.items():
        setattr(p, k, v)
    db.commit()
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


def _suggest(docs: list[SourceDocument], graph: GraphStore):
    extractor = get_extractor()
    out = []
    for d in docs:
        for c in extractor.extract(d.text):
            labels = graph.skills(set(c.skill_uris))
            out.append({"source": d.source, "ref": d.ref, "text": c.text, "confidence": round(c.confidence, 3),
                        "method": c.method,
                        "options": [{"uri": u, "label": labels[u].label if u in labels else u} for u in c.skill_uris]})
    return {"method": extractor.method, "suggestions": out}


@router.post("/extract/github")
def extract_github(user: User = Depends(current_user), db: Session = Depends(get_db), graph: GraphStore = Depends(get_graph)):
    p = profile_of(db, user)
    if not p.github_username:
        raise HTTPException(400, "Add your GitHub username to your profile first")
    try:
        s = get_settings()
        docs = github_documents(p.github_username, s.github_token, demo_dir=s.github_demo_dir)
    except ValueError as e:
        raise HTTPException(400, str(e))
    except httpx.HTTPStatusError as e:
        if e.response.status_code in (403, 429):
            raise HTTPException(429, "GitHub's hourly limit was reached. Try again later, or add a GITHUB_TOKEN "
                                     "in backend/.env (5,000 requests/hour).")
        raise HTTPException(502, f"GitHub answered {e.response.status_code}. Try again later.")
    except httpx.HTTPError:
        raise HTTPException(502, "Could not reach GitHub. Check the internet connection.")
    return _suggest(docs, graph)


@router.post("/extract/linkedin")
def extract_linkedin(body: LinkedInIn, user: User = Depends(current_user), graph: GraphStore = Depends(get_graph)):
    try:
        return _suggest([linkedin_document(body.text)], graph)
    except ValueError as e:
        raise HTTPException(400, str(e))


@router.post("/extract/certificate")
async def extract_certificate(file: UploadFile = File(...), user: User = Depends(current_user),
                              graph: GraphStore = Depends(get_graph)):
    data = await file.read(MAX_UPLOAD + 1)
    if len(data) > MAX_UPLOAD:
        raise HTTPException(413, "File larger than 5 MB")
    try:
        return _suggest([certificate_document(file.filename or "certificate", data)], graph)
    except ValueError as e:
        raise HTTPException(400, str(e))


@router.post("/skills/confirm")
def confirm_suggestion(body: ConfirmIn, user: User = Depends(current_user), db: Session = Depends(get_db),
                       graph: GraphStore = Depends(get_graph)):
    """Extraction suggestions only enter the profile when the student confirms a specific ESCO skill."""
    if graph.skill(body.skill_uri) is None:
        raise HTTPException(404, "Unknown ESCO skill")
    _upsert_skill(db, profile_of(db, user), body.skill_uri, body.source, (body.evidence_text or "")[:300], body.confidence)
    db.commit()
    return {"ok": True}


@router.get("/milestones")
def milestones(occupation_uri: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    p = profile_of(db, user)
    rows = db.scalars(select(Milestone).where(Milestone.profile_id == p.id, Milestone.occupation_uri == occupation_uri))
    return {m.skill_uri: m.status.value for m in rows}


@router.put("/milestones")
def set_milestone(body: MilestoneIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Completing a milestone adds the skill to the profile, so the roadmap recalculates."""
    p = profile_of(db, user)
    m = db.scalars(select(Milestone).where(Milestone.profile_id == p.id, Milestone.occupation_uri == body.occupation_uri,
                                           Milestone.skill_uri == body.skill_uri)).first()
    if m is None:
        m = Milestone(profile_id=p.id, occupation_uri=body.occupation_uri, skill_uri=body.skill_uri)
        db.add(m)
    m.status = body.status
    if body.status == MilestoneStatus.completed:
        _upsert_skill(db, p, body.skill_uri, SkillSource.manual, "completed roadmap milestone")
    db.commit()
    return {"ok": True}
