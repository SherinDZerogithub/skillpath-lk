import pytest

from app.services.extraction.dictionary import DictionaryExtractor
from app.services.gap import skill_gap
from app.services.roadmap import PrerequisiteCycle, _closure_edges, build_roadmap, topological_layers


def test_graph_meets_objective_2_targets(graph):
    s = graph.stats()
    assert s["skills"] >= 300 and s["occupations"] >= 60 and s["target_careers"] >= 10


def test_topological_layers_orders_and_is_deterministic():
    nodes = {"a", "b", "c", "d"}
    edges = [("a", "b"), ("b", "c"), ("a", "d")]
    assert topological_layers(nodes, edges) == [["a"], ["b", "d"], ["c"]]


def test_cycle_is_rejected():
    with pytest.raises(PrerequisiteCycle):
        topological_layers({"a", "b"}, [("a", "b"), ("b", "a")])


def test_prerequisites_bridge_through_known_skills():
    # a -> k -> c, student already knows k: a must still come before c
    assert _closure_edges({"a", "c"}, [("a", "k"), ("k", "c")]) == [("a", "c")]


def test_gap_recalculates_when_profile_changes(graph):
    occ = next(o for o in graph.occupations(targets_only=True))
    before = skill_gap(graph, occ.uri, set())
    learned = set(before.missing_essential[:3])
    after = skill_gap(graph, occ.uri, learned)
    assert len(after.missing_essential) == len(before.missing_essential) - 3
    assert after.essential_coverage > before.essential_coverage


def test_roadmap_respects_approved_prerequisites(graph):
    occ = next(o for o in graph.occupations(targets_only=True))
    missing = sorted(graph.requirements(occ.uri).essential)
    a, b = missing[0], missing[1]
    graph.replace_prerequisites([(b, a, "global")])
    try:
        rm = build_roadmap(graph, occ.uri, set())
        step_of = {u: i for i, step in enumerate(rm.steps) for u in step}
        assert step_of[b] < step_of[a] and rm.ordered_by_prerequisites
    finally:
        graph.replace_prerequisites([])


def test_dictionary_extractor_finds_and_normalises(graph):
    ex = DictionaryExtractor(graph.aliases())
    found = ex.extract("Built a REST API in Python and JavaScript, deployed with Docker.")
    labels = {graph.skill(u).label for c in found for u in c.skill_uris}
    assert "Python (computer programming)" in labels and "JavaScript" in labels
