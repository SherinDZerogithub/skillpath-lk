"""O*NET 30.3 evidence for the target careers (USDOL/ETA, CC BY 4.0).

Each target career is linked to one related O*NET-SOC occupation by the CGU-approved mapping in
data/curated/esco_onet_mapping.csv. The link is "related occupational evidence", not an exact
equivalent: the UI says so and credits O*NET. ESCO stays the source of the skill requirements that drive
gap analysis and roadmaps; O*NET adds what the job involves day to day, the technologies employers ask
for, common job titles, the preparation level and the most important skills and knowledge.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

from ..graph.store import read_csv

ATTRIBUTION = ("Includes information from the O*NET 30.3 Database by the U.S. Department of Labor, "
               "Employment and Training Administration (USDOL/ETA), used under CC BY 4.0. "
               "USDOL/ETA has not approved, endorsed or tested these modifications.")
MAPPING_NOTE = "Related O*NET occupation (US data), approved by the Career Guidance Unit; not an exact equivalent."

MAX_TASKS = 8
MAX_TECH = 24
MAX_TITLES = 10
MAX_RATED = 6


@dataclass
class Rated:
    name: str
    importance: float  # O*NET importance scale (IM), 1-5


@dataclass
class OnetProfile:
    soc_code: str
    title: str
    description: str
    job_zone: int | None
    job_zone_name: str | None
    job_zone_education: str | None
    job_zone_experience: str | None
    tasks: list[str] = field(default_factory=list)
    in_demand_technologies: list[str] = field(default_factory=list)
    hot_technologies: int = 0
    sample_titles: list[str] = field(default_factory=list)
    top_skills: list[Rated] = field(default_factory=list)
    top_knowledge: list[Rated] = field(default_factory=list)
    top_abilities: list[Rated] = field(default_factory=list)
    related_titles: list[str] = field(default_factory=list)
    mapping_note: str = MAPPING_NOTE
    attribution: str = ATTRIBUTION


def _number(value: str | None) -> float:
    try:
        return float(value or 0)
    except ValueError:  # O*NET writes "n/a" for unrated values
        return 0.0


def _top_importance(rows: list[dict], code: str) -> list[Rated]:
    hits = [r for r in rows if r["O*NET-SOC Code"] == code and r["Scale ID"] == "IM"
            and r.get("Recommend Suppress", "N") != "Y"]
    hits.sort(key=lambda r: (-_number(r["Data Value"]), r["Element Name"]))
    return [Rated(r["Element Name"], round(_number(r["Data Value"]), 2)) for r in hits[:MAX_RATED]]


class OnetData:
    def __init__(self, reference_dir: Path, curated_dir: Path):
        onet = reference_dir / "onet"
        self.mapping = {r["esco_occupation_uri"]: r["onet_soc_code"]
                        for r in read_csv(curated_dir / "esco_onet_mapping.csv") if r["review_status"] == "approved"}
        self.occupations = {r["O*NET-SOC Code"]: r for r in read_csv(onet / "occupations.csv")}
        self.zones = {r["O*NET-SOC Code"]: int(r["Job Zone"]) for r in read_csv(onet / "job_zones.csv")}
        # job_zone_reference lists zones 1 and 2 together under "2"
        self.zone_ref = {int(r["Job Zone"]): r for r in read_csv(onet / "job_zone_reference.csv")}
        self.tasks = read_csv(onet / "task_statements.csv")
        self.software = read_csv(onet / "software_skills.csv")
        self.titles = read_csv(onet / "sample_of_reported_titles.csv")
        self.skills = read_csv(onet / "essential_skills.csv")
        self.knowledge = read_csv(onet / "knowledge.csv")
        self.abilities = read_csv(onet / "abilities.csv")
        self.related = read_csv(onet / "related_occupations.csv")

    def profile(self, occupation_uri: str) -> OnetProfile | None:
        code = self.mapping.get(occupation_uri)
        occ = self.occupations.get(code or "")
        if occ is None:
            return None
        zone = self.zones.get(code)
        ref = self.zone_ref.get(max(zone, 2)) if zone else None
        own = [r for r in self.tasks if r["O*NET-SOC Code"] == code]
        # Newer occupations (e.g. Data Scientists) have unrated tasks ("n/a") instead of Core/Supplemental.
        tasks = [r for r in own if r["Task Type"] == "Core"] or [r for r in own if r["Task Type"] != "Supplemental"]
        tasks.sort(key=lambda r: -_number(r.get("Incumbents Responding")))
        sw = [r for r in self.software if r["O*NET-SOC Code"] == code]
        in_demand = sorted({r["Workplace Example"] for r in sw if r["In Demand"] == "Y"}, key=str.lower)
        titles = [r["Reported Job Title"] for r in self.titles if r["O*NET-SOC Code"] == code]
        titles.sort(key=lambda t: t not in {r["Reported Job Title"] for r in self.titles
                                             if r["O*NET-SOC Code"] == code and r["Shown in My Next Move"] == "Y"})
        related = [r for r in self.related if r["O*NET-SOC Code"] == code and r["Relatedness Tier"].startswith("Primary")]
        related.sort(key=lambda r: int(r["Index"]))
        related_titles = [self.occupations[r["Related O*NET-SOC Code"]]["Title"] for r in related
                          if r["Related O*NET-SOC Code"] in self.occupations]
        return OnetProfile(
            soc_code=code, title=occ["Title"], description=occ["Description"], job_zone=zone,
            job_zone_name=ref["Name"] if ref else None, job_zone_education=ref["Education"] if ref else None,
            job_zone_experience=ref["Experience"] if ref else None,
            tasks=[r["Task"] for r in tasks[:MAX_TASKS]],
            in_demand_technologies=in_demand[:MAX_TECH],
            hot_technologies=len({r["Workplace Example"] for r in sw if r["Hot Technology"] == "Y"}),
            sample_titles=titles[:MAX_TITLES],
            top_skills=_top_importance(self.skills, code),
            top_knowledge=_top_importance(self.knowledge, code),
            top_abilities=_top_importance(self.abilities, code),
            related_titles=related_titles[:5],
        )


@lru_cache
def get_onet() -> OnetData:
    from ..config import get_settings

    s = get_settings()
    return OnetData(s.reference_dir, s.curated_dir)
