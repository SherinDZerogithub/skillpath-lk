"""Load or remove the synthetic DEMO dataset.

    python -m scripts.seed_demo          # (re)load demo users, edges, salaries, resources, listings
    python -m scripts.seed_demo --wipe   # remove every demo record

Every row created here has is_demo = True (or belongs to a demo user), so --wipe removes exactly
these rows and nothing that real students, CGU staff or the supervisor created. Run --wipe before
the real user study, then load the reviewed real data.
"""
import argparse
import csv
import json
import random
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sqlalchemy import delete, or_, select  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from app.config import get_settings  # noqa: E402
from app.db import get_engine, init_db  # noqa: E402
from app.graph import get_graph  # noqa: E402
from app.graph.store import read_csv  # noqa: E402
from app.models import (  # noqa: E402
    AuditLog, Department, LearningResource, Listing, Message, Milestone, PostalLocation, PrerequisiteReview,
    ReviewStatus, Role, SalaryObservation, SessionRequest, SkillSource, StudentProfile, StudentSkill, User,
)
from app.routers.admin import sync_prerequisites  # noqa: E402
from app.services.extraction.dictionary import DictionaryExtractor  # noqa: E402

S = get_settings()
DEMO = S.reference_dir.parent / "demo"
NOW = datetime.now(timezone.utc)

# Invented monthly LKR entry-level midpoints, only to make the salary screens work. NOT real figures.
SYNTHETIC_ENTRY_LKR = {
    "Software Engineer": 120000, "Web Developer": 100000, "Mobile Developer": 110000, "QA Engineer": 90000,
    "Data Analyst": 100000, "Data Scientist": 150000, "AI Engineer": 160000, "Cloud Engineer": 150000,
    "DevOps Engineer": 160000, "Cybersecurity Engineer": 140000,
}
LEVEL_FACTOR = {"entry": 1.0, "mid": 2.0, "senior": 3.5}

LISTINGS = [  # (persona key, skill label, title, price LKR, mode)
    ("nimal", "Java (computer programming)", "Java OOP basics for 1st years", 500, "both"),
    ("tharushi", "query languages", "SQL queries from zero", 0, "online"),
    ("kasun", "Jenkins (tools for software configuration management)", "Your first Jenkins pipeline", 750, "online"),
    ("ishara", "style sheet languages", "CSS layouts: flexbox and grid", 400, "in_person"),
    ("sanduni", "execute software tests", "Writing good test cases", 0, "both"),
    ("dilan", "Python (computer programming)", "Python for data work", 600, "in_person"),
]


def skill_uris_by_label() -> dict[str, str]:
    return {r["preferredLabel"].strip(): r["conceptUri"] for r in read_csv(S.reference_dir / "esco" / "skills.csv")}


def wipe(db: Session) -> None:
    demo_users = select(User.id).where(User.is_demo.is_(True))
    demo_listings = select(Listing.id).where(or_(Listing.is_demo.is_(True), Listing.tutor_id.in_(demo_users)))
    demo_requests = select(SessionRequest.id).where(or_(SessionRequest.listing_id.in_(demo_listings),
                                                        SessionRequest.learner_id.in_(demo_users)))
    demo_profiles = select(StudentProfile.id).where(StudentProfile.user_id.in_(demo_users))
    from app.models import Report
    db.execute(delete(Report).where(or_(Report.reporter_id.in_(demo_users), Report.listing_id.in_(demo_listings))))
    db.execute(delete(Message).where(Message.request_id.in_(demo_requests)))
    db.execute(delete(SessionRequest).where(SessionRequest.id.in_(demo_requests)))
    db.execute(delete(Listing).where(Listing.id.in_(demo_listings)))
    db.execute(delete(StudentSkill).where(StudentSkill.profile_id.in_(demo_profiles)))
    db.execute(delete(Milestone).where(Milestone.profile_id.in_(demo_profiles)))
    db.execute(delete(StudentProfile).where(StudentProfile.id.in_(demo_profiles)))
    for model in (PrerequisiteReview, SalaryObservation, LearningResource):
        db.execute(delete(model).where(model.is_demo.is_(True)))
    # Real records reviewed by a demo account lose that reviewer, but keep their own status.
    for model in (PrerequisiteReview, SalaryObservation, LearningResource):
        db.execute(model.__table__.update().where(model.reviewer_id.in_(demo_users)).values(reviewer_id=None))
    db.execute(delete(AuditLog).where(AuditLog.actor_id.in_(demo_users)))
    db.execute(delete(User).where(User.is_demo.is_(True)))
    db.flush()


def seed(db: Session) -> dict[str, int]:
    wipe(db)
    labels = skill_uris_by_label()
    targets = {r["display_name"]: r["esco_occupation_uri"] for r in read_csv(S.curated_dir / "target_careers.csv")}
    personas = json.loads((DEMO / "personas.json").read_text(encoding="utf-8"))
    extractor = DictionaryExtractor(get_graph().aliases())

    cgu = User(email="demo.cgu@sjp.ac.lk", full_name="Demo CGU Reviewer", role=Role.cgu, is_demo=True,
               email_verified_at=NOW)
    it = User(email="demo.itadmin@sjp.ac.lk", full_name="Demo IT Admin", role=Role.it_admin, is_demo=True,
              email_verified_at=NOW)
    db.add_all([cgu, it])
    db.flush()

    users: dict[str, User] = {}
    for p in personas:
        dept = db.scalars(select(Department).where(Department.name == p["department"])).first()
        if dept is None:
            dept = Department(name=p["department"], faculty="Faculty of Computing")
            db.add(dept)
            db.flush()
        u = User(email=p["email"], full_name=p["full_name"], role=Role.student, department_id=dept.id, is_demo=True,
                 email_verified_at=NOW)
        db.add(u)
        db.flush()
        prof = StudentProfile(user_id=u.id, github_username=p["github"], postal_code=p["postal_code"],
                              target_occupation_uri=targets.get(p["target"]))
        db.add(prof)
        db.flush()
        seen = set()
        for c in extractor.extract(p["linkedin"]):
            if len(c.skill_uris) == 1 and c.skill_uris[0] not in seen:
                seen.add(c.skill_uris[0])
                db.add(StudentSkill(profile_id=prof.id, skill_uri=c.skill_uris[0], source=SkillSource.linkedin,
                                    evidence_text=c.text, confidence=c.confidence, confirmed=True))
        users[p["key"]] = u

    # Draft prerequisite edges, approved by the demo CGU account so roadmaps are ordered.
    edges = 0
    for r in read_csv(DEMO / "prerequisites_draft.csv"):
        a, b = labels.get(r["prerequisite_label"]), labels.get(r["dependent_label"])
        if not a or not b:
            raise SystemExit(f"Unknown ESCO label in prerequisites_draft.csv: {r}")
        db.add(PrerequisiteReview(prerequisite_skill_uri=a, dependent_skill_uri=b, scope=r["scope"],
                                  evidence_url=r["evidence_url"], evidence_location=r["evidence_location"],
                                  rationale=r["rationale"] + " [student draft - pending real supervisor review]",
                                  review_status=ReviewStatus.approved, reviewer_id=cgu.id, reviewed_at=NOW, is_demo=True))
        edges += 1

    rng = random.Random(42)
    salaries = 0
    for career, entry in SYNTHETIC_ENTRY_LKR.items():
        for level, factor in LEVEL_FACTOR.items():
            for i in range(3):
                mid = entry * factor * rng.uniform(0.9, 1.1)
                db.add(SalaryObservation(
                    occupation_uri=targets[career], job_title=f"{career} ({level})", experience_level=level,
                    min_lkr=round(mid * 0.85, -3), max_lkr=round(mid * 1.15, -3), observation_date=date.today() - timedelta(days=7 * i),
                    location="Colombo", source_name="SYNTHETIC DEMO - not real data",
                    source_url="https://example.com/synthetic-demo", method="other",
                    review_status=ReviewStatus.approved, reviewer_id=cgu.id, reviewed_at=NOW, is_demo=True))
                salaries += 1

    resources = 0
    for r in read_csv(DEMO / "resources_demo.csv"):
        uri = labels.get(r["skill_label"])
        if not uri:
            raise SystemExit(f"Unknown ESCO label in resources_demo.csv: {r['skill_label']}")
        db.add(LearningResource(title=r["title"], provider=r["provider"], url=r["url"], skill_uri=uri,
                                is_local=r["is_local"] == "true", cost_lkr=float(r["cost_lkr"]) if r["cost_lkr"] else None,
                                page_checked=date.today(), review_status=ReviewStatus.approved, reviewer_id=cgu.id,
                                reviewed_at=NOW, is_demo=True))
        resources += 1

    listings = {}
    for key, label, title, price, mode in LISTINGS:
        p = next(x for x in personas if x["key"] == key)
        loc = db.scalars(select(PostalLocation).where(PostalLocation.postal_code == p["postal_code"])).first()
        area = select(PostalLocation.point).where(PostalLocation.id == loc.id).scalar_subquery() if loc else None
        listing = Listing(tutor_id=users[key].id, skill_uri=labels[label], title=title,
                          description=f"{title}. Demo listing by a fictional student.",
                          price_lkr=price if S.allow_paid_sessions else 0, mode=mode,
                          area=area, area_label=f"{loc.place_name}, {loc.province}" if loc else None, is_demo=True)
        db.add(listing)
        db.flush()
        listings[key] = listing
    req = SessionRequest(listing_id=listings["nimal"].id, learner_id=users["tharushi"].id, note="Can we meet on Saturday?")
    db.add(req)
    db.flush()
    db.add_all([Message(request_id=req.id, sender_id=users["tharushi"].id, body="Hi! Is Saturday 10am OK?"),
                Message(request_id=req.id, sender_id=users["nimal"].id, body="Yes, at the faculty library.")])
    db.flush()
    return {"users": len(users) + 2, "prerequisite_edges": edges, "salary_records": salaries,
            "resources": resources, "listings": len(listings)}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--wipe", action="store_true", help="remove all demo records and exit")
    ap.add_argument("--if-empty", action="store_true",
                    help="seed only when no demo data exists (keeps changes you made to demo accounts)")
    a = ap.parse_args()
    init_db()
    with Session(get_engine()) as db:
        has_demo = db.scalars(select(User.id).where(User.is_demo.is_(True)).limit(1)).first() is not None
        if a.wipe:
            wipe(db)
            result = {"wiped": True}
        elif a.if_empty and has_demo:
            result = {"seeded": False, "reason": "demo data already present"}
        else:
            result = seed(db)
        db.flush()
        n = sync_prerequisites(db, get_graph())  # keep the knowledge graph in step with approved edges
        db.commit()
    print(json.dumps({**result, "approved_edges_in_graph": n}))


if __name__ == "__main__":
    main()
