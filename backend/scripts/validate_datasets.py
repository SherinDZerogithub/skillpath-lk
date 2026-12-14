"""Validate the versioned datasets before loading them, and print a report for the thesis appendix.

    python -m scripts.validate_datasets

Checks: required columns, identifier format, referential integrity (every relation points to an
existing skill/occupation), duplicates, Objective 2 size targets, curated evidence completeness.
Exit code 1 if any ERROR is found.
"""
import re
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.config import get_settings  # noqa: E402
from app.graph.store import read_csv  # noqa: E402

ESCO_SKILL = re.compile(r"^http://data\.europa\.eu/esco/skill/[0-9a-f-]{36}$")
ESCO_OCC = re.compile(r"^http://data\.europa\.eu/esco/occupation/[0-9a-f-]{36}$")
DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


class Report:
    def __init__(self):
        self.errors, self.warnings, self.info = [], [], []

    def check(self, ok, msg, level="error"):
        if not ok:
            {"error": self.errors, "warning": self.warnings}[level].append(msg)
        return ok


def validate(reference: Path, curated: Path) -> Report:
    r = Report()
    esco = reference / "esco"
    skills = read_csv(esco / "skills.csv")
    occs = read_csv(esco / "occupations.csv")
    rels = read_csv(esco / "occupation_skill_relations.csv")
    skill_ids = {s["conceptUri"] for s in skills}
    occ_ids = {o["conceptUri"] for o in occs}

    r.check(all(ESCO_SKILL.match(u) for u in skill_ids), "ESCO skills: malformed skill URI")
    r.check(all(ESCO_OCC.match(u) for u in occ_ids), "ESCO occupations: malformed occupation URI")
    dup = [k for k, v in Counter(s["conceptUri"] for s in skills).items() if v > 1]
    r.check(not dup, f"ESCO skills: {len(dup)} duplicate URIs")
    bad = [x for x in rels if x["skillUri"] not in skill_ids or x["occupationUri"] not in occ_ids]
    r.check(not bad, f"occupation_skill_relations: {len(bad)} rows point to missing skills/occupations")
    r.check({x["relationType"] for x in rels} <= {"essential", "optional"}, "Unexpected relationType values")
    aliases = read_csv(esco / "skill_aliases.csv")
    r.check(all(a["skill_uri"] in skill_ids for a in aliases), "skill_aliases: alias points to missing skill")

    linked_skills = {x["skillUri"] for x in rels}
    r.info.append(f"Graph size: {len(skill_ids)} skills ({len(linked_skills)} linked to a role), "
                  f"{len(occ_ids)} occupations, {len(rels)} occupation-skill edges")
    r.check(len(linked_skills) >= 300, "Objective 2: fewer than 300 linked skill nodes")
    r.check(len(occ_ids) >= 60, "Objective 2: fewer than 60 career-role nodes")

    targets = read_csv(curated / "target_careers.csv")
    r.check(len(targets) >= 10, "Objective 2: fewer than 10 target Sri Lankan IT careers")
    for t in targets:
        r.check(t["esco_occupation_uri"] in occ_ids, f"Target career {t['display_name']}: ESCO occupation not in dataset")
    unconfirmed = [t["display_name"] for t in targets if not t["sri_lanka_relevance_status"].startswith("approved")]
    r.check(not unconfirmed, f"{len(unconfirmed)} target careers not approved by the CGU", "warning")

    mapping = read_csv(curated / "esco_onet_mapping.csv")
    onet_codes = {o["O*NET-SOC Code"] for o in read_csv(reference / "onet" / "occupations.csv")}
    target_uris = {t["esco_occupation_uri"] for t in targets}
    for m in mapping:
        r.check(m["esco_occupation_uri"] in occ_ids,
                f"ESCO-O*NET mapping {m['target_id']}: ESCO occupation not in dataset")
        r.check(m["onet_soc_code"] in onet_codes,
                f"ESCO-O*NET mapping {m['target_id']}: O*NET code {m['onet_soc_code']} not in dataset")
    dup = [uri for uri, n in Counter(m["esco_occupation_uri"] for m in mapping).items() if n > 1]
    r.check(not dup, f"ESCO-O*NET mapping: {len(dup)} duplicate ESCO occupation links")
    approved_map = [m for m in mapping if m["review_status"] == "approved"]
    unmapped = target_uris - {m["esco_occupation_uri"] for m in approved_map}
    r.check(not unmapped, f"{len(unmapped)} target careers have no approved O*NET mapping", "warning")
    r.info.append(f"O*NET 30.3: {len(onet_codes)} occupations; {len(approved_map)} approved ESCO-O*NET links "
                  f"for {len(target_uris) - len(unmapped)} of {len(target_uris)} target careers")

    prereq = read_csv(curated / "prerequisites.csv")
    approved = [p for p in prereq if p["review_status"] == "approved"]
    for p in approved:
        r.check(p["prerequisite_skill_uri"] in skill_ids and p["dependent_skill_uri"] in skill_ids,
                f"Approved prerequisite with unknown skill: {p}")
        r.check(bool(p["evidence_url"]) and bool(p["reviewer"]) and bool(DATE.match(p["review_date"] or "")),
                f"Approved prerequisite missing evidence/reviewer/date: {p['prerequisite_skill_uri']}")
    dup = [k for k, v in Counter((p["prerequisite_skill_uri"], p["dependent_skill_uri"], p["scope"]) for p in approved).items() if v > 1]
    r.check(not dup, f"prerequisites: {len(dup)} duplicate edges")
    r.check(len(approved) > 0, "No approved prerequisite edges yet: roadmaps will be unordered", "warning")
    if approved:
        from app.services.roadmap import PrerequisiteCycle, topological_layers
        edges = [(p["prerequisite_skill_uri"], p["dependent_skill_uri"]) for p in approved]
        try:
            topological_layers({n for e in edges for n in e}, edges)
        except PrerequisiteCycle:
            r.check(False, "prerequisites: the approved edges contain a cycle")
        r.info.append(f"Prerequisites: {len(approved)} CGU-approved learn-before edges")

    benchmark = read_csv(reference / "labour" / "lk_earnings_benchmark_2022.csv")
    source_ids = {x["source_id"] for x in read_csv(reference / "external_sources.csv")}
    for b in benchmark:
        r.check(b["source_id"] in source_ids, f"Earnings benchmark {b['benchmark_id']}: source not in external_sources.csv")
        low, high = sorted((int(b["male_mean_lkr"]), int(b["female_mean_lkr"])))
        r.check(low <= int(b["mean_lkr"]) <= high,
                f"Earnings benchmark {b['benchmark_id']}: average is outside the male/female averages")
    isco = {o["conceptUri"]: o["iscoGroup"] for o in occs}
    group = next((b["isco_major_group"] for b in benchmark if b["kind"] == "occupation_group"), "")
    other = [t["display_name"] for t in targets if isco.get(t["esco_occupation_uri"], "")[:1] != group]
    r.check(not other, f"Earnings benchmark: ISCO major group {group} does not cover {', '.join(other)}")
    r.info.append(f"Official earnings benchmark: {len(benchmark)} averages (Department of Labour, 2022)")

    salaries = read_csv(curated / "salary_evidence_to_collect.csv")
    r.check(len(salaries) > 0, "No salary observations yet (Objective 3)", "warning")
    for s in salaries:
        r.check(bool(s["source_url"]) and bool(DATE.match(s["observation_date"] or "")),
                f"Salary record {s['record_id']}: missing source URL or date")

    ann_path = curated / "student_annotations_to_collect.csv"  # git-ignored: personal data, university storage only
    ann = read_csv(ann_path) if ann_path.exists() else []
    r.check(len(ann) > 0, "No consented student annotations yet (Objective 1 cannot be evaluated)", "warning")
    for a in ann:
        r.check(bool(a["consent_reference"]), f"Annotation {a['record_id']}: no consent reference")
        r.check(a["split"] in ("train", "dev", "test"), f"Annotation {a['record_id']}: split must be train/dev/test")

    validate_resources(r, curated, skill_ids, targets, rels)

    nlp = reference / "nlp"
    for split in ("train", "dev", "test"):
        r.check((nlp / f"skillspan_tech_{split}.jsonl").exists(), f"SkillSpan {split} split missing")
    return r


def validate_resources(r: Report, curated: Path, skill_ids: set[str], targets: list[dict], rels: list[dict]) -> None:
    """Learning resources (Objective 3): ~3 per key skill, every target career covered, links checked."""
    path = curated / "learning_resources.csv"
    if not r.check(path.exists(), "learning_resources.csv missing", "warning"):
        return
    res = read_csv(path)
    for x in res:
        rid = x.get("resource_id") or x["url"]
        r.check(x["skill_uri"] in skill_ids, f"Resource {rid}: skill URI not in ESCO dataset")
        r.check(x["url"].startswith(("https://", "http://")), f"Resource {rid}: URL must start with http(s)://")
        r.check(not x.get("page_checked") or bool(DATE.match(x["page_checked"])), f"Resource {rid}: page_checked must be YYYY-MM-DD")
        price = (x.get("price") or "").strip()
        r.check(not price or price.replace(".", "", 1).isdigit(), f"Resource {rid}: price must be blank (not checked) or LKR")
    dup = [k for k, v in Counter((x["skill_uri"], x["url"]) for x in res).items() if v > 1]
    r.check(not dup, f"learning_resources: {len(dup)} duplicate (skill, URL) rows")
    waiting = sum(1 for x in res if not x["mapping_status"].startswith("approved"))
    r.check(not waiting, f"{waiting} learning resources are waiting for CGU review (hidden from students)", "warning")
    unchecked = sum(1 for x in res if not x.get("page_checked"))
    r.check(not unchecked, f"{unchecked} learning resources have no page_checked date: run scripts.check_resource_links",
            "warning")
    target_uris = {t["esco_occupation_uri"]: t["display_name"] for t in targets}
    covered = {x["skill_uri"] for x in res}
    per_role = {name: 0 for name in target_uris.values()}
    for rel in rels:
        if rel["occupationUri"] in target_uris and rel["skillUri"] in covered:
            per_role[target_uris[rel["occupationUri"]]] += 1
    r.info.append(f"Learning resources: {len(res)} rows for {len(covered)} skills "
                  f"({len(res) / max(len(covered), 1):.1f} per skill); "
                  + ", ".join(f"{k} {v}" for k, v in sorted(per_role.items())) + " role skills covered")
    empty = [k for k, v in per_role.items() if v == 0]
    r.check(not empty, f"Target careers with no learning resources: {', '.join(empty)}", "warning")


if __name__ == "__main__":
    s = get_settings()
    rep = validate(s.reference_dir, s.curated_dir)
    for line in rep.info:
        print("INFO   ", line)
    for line in rep.warnings:
        print("WARNING", line)
    for line in rep.errors:
        print("ERROR  ", line)
    print(f"\n{len(rep.errors)} errors, {len(rep.warnings)} warnings")
    sys.exit(1 if rep.errors else 0)
