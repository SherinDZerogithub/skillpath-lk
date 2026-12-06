import re

import httpx
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..db import get_db
from ..graph import get_graph
from ..graph.store import GraphStore
from ..models import Milestone, MilestoneStatus, SkillSource, StudentProfile, StudentSkill, User
from ..security import current_user
from ..services.extraction import get_extractor
from ..services.extraction.dictionary import normalise
from ..services.extraction.sources import (
    GitHubRateLimited, SourceDocument, certificate_document, github_documents, linkedin_document,
    linkedin_documents,
)

router = APIRouter(prefix="/profile", tags=["profile"])
MAX_UPLOAD = 5 * 1024 * 1024
MAX_LINKEDIN_ZIP = 50 * 1024 * 1024   # the full LinkedIn archive includes messages etc.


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


class ConfirmManyIn(BaseModel):
    items: list[ConfirmIn] = Field(max_length=200)


class LinkedInIn(BaseModel):
    text: str


class GitHubScanIn(BaseModel):
    username: str | None = None   # saved to the profile when given
    refresh: bool = False         # skip the 30-minute cache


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
        p.github_username = name or None
        db.commit()
    if not p.github_username:
        raise HTTPException(400, "Type your GitHub username first")
    try:
        s = get_settings()
        docs = github_documents(p.github_username, s.github_token, demo_dir=s.github_demo_dir, refresh=body.refresh)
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
    return _suggest(docs, graph)


@router.post("/extract/linkedin")
def extract_linkedin(body: LinkedInIn, user: User = Depends(current_user), graph: GraphStore = Depends(get_graph)):
    try:
        return _suggest([linkedin_document(body.text)], graph)
    except ValueError as e:
        raise HTTPException(400, str(e))


@router.post("/extract/linkedin/file")
async def extract_linkedin_file(file: UploadFile = File(...), user: User = Depends(current_user),
                                graph: GraphStore = Depends(get_graph)):
    """The student's own LinkedIn data: the "Get a copy of your data" ZIP, or the profile "Save to PDF" file."""
    data = await file.read(MAX_LINKEDIN_ZIP + 1)
    if len(data) > MAX_LINKEDIN_ZIP:
        raise HTTPException(413, "File larger than 50 MB. Ask LinkedIn for only Profile, Skills, Positions, "
                                 "Certifications and Education.")
    try:
        return _suggest(linkedin_documents(file.filename or "linkedin", data), graph)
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
