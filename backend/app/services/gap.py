"""Objective 2: skill-gap analysis by ESCO identifier (set membership, deterministic)."""
from dataclasses import dataclass

from ..graph.store import GraphStore


@dataclass
class GapResult:
    occupation_uri: str
    have_essential: list[str]
    missing_essential: list[str]
    have_optional: list[str]
    missing_optional: list[str]

    @property
    def essential_coverage(self) -> float:
        total = len(self.have_essential) + len(self.missing_essential)
        return round(len(self.have_essential) / total, 4) if total else 0.0


def skill_gap(graph: GraphStore, occupation_uri: str, known_skills: set[str]) -> GapResult:
    req = graph.requirements(occupation_uri)
    return GapResult(
        occupation_uri,
        sorted(req.essential & known_skills),
        sorted(req.essential - known_skills),
        sorted(req.optional & known_skills),
        sorted(req.optional - known_skills),
    )


def compare_careers(graph: GraphStore, known_skills: set[str], occupation_uris: list[str]) -> list[GapResult]:
    results = [skill_gap(graph, uri, known_skills) for uri in occupation_uris]
    return sorted(results, key=lambda r: (-r.essential_coverage, r.occupation_uri))
