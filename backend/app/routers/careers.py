from dataclasses import asdict

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..graph import get_graph
from ..graph.store import GraphStore
from ..models import LearningResource, ReviewStatus, SalaryObservation, User
from ..security import current_user
from ..services.gap import compare_careers, skill_gap
from ..services.roadmap import PrerequisiteCycle, build_roadmap
from ..services.salary import summarise
from .profile import confirmed_skill_uris

router = APIRouter(tags=["careers"])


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
    try:
        rm = build_roadmap(graph, occupation_uri, confirmed_skill_uris(db, user), include_optional)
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
    }


@router.get("/careers/salary")
def salary(occupation_uri: str, db: Session = Depends(get_db)):
    rows = db.scalars(select(SalaryObservation).where(
        SalaryObservation.occupation_uri == occupation_uri,
        SalaryObservation.review_status == ReviewStatus.approved)).all()
    return [asdict(s) for s in summarise(rows)]
