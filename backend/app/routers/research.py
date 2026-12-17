"""Objective 1 research data: consented student samples, annotation, evaluation and export.

Capture: when RESEARCH_COLLECTION is on and a student holds current research consent, each document they import
(GitHub README, LinkedIn text, certificate) is stored as a ResearchSample under a pseudonym (P001...), with the
student's own name, e-mail and GitHub username redacted and the model's predictions at that moment.

Researcher panel (role `researcher`): samples without identities, span annotation against ESCO, precision/recall/F1
per source, and a CSV export in the format of data/curated/student_annotations_to_collect.csv, so
ml/convert_annotations.py and the training scripts use it unchanged. Splits are by participant, never by document.
"""
from __future__ import annotations

import csv
import hashlib
import io
import re
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..db import get_db
from ..graph import get_graph
from ..graph.store import GraphStore
from ..models import ResearchParticipant, ResearchSample, Role, StudentProfile, User
from ..security import require_role

router = APIRouter(prefix="/research", tags=["research"], dependencies=[Depends(require_role(Role.researcher))])

STATUSES = ("new", "annotated", "reviewed", "excluded")
SPLIT_SALT = "skillpath-split-v1"   # changing it reshuffles every participant: don't, once training has started


# ---------------------------------------------------------------- capture

def consent_reference(profile: StudentProfile) -> str | None:
    """Current, valid consent only: an older information sheet version doesn't authorise collection."""
    s = get_settings()
    if not (s.research_collection and profile.research_consent and profile.research_consent_at
            and profile.research_consent_version == s.research_consent_version):
        return None
    return f"{profile.research_consent_version}@{profile.research_consent_at.date().isoformat()}"


def _participant(db: Session, user: User) -> ResearchParticipant:
    p = db.scalars(select(ResearchParticipant).where(ResearchParticipant.user_id == user.id)).first()
    if p is None:
        n = (db.scalar(select(func.max(ResearchParticipant.id))) or 0) + 1
        p = ResearchParticipant(user_id=user.id, code=f"P{n:03d}")
        db.add(p)
        db.flush()
    return p


def redact(text: str, user: User, profile: StudentProfile) -> str:
    """Remove the student's own identifiers before anything is stored (names in certificates, CV PDFs...)."""
    out = text
    if user.email:
        out = re.sub(re.escape(user.email), "[EMAIL]", out, flags=re.I)
    out = re.sub(r"[\w.+-]+@[\w-]+(\.[\w-]+)+", "[EMAIL]", out)
    if profile.github_username:
        out = re.sub(rf"\b{re.escape(profile.github_username)}\b", "[GITHUB]", out, flags=re.I)
    for part in (user.full_name or "").split():
        if len(part) >= 3:   # initials and short words would remove too much ordinary text
            out = re.sub(rf"\b{re.escape(part)}\b", "[NAME]", out, flags=re.I)
    return out


def capture(db: Session, user: User, docs, extractor) -> int:
    """Store consenting students' imported documents. Never raises: research capture must not break an import."""
    try:
        profile = db.scalars(select(StudentProfile).where(StudentProfile.user_id == user.id)).first()
        ref_consent = consent_reference(profile) if profile else None
        if ref_consent is None:
            return 0
        participant = _participant(db, user)
        stored = 0
        for d in docs:
            text = redact(d.text or "", user, profile).strip()
            if len(text) < 20:
                continue
            digest = hashlib.sha256(text.encode("utf-8")).hexdigest()
            exists = db.scalar(select(ResearchSample.id).where(
                ResearchSample.participant_id == participant.id, ResearchSample.source_type == d.source,
                ResearchSample.text_hash == digest))
            if exists:
                continue
            predictions = [{"start": c.start, "end": c.end, "text": c.text, "uris": list(c.skill_uris),
                            "confidence": round(float(c.confidence), 3), "method": c.method}
                           for c in extractor.extract(text) if c.skill_uris]
            ref = d.ref if d.source == "github" else {"linkedin": "LinkedIn", "certificate": "certificate"}.get(d.source, d.source)
            db.add(ResearchSample(participant_id=participant.id, source_type=d.source, ref=redact(ref, user, profile)[:200],
                                  text=text, text_hash=digest, signals=[list(s) for s in d.signals],
                                  predictions=predictions, method=extractor.method, consent_reference=ref_consent))
            stored += 1
        db.commit()
        return stored
    except Exception:   # noqa: BLE001 - log and carry on with the student's import
        import logging
        logging.getLogger("skillpath.research").exception("Research capture failed")
        db.rollback()
        return 0


def erase_participant(db: Session, user_id: int) -> int:
    """Consent withdrawn or account deleted: remove the pseudonym and every sample."""
    p = db.scalars(select(ResearchParticipant).where(ResearchParticipant.user_id == user_id)).first()
    if p is None:
        return 0
    n = db.execute(delete(ResearchSample).where(ResearchSample.participant_id == p.id)).rowcount or 0
    db.delete(p)
    return n


def participant_split(code: str) -> str:
    """Deterministic 70/15/15 split by participant, so one student's writing never crosses train and test."""
    x = int(hashlib.sha256(f"{SPLIT_SALT}:{code}".encode()).hexdigest()[:8], 16) / 0xFFFFFFFF
    return "train" if x < 0.70 else "validation" if x < 0.85 else "test"


# ---------------------------------------------------------------- panel

@router.get("/overview")
def overview(db: Session = Depends(get_db)):
    s = get_settings()
    by = db.execute(select(ResearchSample.source_type, ResearchSample.status, func.count(ResearchSample.id))
                    .group_by(ResearchSample.source_type, ResearchSample.status)).all()
    table: dict[str, dict[str, int]] = {}
    for source, status, n in by:
        table.setdefault(source, {k: 0 for k in STATUSES})[status] = n
    codes = db.scalars(select(ResearchParticipant.code)).all()
    splits = {"train": 0, "validation": 0, "test": 0}
    for c in codes:
        splits[participant_split(c)] += 1
    consenting = db.scalar(select(func.count(StudentProfile.id)).where(
        StudentProfile.research_consent.is_(True),
        StudentProfile.research_consent_version == s.research_consent_version)) or 0
    return {"collection_enabled": s.research_collection, "info_sheet_set": bool(s.research_info_url),
            "consent_version": s.research_consent_version, "consenting_students": consenting,
            "participants": len(codes), "participant_splits": splits, "by_source": table,
            "samples": sum(n for _, _, n in by)}


@router.get("/samples")
def samples(source: str | None = None, status: str | None = None, participant: str | None = None,
            limit: int = Query(200, ge=1, le=1000), db: Session = Depends(get_db)):
    q = select(ResearchSample, ResearchParticipant.code).join(
        ResearchParticipant, ResearchParticipant.id == ResearchSample.participant_id)
    if source:
        q = q.where(ResearchSample.source_type == source)
    if status:
        q = q.where(ResearchSample.status == status)
    if participant:
        q = q.where(ResearchParticipant.code == participant.upper())
    rows = db.execute(q.order_by(ResearchSample.id.desc()).limit(limit)).all()
    return [{"id": r.id, "participant": code, "split": participant_split(code), "source_type": r.source_type, "ref": r.ref,
             "length": len(r.text), "preview": r.text[:160], "predictions": len(r.predictions or []),
             "gold": len(r.annotation or []) if r.annotation is not None else None, "status": r.status,
             "created_at": r.created_at.isoformat() if r.created_at else None} for r, code in rows]


def _labels(graph: GraphStore, uris: set[str]) -> dict[str, str]:
    return {u: s.label for u, s in graph.skills({u for u in uris if u}).items()}


@router.get("/samples/{sample_id}")
def sample(sample_id: int, db: Session = Depends(get_db), graph: GraphStore = Depends(get_graph)):
    row = db.get(ResearchSample, sample_id)
    if row is None:
        raise HTTPException(404, "Sample not found")
    code = db.scalar(select(ResearchParticipant.code).where(ResearchParticipant.id == row.participant_id))
    uris = {u for p in row.predictions or [] for u in p["uris"]} | {a.get("uri") for a in row.annotation or []}
    names = {u.id: u.full_name or u.email for u in db.scalars(select(User).where(
        User.id.in_([i for i in (row.annotator_id, row.reviewer_id) if i])))}
    return {"id": row.id, "participant": code, "split": participant_split(code), "source_type": row.source_type,
            "ref": row.ref, "text": row.text, "signals": row.signals, "predictions": row.predictions, "method": row.method,
            "annotation": row.annotation, "status": row.status, "note": row.note, "consent_reference": row.consent_reference,
            "labels": _labels(graph, uris), "annotator": names.get(row.annotator_id), "reviewer": names.get(row.reviewer_id),
            "annotated_at": row.annotated_at.isoformat() if row.annotated_at else None,
            "reviewed_at": row.reviewed_at.isoformat() if row.reviewed_at else None}


class Span(BaseModel):
    start: int = Field(ge=0)
    end: int = Field(gt=0)
    uri: str | None = Field(default=None, max_length=300)   # None = a real skill that has no ESCO concept


class AnnotationIn(BaseModel):
    spans: list[Span] = Field(max_length=500)
    status: str = Field(default="annotated", pattern="^(annotated|excluded)$")
    note: str | None = Field(default=None, max_length=2000)


@router.put("/samples/{sample_id}/annotation")
def annotate(sample_id: int, body: AnnotationIn, user: User = Depends(require_role(Role.researcher)),
             db: Session = Depends(get_db), graph: GraphStore = Depends(get_graph)):
    row = db.get(ResearchSample, sample_id)
    if row is None:
        raise HTTPException(404, "Sample not found")
    spans = sorted({(s.start, s.end, s.uri) for s in body.spans})
    for start, end, uri in spans:
        if end <= start or end > len(row.text):
            raise HTTPException(422, f"Span {start}-{end} is outside the text")
        if not row.text[start:end].strip():
            raise HTTPException(422, f"Span {start}-{end} is empty")
    unknown = {u for _, _, u in spans if u} - set(graph.skills({u for _, _, u in spans if u}))
    if unknown:
        raise HTTPException(422, f"Unknown ESCO skill: {sorted(unknown)[0]}")
    row.annotation = [{"start": s, "end": e, "text": row.text[s:e], "uri": u} for s, e, u in spans]
    row.status, row.note = body.status, body.note
    row.annotator_id, row.annotated_at = user.id, datetime.now(timezone.utc)
    row.reviewer_id = row.reviewed_at = None   # a changed annotation needs reviewing again
    db.commit()
    return {"ok": True, "status": row.status}


@router.post("/samples/{sample_id}/review")
def review(sample_id: int, user: User = Depends(require_role(Role.researcher)), db: Session = Depends(get_db)):
    """Second check of an annotation. Only reviewed samples are exported as gold standard."""
    row = db.get(ResearchSample, sample_id)
    if row is None:
        raise HTTPException(404, "Sample not found")
    if row.status != "annotated":
        raise HTTPException(409, "Annotate the sample first.")
    row.status, row.reviewer_id, row.reviewed_at = "reviewed", user.id, datetime.now(timezone.utc)
    db.commit()
    return {"ok": True, "self_reviewed": row.reviewer_id == row.annotator_id}


@router.post("/samples/{sample_id}/reopen")
def reopen(sample_id: int, db: Session = Depends(get_db)):
    row = db.get(ResearchSample, sample_id)
    if row is None:
        raise HTTPException(404, "Sample not found")
    row.status = "annotated" if row.annotation is not None and row.status == "reviewed" else "new"
    row.reviewer_id = row.reviewed_at = None
    db.commit()
    return {"ok": True, "status": row.status}


# ---------------------------------------------------------------- evaluation

def _prf(tp: int, fp: int, fn: int) -> dict:
    p = tp / (tp + fp) if tp + fp else 0.0
    r = tp / (tp + fn) if tp + fn else 0.0
    f = 2 * p * r / (p + r) if p + r else 0.0
    return {"precision": round(p, 4), "recall": round(r, 4), "f1": round(f, 4), "tp": tp, "fp": fp, "fn": fn}


@router.get("/evaluation")
def evaluation(include_annotated: bool = False, split: str | None = Query(None, pattern="^(train|validation|test)$"),
               db: Session = Depends(get_db)):
    """The stored predictions against the gold annotation, per source and overall.

    * span (exact): predicted character span == gold span
    * span (overlap): spans overlap (lenient)
    * skill set: per document, the set of ESCO skills predicted (only unambiguous predictions) vs annotated
    """
    statuses = ["reviewed", "annotated"] if include_annotated else ["reviewed"]
    rows = db.execute(select(ResearchSample, ResearchParticipant.code)
                      .join(ResearchParticipant, ResearchParticipant.id == ResearchSample.participant_id)
                      .where(ResearchSample.status.in_(statuses))).all()
    groups: dict[str, dict[str, list[int]]] = {}
    docs: dict[str, int] = {}
    for row, code in rows:
        if split and participant_split(code) != split:
            continue
        gold = row.annotation or []
        pred = row.predictions or []
        gs = {(g["start"], g["end"]) for g in gold}
        ps = {(p["start"], p["end"]) for p in pred}
        exact = len(gs & ps)
        overlap_tp = sum(any(a < d and c < b for c, d in gs) for a, b in ps)
        overlap_found = sum(any(a < d and c < b for a, b in ps) for c, d in gs)
        gu = {g["uri"] for g in gold if g.get("uri")}
        pu = {p["uris"][0] for p in pred if len(p["uris"]) == 1}
        for key in (row.source_type, "all"):
            m = groups.setdefault(key, {"exact": [0, 0, 0], "overlap": [0, 0, 0], "skills": [0, 0, 0]})
            m["exact"][0] += exact; m["exact"][1] += len(ps) - exact; m["exact"][2] += len(gs) - exact
            m["overlap"][0] += overlap_tp; m["overlap"][1] += len(ps) - overlap_tp; m["overlap"][2] += len(gs) - overlap_found
            m["skills"][0] += len(gu & pu); m["skills"][1] += len(pu - gu); m["skills"][2] += len(gu - pu)
            docs[key] = docs.get(key, 0) + 1
    return {"documents": docs, "statuses": statuses, "split": split or "all",
            "results": {k: {"span_exact": _prf(*v["exact"]), "span_overlap": _prf(*v["overlap"]), "skill_set": _prf(*v["skills"])}
                        for k, v in groups.items()},
            "note": "Small samples give unstable figures; report the document count with every number."}


# ---------------------------------------------------------------- export

EXPORT_COLUMNS = ["record_id", "participant_pseudonym", "source_type", "consent_reference", "document_id", "text",
                  "span_start_inclusive", "span_end_exclusive", "skill_text", "esco_skill_uri_or_unmapped",
                  "annotator", "reviewer", "split", "annotation_status"]


@router.get("/export.csv")
def export_csv(include_annotated: bool = False, db: Session = Depends(get_db)):
    """Gold annotations as data/curated/student_annotations_to_collect.csv (feed it to ml/convert_annotations.py).
    Annotators are written as A1, A2... so the file holds no staff names either."""
    statuses = ["reviewed", "annotated"] if include_annotated else ["reviewed"]
    rows = db.execute(select(ResearchSample, ResearchParticipant.code)
                      .join(ResearchParticipant, ResearchParticipant.id == ResearchSample.participant_id)
                      .where(ResearchSample.status.in_(statuses)).order_by(ResearchSample.id)).all()
    staff: dict[int, str] = {}
    tag = lambda uid: staff.setdefault(uid, f"A{len(staff) + 1}") if uid else ""  # noqa: E731
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(EXPORT_COLUMNS)
    n = 0
    for row, code in rows:
        doc_id = f"S{row.id:05d}"
        base = [code, row.source_type, row.consent_reference, doc_id, row.text]
        tail = [tag(row.annotator_id), tag(row.reviewer_id), participant_split(code), row.status]
        spans = row.annotation or []
        if not spans:   # a document with no skills is still a negative example
            n += 1
            w.writerow([f"R{n:06d}", *base, "", "", "", "", *tail])
        for s in spans:
            n += 1
            w.writerow([f"R{n:06d}", *base, s["start"], s["end"], s["text"], s.get("uri") or "unmapped", *tail])
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d")
    return Response(out.getvalue(), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="student_annotations_{stamp}.csv"'})
