"""Objective 2: prerequisite-ordered personalised roadmap.

Only CGU-approved prerequisite edges (scope 'global' or the chosen occupation) affect ordering.
Edges are honoured transitively through skills the student already has, so a missing skill is never
placed before a missing skill it (indirectly) depends on.
"""
from collections import defaultdict
from dataclasses import dataclass

from ..graph.store import GraphStore
from .gap import skill_gap


class PrerequisiteCycle(ValueError):
    pass


def topological_layers(nodes: set[str], edges: list[tuple[str, str]]) -> list[list[str]]:
    """Kahn's algorithm, O(V+E). Edge (a, b) = a must be learned before b. Layers are sorted for determinism."""
    indegree = {n: 0 for n in nodes}
    succ: dict[str, list[str]] = defaultdict(list)
    for a, b in set(edges):
        if a in nodes and b in nodes and a != b:
            indegree[b] += 1
            succ[a].append(b)
    ready = sorted(n for n, d in indegree.items() if d == 0)
    layers, placed = [], 0
    while ready:
        layers.append(ready)
        placed += len(ready)
        nxt = []
        for n in ready:
            for m in succ[n]:
                indegree[m] -= 1
                if indegree[m] == 0:
                    nxt.append(m)
        ready = sorted(nxt)
    if placed != len(nodes):
        raise PrerequisiteCycle("Approved prerequisites contain a cycle; correct the review records.")
    return layers


def _closure_edges(targets: set[str], edges: list[tuple[str, str]]) -> list[tuple[str, str]]:
    """Project edges onto `targets`, bridging through intermediate (already-known or out-of-role) skills."""
    succ: dict[str, set[str]] = defaultdict(set)
    for a, b in edges:
        succ[a].add(b)
    projected = set()
    for start in targets:
        stack, seen = list(succ[start]), set()
        while stack:
            n = stack.pop()
            if n in seen:
                continue
            seen.add(n)
            if n in targets and n != start:
                projected.add((start, n))
            stack.extend(succ[n])
    return sorted(projected)


@dataclass
class Roadmap:
    occupation_uri: str
    steps: list[list[str]]          # step 1 = learn first; each step may hold several parallel skills
    ordered_by_prerequisites: bool  # False when no approved edges touch the missing skills
    essential_coverage: float


def build_roadmap(graph: GraphStore, occupation_uri: str, known_skills: set[str], include_optional: bool = False) -> Roadmap:
    gap = skill_gap(graph, occupation_uri, known_skills)
    missing = set(gap.missing_essential) | (set(gap.missing_optional) if include_optional else set())
    edges = _closure_edges(missing, graph.prerequisite_edges(occupation_uri))
    steps = topological_layers(missing, edges) if missing else []
    return Roadmap(occupation_uri, steps, bool(edges), gap.essential_coverage)
