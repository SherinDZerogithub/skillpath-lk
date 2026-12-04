"""Knowledge-graph access layer.

`GraphStore` is the interface the services use. `Neo4jGraphStore` (neo4j_store.py) is the production
implementation; `MemoryGraphStore` loads the same versioned CSVs into Python and is used by the tests
and for offline demos. Both must return identical results for the same data.
"""
from __future__ import annotations

import csv
from collections import defaultdict
from dataclasses import dataclass, field
from pathlib import Path
from typing import Protocol


@dataclass(frozen=True)
class Skill:
    uri: str
    label: str
    skill_type: str = ""
    description: str = ""


@dataclass(frozen=True)
class Occupation:
    uri: str
    label: str
    isco_group: str = ""
    is_target: bool = False          # one of the >=10 Sri Lankan IT target careers
    display_name: str = ""


@dataclass
class Requirements:
    essential: set[str] = field(default_factory=set)
    optional: set[str] = field(default_factory=set)


class GraphStore(Protocol):
    def stats(self) -> dict[str, int]: ...
    def occupations(self, targets_only: bool = False) -> list[Occupation]: ...
    def occupation(self, uri: str) -> Occupation | None: ...
    def skill(self, uri: str) -> Skill | None: ...
    def skills(self, uris: set[str]) -> dict[str, Skill]: ...
    def search_skills(self, query: str, limit: int = 20) -> list[Skill]: ...
    def requirements(self, occupation_uri: str) -> Requirements: ...
    def prerequisite_edges(self, occupation_uri: str | None) -> list[tuple[str, str]]: ...
    def aliases(self) -> list[tuple[str, str]]: ...  # (alias_normalized, skill_uri)
    def replace_prerequisites(self, edges: list[tuple[str, str, str]]) -> None: ...  # (pre, dep, scope)


def read_csv(path: Path) -> list[dict[str, str]]:
    with path.open(encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


class MemoryGraphStore:
    def __init__(self, reference_dir: Path, curated_dir: Path):
        esco = reference_dir / "esco"
        targets = {r["esco_occupation_uri"]: r["display_name"] for r in read_csv(curated_dir / "target_careers.csv")}
        self._skills = {
            r["conceptUri"]: Skill(r["conceptUri"], r["preferredLabel"].strip(), r["skillType"], r.get("description", ""))
            for r in read_csv(esco / "skills.csv")
        }
        self._occupations = {
            r["conceptUri"]: Occupation(
                r["conceptUri"], r["preferredLabel"].strip(), r["iscoGroup"], r["conceptUri"] in targets,
                targets.get(r["conceptUri"], r["preferredLabel"].strip()),
            )
            for r in read_csv(esco / "occupations.csv")
        }
        self._req: dict[str, Requirements] = defaultdict(Requirements)
        for r in read_csv(esco / "occupation_skill_relations.csv"):
            if r["skillUri"] in self._skills and r["occupationUri"] in self._occupations:
                bucket = self._req[r["occupationUri"]]
                (bucket.essential if r["relationType"] == "essential" else bucket.optional).add(r["skillUri"])
        for req in self._req.values():
            req.optional -= req.essential
        self._aliases = [(r["alias_normalized"], r["skill_uri"]) for r in read_csv(esco / "skill_aliases.csv")]
        self._prereq: list[tuple[str, str, str]] = []

    def stats(self) -> dict[str, int]:
        return {
            "skills": len(self._skills),
            "occupations": len(self._occupations),
            "target_careers": sum(o.is_target for o in self._occupations.values()),
            "occupation_skill_edges": sum(len(r.essential) + len(r.optional) for r in self._req.values()),
            "approved_prerequisite_edges": len(self._prereq),
        }

    def occupations(self, targets_only: bool = False) -> list[Occupation]:
        occ = [o for o in self._occupations.values() if o.is_target or not targets_only]
        return sorted(occ, key=lambda o: (not o.is_target, o.display_name.lower()))

    def occupation(self, uri: str) -> Occupation | None:
        return self._occupations.get(uri)

    def skill(self, uri: str) -> Skill | None:
        return self._skills.get(uri)

    def skills(self, uris: set[str]) -> dict[str, Skill]:
        return {u: self._skills[u] for u in uris if u in self._skills}

    def search_skills(self, query: str, limit: int = 20) -> list[Skill]:
        q = query.strip().lower()
        if not q:
            return []
        hits = [s for s in self._skills.values() if q in s.label.lower()]
        return sorted(hits, key=lambda s: (not s.label.lower().startswith(q), len(s.label)))[:limit]

    def requirements(self, occupation_uri: str) -> Requirements:
        r = self._req.get(occupation_uri, Requirements())
        return Requirements(set(r.essential), set(r.optional))

    def prerequisite_edges(self, occupation_uri: str | None) -> list[tuple[str, str]]:
        scopes = {"global"} | ({occupation_uri} if occupation_uri else set())
        return sorted({(a, b) for a, b, s in self._prereq if s in scopes})

    def aliases(self) -> list[tuple[str, str]]:
        return list(self._aliases)

    def replace_prerequisites(self, edges: list[tuple[str, str, str]]) -> None:
        self._prereq = list(edges)
