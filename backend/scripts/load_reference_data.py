"""Load versioned reference datasets into Neo4j and PostgreSQL.

    python -m scripts.load_reference_data            # everything
    python -m scripts.load_reference_data --only graph
    python -m scripts.load_reference_data --only postgres

Neo4j   : ESCO skills, occupations, REQUIRES edges, aliases, target careers.
Postgres: tables, GeoNames LK postal codes, candidate learning resources (as *pending* CGU review),
          departments of the Faculty of Computing.
Approved prerequisite edges are not loaded from CSV: they come from CGU decisions in the app.
"""
import argparse
import sys
from datetime import date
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
    driver.close()
    print(f"Neo4j: {len(skills)} skills, {len(occs)} occupations, {len(rels)} REQUIRES, {len(aliases)} aliases")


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
        existing = set(db.execute(select(LearningResource.skill_uri, LearningResource.url)).tuples().all())
        res = 0
        for r in read_csv(s.curated_dir / "learning_resources.csv"):
            if (r["skill_uri"], r["url"]) in existing:
                continue
            price = (r.get("price") or "").strip()
            checked = (r.get("page_checked") or "").strip()
            db.add(LearningResource(title=r["title"], provider=r["provider"], url=r["url"], skill_uri=r["skill_uri"],
                                    is_local=r["location"] == "Sri Lanka",
                                    cost_lkr=float(price) if price else None,  # blank = price not checked, never "free"
                                    page_checked=date.fromisoformat(checked) if checked else None,
                                    note=r.get("availability_note") or None,
                                    review_status=ReviewStatus.pending))
            existing.add((r["skill_uri"], r["url"]))
            res += 1
        db.commit()
    print(f"PostgreSQL: {len(rows)} postal locations, {res} candidate resources (pending CGU review)")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", choices=["graph", "postgres"])
    a = ap.parse_args()
    if a.only in (None, "postgres"):
        load_postgres()
    if a.only in (None, "graph"):
        load_graph()
