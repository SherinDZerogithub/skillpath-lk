"""Load versioned reference datasets into Neo4j and PostgreSQL.

    python -m scripts.load_reference_data            # everything
    python -m scripts.load_reference_data --only graph
    python -m scripts.load_reference_data --only postgres

Neo4j   : ESCO skills, occupations, REQUIRES edges, aliases, target careers, and the O*NET occupations
          linked to the target careers through the approved ESCO-O*NET mapping (:RELATED_ONET).
Postgres: tables, GeoNames LK postal codes, departments of the Faculty of Computing, and the
          CGU-approved curated datasets: learning resources and prerequisite (learn-before) edges.
Approved prerequisite edges are pushed into the graph by the API at start-up (routers/admin.sync_prerequisites).
New items students or staff submit in the app still go through the CGU review queue.
"""
import argparse
import sys
from datetime import date, datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sqlalchemy import delete, select  # noqa: E402

from app.config import get_settings  # noqa: E402
from app.db import get_engine, init_db  # noqa: E402
from app.graph.store import read_csv  # noqa: E402

BATCH = 1000


def batches(rows, n=BATCH):
    for i in range(0, len(rows), n):
        yield rows[i:i + n]


def load_graph():
    from neo4j import GraphDatabase

    s = get_settings()
    esco = s.reference_dir / "esco"
    targets = {r["esco_occupation_uri"]: r["display_name"] for r in read_csv(s.curated_dir / "target_careers.csv")}
    driver = GraphDatabase.driver(s.neo4j_uri, auth=(s.neo4j_user, s.neo4j_password))

    def run(q, **p):
        driver.execute_query(q, p, database_="neo4j")

    run("CREATE CONSTRAINT skill_uri IF NOT EXISTS FOR (s:Skill) REQUIRE s.uri IS UNIQUE")
    run("CREATE CONSTRAINT occ_uri IF NOT EXISTS FOR (o:Occupation) REQUIRE o.uri IS UNIQUE")
    run("CREATE CONSTRAINT alias_text IF NOT EXISTS FOR (a:Alias) REQUIRE a.text IS UNIQUE")

    skills = [{"uri": r["conceptUri"], "label": r["preferredLabel"].strip(), "skillType": r["skillType"],
               "description": r.get("description", "")} for r in read_csv(esco / "skills.csv")]
    for b in batches(skills):
        run("UNWIND $rows AS r MERGE (s:Skill {uri: r.uri}) SET s += r", rows=b)

    occs = [{"uri": r["conceptUri"], "label": r["preferredLabel"].strip(), "iscoGroup": r["iscoGroup"],
             "isTarget": r["conceptUri"] in targets,
             "displayName": targets.get(r["conceptUri"], r["preferredLabel"].strip())}
            for r in read_csv(esco / "occupations.csv")]
    for b in batches(occs):
        run("UNWIND $rows AS r MERGE (o:Occupation {uri: r.uri}) SET o += r", rows=b)

    rels = [{"o": r["occupationUri"], "s": r["skillUri"], "t": r["relationType"]}
            for r in read_csv(esco / "occupation_skill_relations.csv")]
    for b in batches(rels):
        run("""UNWIND $rows AS r MATCH (o:Occupation {uri: r.o}), (s:Skill {uri: r.s})
               MERGE (o)-[q:REQUIRES]->(s) SET q.type = r.t""", rows=b)

    aliases = [{"a": r["alias_normalized"], "s": r["skill_uri"]} for r in read_csv(esco / "skill_aliases.csv")]
    for b in batches(aliases):
        run("""UNWIND $rows AS r MATCH (s:Skill {uri: r.s})
               MERGE (a:Alias {text: r.a}) MERGE (a)-[:ALIAS_OF]->(s)""", rows=b)

    onet = s.reference_dir / "onet"
    zones = {r["O*NET-SOC Code"]: int(r["Job Zone"]) for r in read_csv(onet / "job_zones.csv")}
    onet_occs = [{"code": r["O*NET-SOC Code"], "title": r["Title"], "description": r["Description"],
                  "jobZone": zones.get(r["O*NET-SOC Code"])} for r in read_csv(onet / "occupations.csv")]
    run("CREATE CONSTRAINT onet_code IF NOT EXISTS FOR (n:OnetOccupation) REQUIRE n.code IS UNIQUE")
    run("UNWIND $rows AS r MERGE (n:OnetOccupation {code: r.code}) SET n += r", rows=onet_occs)
    mapping = [{"o": r["esco_occupation_uri"], "c": r["onet_soc_code"]}
               for r in read_csv(s.curated_dir / "esco_onet_mapping.csv") if r["review_status"] == "approved"]
    run("MATCH (:Occupation)-[x:RELATED_ONET]->(:OnetOccupation) DELETE x")
    run("""UNWIND $rows AS r MATCH (o:Occupation {uri: r.o}), (n:OnetOccupation {code: r.c})
           MERGE (o)-[x:RELATED_ONET]->(n) SET x.socCode = r.c""", rows=mapping)
    driver.close()
    print(f"Neo4j: {len(skills)} skills, {len(occs)} occupations, {len(rels)} REQUIRES, {len(aliases)} aliases, "
          f"{len(onet_occs)} O*NET occupations, {len(mapping)} approved ESCO-O*NET links")


def _review_date(value: str | None) -> datetime:
    d = date.fromisoformat(value) if value else date.today()
    return datetime(d.year, d.month, d.day, tzinfo=timezone.utc)


FOC_DEPARTMENTS = [  # confirm the official names with the Faculty before the user study
    ("Department of Computer Science", "Faculty of Computing"),
    ("Department of Information Systems", "Faculty of Computing"),
    ("Department of Software Engineering", "Faculty of Computing"),
]


def load_postgres():
    from geoalchemy2.elements import WKTElement
    from sqlalchemy.orm import Session

    from app.models import Department, LearningResource, PostalLocation, ReviewStatus

    s = get_settings()
    init_db()
    with Session(get_engine()) as db:
        db.execute(delete(PostalLocation))
        rows = read_csv(s.reference_dir / "geonames" / "lk_postal_locations.csv")
        db.add_all(PostalLocation(
            postal_code=r["postal_code"], place_name=r["place_name"], district=r["admin_name2"] or None,
            province=r["admin_name1"] or None,
            point=WKTElement(f"POINT({float(r['longitude'])} {float(r['latitude'])})", srid=4326),
        ) for r in rows if r["latitude"] and r["longitude"])
        for name, faculty in FOC_DEPARTMENTS:
            if not db.scalars(select(Department).where(Department.name == name)).first():
                db.add(Department(name=name, faculty=faculty))
        # One URL may teach several skills (e.g. the PostgreSQL tutorial), so a row is new per (skill, URL).
        # Rows the CGU approved (mapping_status) reach students at once; the rest wait in the CGU Review queue.
        existing = {(a, b) for a, b in db.execute(select(LearningResource.skill_uri, LearningResource.url)).all()}
        res = upgraded = waiting = 0
        for r in read_csv(s.curated_dir / "learning_resources.csv"):
            approved = r["mapping_status"].startswith("approved")
            if (r["skill_uri"], r["url"]) in existing:
                if not approved:
                    continue
                # A database loaded before the approval still holds this curated row as pending: approve it.
                upgraded += db.execute(LearningResource.__table__.update().where(
                    LearningResource.skill_uri == r["skill_uri"], LearningResource.url == r["url"],
                    LearningResource.review_status == ReviewStatus.pending, LearningResource.is_demo.is_(False),
                    LearningResource.suggested_by.is_(None), LearningResource.submitted_by.is_(None),
                ).values(review_status=ReviewStatus.approved, reviewed_at=datetime.now(timezone.utc))).rowcount
                continue
            price = (r.get("price") or "").strip()
            checked = (r.get("page_checked") or "").strip()
            db.add(LearningResource(title=r["title"], provider=r["provider"], url=r["url"], skill_uri=r["skill_uri"],
                                    is_local=r["location"] == "Sri Lanka",
                                    cost_lkr=float(price) if price else None,  # blank = price not checked, never "free"
                                    page_checked=date.fromisoformat(checked) if checked else None,
                                    note=r.get("availability_note") or None,
                                    review_status=ReviewStatus.approved if approved else ReviewStatus.pending,
                                    reviewed_at=datetime.now(timezone.utc) if approved else None))
            existing.add((r["skill_uri"], r["url"]))
            res += approved
            waiting += not approved
        edges = load_prerequisites(db, s.curated_dir / "prerequisites.csv")
        db.commit()
    print(f"PostgreSQL: {len(rows)} postal locations, {res} new CGU-approved resources ({upgraded} approved in place), "
          f"{waiting} new resources waiting for CGU review, "
          f"{edges} new CGU-approved prerequisite edges")


def load_prerequisites(db, path: Path) -> int:
    """Approved learn-before edges from data/curated/prerequisites.csv. Re-running adds nothing; a matching
    demo or pending row becomes the real, approved record. Edges the CGU later rejects in the app stay rejected."""
    from app.models import PrerequisiteReview, ReviewStatus

    if not path.exists():
        return 0
    added = 0
    for r in read_csv(path):
        if r.get("review_status") != "approved":
            continue
        key = (r["prerequisite_skill_uri"], r["dependent_skill_uri"], r.get("scope") or "global")
        row = db.scalars(select(PrerequisiteReview).where(
            PrerequisiteReview.prerequisite_skill_uri == key[0], PrerequisiteReview.dependent_skill_uri == key[1],
            PrerequisiteReview.scope == key[2])).first()
        if row is not None:
            if row.is_demo or row.review_status == ReviewStatus.pending:
                row.is_demo, row.review_status = False, ReviewStatus.approved
                row.reviewed_at, row.reviewer_id = _review_date(r.get("review_date")), None
            continue
        db.add(PrerequisiteReview(prerequisite_skill_uri=key[0], dependent_skill_uri=key[1], scope=key[2],
                                  evidence_url=r.get("evidence_url") or None,
                                  evidence_location=r.get("evidence_location") or None,
                                  rationale=r.get("rationale") or None, review_status=ReviewStatus.approved,
                                  reviewed_at=_review_date(r.get("review_date"))))
        added += 1
    db.flush()
    return added


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", choices=["graph", "postgres"])
    a = ap.parse_args()
    if a.only in (None, "postgres"):
        load_postgres()
    if a.only in (None, "graph"):
        load_graph()
