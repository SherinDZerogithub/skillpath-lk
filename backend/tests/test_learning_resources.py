"""CGU-approved curated datasets (learning resources, prerequisites, O*NET mapping) load as approved and reload safely."""
from sqlalchemy import func, select
from sqlalchemy.orm import Session

PG_TUTORIAL = "https://www.postgresql.org/docs/current/tutorial.html"


def test_curated_resources_load_approved_with_price_and_note(client):
    from app.db import get_engine
    from app.models import LearningResource, ReviewStatus
    from scripts.load_reference_data import load_postgres

    with Session(get_engine()) as db:
        pg = db.scalars(select(LearningResource).where(LearningResource.url == PG_TUTORIAL,
                                                       LearningResource.is_demo.is_(False))).all()
        # one URL can teach several skills: PostgreSQL, query languages, use databases
        assert len({r.skill_uri for r in pg}) == 3
        assert all(r.review_status == ReviewStatus.approved for r in pg)  # the CGU approved the curated list
        assert all(float(r.cost_lkr) == 0 for r in pg) and all(r.note for r in pg)
        istqb = db.scalars(select(LearningResource).where(LearningResource.url == "https://www.istqb.org/",
                                                          LearningResource.is_demo.is_(False))).one()
        assert istqb.cost_lkr is None  # blank price = not checked, must not show as "Free"
        uom = db.scalars(select(LearningResource).where(LearningResource.url.like("https://open.uom.lk/%"),
                                                        LearningResource.is_demo.is_(False))).one()
        assert uom.is_local
        before = db.scalar(select(func.count()).select_from(LearningResource))

    load_postgres()  # running the loader again adds nothing
    with Session(get_engine()) as db:
        assert db.scalar(select(func.count()).select_from(LearningResource)) == before


def test_validator_reports_resource_coverage():
    from app.config import get_settings
    from scripts.validate_datasets import validate

    s = get_settings()
    rep = validate(s.reference_dir, s.curated_dir)
    assert not rep.errors
    assert any(line.startswith("Learning resources:") for line in rep.info)


def test_curated_prerequisites_load_approved_and_order_roadmaps(client, caplog, graph):
    from app.db import get_engine
    from app.models import PrerequisiteReview, ReviewStatus
    from app.routers.admin import sync_prerequisites
    from scripts.load_reference_data import load_postgres
    from tests.test_api import login

    from app.config import get_settings
    from app.graph.store import read_csv

    curated = {(r["prerequisite_skill_uri"], r["dependent_skill_uri"], r["scope"])
               for r in read_csv(get_settings().curated_dir / "prerequisites.csv")}
    with Session(get_engine()) as db:
        rows = db.scalars(select(PrerequisiteReview)).all()
        loaded = {(r.prerequisite_skill_uri, r.dependent_skill_uri, r.scope): r for r in rows}
        assert len(curated) >= 50 and curated <= set(loaded)
        assert all(loaded[k].review_status == ReviewStatus.approved and not loaded[k].is_demo for k in curated)
        n = sync_prerequisites(db, graph)
    assert n == len(graph.prerequisite_edges(None)) >= len(curated)
    load_postgres()  # idempotent
    with Session(get_engine()) as db:
        assert db.scalar(select(func.count()).select_from(PrerequisiteReview)) == len(rows)

    h = login(client, caplog, "roadmap-order@sjp.ac.lk")
    careers = {c["display_name"]: c["uri"] for c in client.get("/api/careers").json()}
    rm = client.get("/api/careers/roadmap", params={"occupation_uri": careers["Web Developer"]}, headers=h).json()
    assert rm["ordered_by_prerequisites"] and len(rm["steps"]) > 1
    assert any(s["resources"] for step in rm["steps"] for s in step)  # approved resources reach students


def test_onet_profile_for_every_target_career(client):
    careers = client.get("/api/careers").json()
    assert len(careers) >= 10
    for c in careers:
        r = client.get("/api/careers/onet", params={"occupation_uri": c["uri"]})
        assert r.status_code == 200, c["display_name"]
        body = r.json()
        assert body["soc_code"] and body["title"] and body["tasks"] and body["in_demand_technologies"]
        assert isinstance(body["top_skills"], list) and "CC BY 4.0" in body["attribution"]  # newer SOCs have no ratings
    assert client.get("/api/careers/onet", params={"occupation_uri": "nope"}).status_code == 404
