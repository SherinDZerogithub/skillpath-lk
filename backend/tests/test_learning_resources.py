"""Curated learning resources (Objective 3) load as pending CGU review, keep price/date/note, and reload safely."""
from sqlalchemy import func, select
from sqlalchemy.orm import Session

PG_TUTORIAL = "https://www.postgresql.org/docs/current/tutorial.html"


def test_curated_resources_load_pending_with_price_and_note(client):
    from app.db import get_engine
    from app.models import LearningResource, ReviewStatus
    from scripts.load_reference_data import load_postgres

    with Session(get_engine()) as db:
        pg = db.scalars(select(LearningResource).where(LearningResource.url == PG_TUTORIAL,
                                                       LearningResource.is_demo.is_(False))).all()
        # one URL can teach several skills: PostgreSQL, query languages, use databases
        assert len({r.skill_uri for r in pg}) == 3
        assert all(r.review_status == ReviewStatus.pending for r in pg)  # nothing reaches students unreviewed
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
