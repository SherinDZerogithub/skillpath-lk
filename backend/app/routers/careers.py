from dataclasses import asdict
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field, HttpUrl
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..db import get_db
from ..graph import get_graph
from ..graph.store import GraphStore
from ..models import AuditLog, LearningResource, ReviewStatus, SalaryObservation, User
from ..security import current_user
from ..services.gap import compare_careers, skill_gap
from ..services.roadmap import PrerequisiteCycle, build_roadmap
from ..services.onet import get_onet
from ..services.salary import official_benchmark, summarise
from .profile import confirmed_skill_uris

router = APIRouter(tags=["careers"])


class ResourceSuggestionIn(BaseModel):
    title: str = Field(min_length=1, max_length=300)
    url: HttpUrl
    skill_uri: str = Field(min_length=1, max_length=300)
    why: str | None = Field(default=None, max_length=500)


@router.post("/resources/suggest", status_code=201)
def suggest_resource(body: ResourceSuggestionIn, user: User = Depends(current_user),
                     db: Session = Depends(get_db), graph: GraphStore = Depends(get_graph)):
    if graph.skill(body.skill_uri) is None:
        raise HTTPException(404, "Unknown ESCO skill")
    url = str(body.url)
    if len(url) > 500:
        raise HTTPException(422, "Resource link must be 500 characters or fewer")
    if db.scalars(select(LearningResource.id).where(
            LearningResource.skill_uri == body.skill_uri, LearningResource.url == url)).first() is not None:
        raise HTTPException(409, "Someone already suggested this link.")
    pending = db.scalar(select(func.count()).select_from(LearningResource).where(
        LearningResource.suggested_by == user.id, LearningResource.review_status == ReviewStatus.pending))
    if pending >= 10:
        raise HTTPException(429, "You have 10 suggestions waiting for review.")
    title = body.title.strip()
    if not title:
        raise HTTPException(422, "Title is required")
    provider = urlsplit(url).hostname or ""
    row = LearningResource(title=title, provider=provider[:200], url=url,
                           skill_uri=body.skill_uri, review_status=ReviewStatus.pending,
                           suggested_by=user.id, note=body.why)
    db.add(row)
    db.flush()
    db.add(AuditLog(actor_id=user.id, action="suggest.resource", target=str(row.id)))
    db.commit()
    return {"id": row.id}


class SkillOut(BaseModel):
    uri: str
    label: str
    skill_type: str = ""


class OccupationOut(BaseModel):
    uri: str
    label: str
    display_name: str
    is_target: bool


def _skills(graph: GraphStore, uris) -> list[SkillOut]:
    found = graph.skills(set(uris))
    return [SkillOut(uri=u, label=found[u].label if u in found else u, skill_type=found[u].skill_type if u in found else "")
            for u in uris]


@router.get("/graph/stats")
def graph_stats(graph: GraphStore = Depends(get_graph)):
    return graph.stats()


@router.get("/skills/search", response_model=list[SkillOut])
def search_skills(q: str = Query(min_length=1), graph: GraphStore = Depends(get_graph)):
    return [SkillOut(uri=s.uri, label=s.label, skill_type=s.skill_type) for s in graph.search_skills(q)]


@router.get("/careers", response_model=list[OccupationOut])
def careers(targets_only: bool = True, graph: GraphStore = Depends(get_graph)):
    return [OccupationOut(uri=o.uri, label=o.label, display_name=o.display_name, is_target=o.is_target)
            for o in graph.occupations(targets_only)]


@router.get("/careers/gap")
def gap(occupation_uri: str, user: User = Depends(current_user), db: Session = Depends(get_db),
        graph: GraphStore = Depends(get_graph)):
    if graph.occupation(occupation_uri) is None:
        raise HTTPException(404, "Unknown occupation")
    r = skill_gap(graph, occupation_uri, confirmed_skill_uris(db, user))
    return {
        "occupation_uri": occupation_uri,
        "essential_coverage": r.essential_coverage,
        "have_essential": _skills(graph, r.have_essential),
        "missing_essential": _skills(graph, r.missing_essential),
        "have_optional": _skills(graph, r.have_optional),
        "missing_optional": _skills(graph, r.missing_optional),
    }


@router.get("/careers/compare")
def compare(user: User = Depends(current_user), db: Session = Depends(get_db), graph: GraphStore = Depends(get_graph)):
    uris = [o.uri for o in graph.occupations(targets_only=True)]
    return [{"occupation_uri": r.occupation_uri, "display_name": graph.occupation(r.occupation_uri).display_name,
             "essential_coverage": r.essential_coverage, "missing_essential": len(r.missing_essential)}
            for r in compare_careers(graph, confirmed_skill_uris(db, user), uris)]


@router.get("/careers/roadmap")
def roadmap(occupation_uri: str, include_optional: bool = False, user: User = Depends(current_user),
            db: Session = Depends(get_db), graph: GraphStore = Depends(get_graph)):
    if graph.occupation(occupation_uri) is None:
        raise HTTPException(404, "Unknown occupation")
    known = confirmed_skill_uris(db, user)
    try:
        rm = build_roadmap(graph, occupation_uri, known, include_optional)
        # The whole path, including skills already covered, so the road view keeps its shape as skills get done.
        full = build_roadmap(graph, occupation_uri, set(), include_optional)
    except PrerequisiteCycle as e:
        raise HTTPException(409, str(e))
    all_uris = {u for step in rm.steps for u in step}
    resources = db.scalars(select(LearningResource).where(
        LearningResource.skill_uri.in_(all_uris), LearningResource.review_status == ReviewStatus.approved)).all()
    by_skill: dict[str, list] = {}
    for res in resources:
        by_skill.setdefault(res.skill_uri, []).append(
            {"title": res.title, "provider": res.provider, "url": res.url, "is_local": res.is_local,
             "cost_lkr": float(res.cost_lkr) if res.cost_lkr is not None else None})
    return {
        "occupation_uri": occupation_uri,
        "essential_coverage": rm.essential_coverage,
        "ordered_by_prerequisites": rm.ordered_by_prerequisites,
        "steps": [[{**s.model_dump(), "resources": by_skill.get(s.uri, [])} for s in _skills(graph, step)]
                  for step in rm.steps],
        "full_steps": [[{**s.model_dump(), "known": s.uri in known} for s in _skills(graph, step)]
                       for step in full.steps],
    }


@router.get("/careers/onet")
def onet_profile(occupation_uri: str, graph: GraphStore = Depends(get_graph)):
    """O*NET 30.3 evidence for a target career via the CGU-approved ESCO-O*NET mapping (404 if unmapped)."""
    if graph.occupation(occupation_uri) is None:
        raise HTTPException(404, "Unknown occupation")
    profile = get_onet().profile(occupation_uri)
    if profile is None:
        raise HTTPException(404, "No O*NET occupation is linked to this career")
    return asdict(profile)


@router.get("/careers/salary")
def salary(occupation_uri: str, db: Session = Depends(get_db)):
    query = select(SalaryObservation).where(
        SalaryObservation.occupation_uri == occupation_uri,
        SalaryObservation.review_status == ReviewStatus.approved)
    if not get_settings().show_demo_salaries:
        query = query.where(SalaryObservation.is_demo.is_(False))
    rows = db.scalars(query).all()
    return [asdict(s) for s in summarise(rows)]


@router.get("/careers/salary/benchmark")
def salary_benchmark():
    """Official sector and occupation-group averages. Every target career is an ISCO-08 professional
    (major group 2, checked by scripts.validate_datasets), so the same figures apply to all of them."""
    return asdict(official_benchmark(get_settings().reference_dir))


@router.get("/careers/salary/scale")
def salary_scale(db: Session = Depends(get_db)):
    query = select(SalaryObservation).where(SalaryObservation.review_status == ReviewStatus.approved)
    if not get_settings().show_demo_salaries:
        query = query.where(SalaryObservation.is_demo.is_(False))
    summaries = summarise(db.scalars(query).all())
    values = [s.median_max_lkr for s in summaries if s.sufficient and s.median_max_lkr is not None]
    return {"max_lkr": max(values) if values else None}
