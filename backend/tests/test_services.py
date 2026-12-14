from datetime import date
from types import SimpleNamespace

import pytest

from app.services.extraction.dictionary import DictionaryExtractor
from app.services.gap import skill_gap
from app.services.roadmap import PrerequisiteCycle, _closure_edges, build_roadmap, topological_layers
from app.services.salary import official_benchmark, summarise


def test_salary_summary_counts_real_and_demo_rows_separately():
    def row(is_demo: bool, day: int):
        return SimpleNamespace(occupation_uri="occupation:1", experience_level="entry", is_demo=is_demo,
                               min_lkr=1000, max_lkr=2000, source_name=f"Source {day}",
                               observation_date=date(2026, 1, day), period="month", gross_or_net="gross")

    mixed = summarise([row(True, 1), row(True, 2), row(False, 3)])[0]
    assert not mixed.sufficient and mixed.real_observations == 1 and mixed.demo_observations == 2
    assert mixed.latest_observation == date(2026, 1, 3) and mixed.includes_demo

    real = summarise([row(False, 1), row(False, 2), row(False, 3)])[0]
    assert real.sufficient and real.real_observations == 3 and not real.includes_demo

    demo = summarise([row(True, 1), row(True, 2), row(True, 3)])[0]
    assert demo.sufficient and demo.demo_observations == 3 and demo.includes_demo


def test_official_benchmark_is_labelled_context_not_job_pay():
    from app.config import get_settings

    b = official_benchmark(get_settings().reference_dir)
    assert {f.benchmark_id: f.mean_lkr for f in b.figures} == {
        "DOL2022_ICT": 156384, "DOL2022_PROF": 122409, "DOL2022_ALL": 62797}  # Tables 7.1 and 7.2
    assert (b.reference_year, b.period, b.gross_or_net) == (2022, "month", "gross")
    assert "not pay for this job title" in b.note and b.source_url.startswith("https://labourdept.gov.lk/")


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


def test_free_text_stopwords_only_apply_when_asked(graph):
    from app.services.extraction.dictionary import FREE_TEXT_STOPWORDS
    text = "It works. Access the API, built from scratch in Python."
    baseline = {c.text.lower() for c in DictionaryExtractor(graph.aliases()).extract(text)}
    app = {c.text.lower() for c in DictionaryExtractor(graph.aliases(), stopwords=FREE_TEXT_STOPWORDS).extract(text)}
    assert "python" in app and not {"it", "access", "scratch"} & app
    assert {"access", "scratch"} <= baseline          # evaluation baseline unchanged


def test_short_language_names_resolve_by_lookup(graph):
    ex = DictionaryExtractor(graph.aliases())
    assert ex.lookup("R") and ex.lookup("Swift")


def test_suggestions_are_grouped_per_skill(graph):
    from app.routers.profile import _suggest
    from app.services.extraction.sources import SourceDocument
    docs = [
        SourceDocument("github", "game-dev", "A game in Python. Python and JavaScript. python rocks", [("language", "Python")]),
        SourceDocument("github", "library-app", "Uses JavaScript. It is fast.", [("language", "JavaScript")]),
    ]
    out = _suggest(docs, graph)["suggestions"]
    by_label = {s["options"][0]["label"]: s for s in out if len(s["options"]) == 1}
    py = next(s for label, s in by_label.items() if label.startswith("Python"))
    js = by_label["JavaScript"]
    assert len([s for s in out if s is py]) == 1 and py["mentions"] == 4
    assert [e["ref"] for e in js["evidence"]] == ["game-dev", "library-app"] or len(js["evidence"]) == 2
    assert all(e["kind"] == "language" for e in py["evidence"]) and py["preferred"] == [py["options"][0]["uri"]]
    assert not any(t.lower() == "it" for s in out for t in s["texts"])


def test_github_rate_limit_reports_reset_time():
    import httpx
    import pytest
    from app.services.extraction.sources import GitHubRateLimited, github_documents

    def handler(request):
        return httpx.Response(403, headers={"x-ratelimit-remaining": "0", "x-ratelimit-reset": "1800000000"})

    client = httpx.Client(base_url="https://api.github.com", transport=httpx.MockTransport(handler))
    with pytest.raises(GitHubRateLimited) as e:
        github_documents("someone", client=client)
    assert e.value.reset_at is not None


def test_preselection_only_for_obvious_matches(graph):
    from app.routers.profile import _suggest
    from app.services.extraction.sources import SourceDocument
    out = _suggest([SourceDocument("github", "r", "I like Python. Also software design.")], graph)["suggestions"]
    by_text = {s["text"].lower(): s for s in out}
    assert by_text["python"]["preferred"]                    # Python -> Python (computer programming)
    assert not by_text["software design"]["preferred"]       # loose match: student decides


def test_ambiguous_ml_is_not_preselected(graph):
    from app.routers.profile import _suggest
    from app.services.extraction.sources import SourceDocument
    out = _suggest([SourceDocument("github", "r", "An ML model.")], graph)["suggestions"]
    ml = next(s for s in out if s["text"] == "ML")
    assert len(ml["options"]) > 1 and ml["preferred"] == []


def _linkedin_zip(files: dict[str, str]) -> bytes:
    import io
    import zipfile
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        for name, text in files.items():
            z.writestr(name, text)
    return buf.getvalue()


def test_linkedin_export_zip_reads_only_skill_and_experience_files(graph):
    from app.routers.profile import _suggest
    from app.services.extraction.sources import linkedin_documents
    data = _linkedin_zip({
        "Basic_LinkedInDataExport/Skills.csv": "Name\nPython (Programming Language)\nJavaScript\nTeamwork\n",
        "Positions.csv": 'Notes:\n"Some text, with commas, from LinkedIn"\n\nCompany Name,Title,Description,Location\n'
                         'ACME,Intern,"Built REST APIs in Java and MySQL",Colombo\n',
        "messages.csv": "FROM,TO,CONTENT\nx,y,secret Python message\n",
    })
    docs = linkedin_documents("Basic_LinkedInDataExport.zip", data)
    assert [d.ref for d in docs] == ["Skills list", "Positions"]
    assert "secret" not in " ".join(d.text for d in docs)
    assert "Java" in docs[1].text and "Colombo" not in docs[1].text
    out = _suggest(docs, graph)["suggestions"]
    py = next(s for s in out if s["options"][0]["label"].startswith("Python"))
    assert py["evidence"][0]["kind"] == "skill" and py["preferred"]       # "Python (Programming Language)" -> Python
    assert any(s["options"][0]["label"] == "MySQL" and s["evidence"][0]["ref"] == "Positions" for s in out)


def test_linkedin_rejects_other_files():
    import pytest
    from app.services.extraction.sources import linkedin_documents
    with pytest.raises(ValueError):
        linkedin_documents("photo.png", b"\x89PNG....")
    with pytest.raises(ValueError):
        linkedin_documents("other.zip", _linkedin_zip({"readme.txt": "hi"}))


def test_two_letter_aliases_are_skipped_in_free_text_except_short_skills(graph):
    ex = DictionaryExtractor(graph.aliases())
    found = {c.text for c in ex.extract("Data analysis in R, st 1. Let's go.")}
    assert "R" in found and "st" not in found
    assert ex.lookup("st")                       # still resolvable as an exact name


def test_short_skills_need_their_usual_spelling():
    ex = DictionaryExtractor([("go", "uri:go"), ("c", "uri:c"), ("ui", "uri:ui")])
    assert {c.text for c in ex.extract("Wrote it in Go and C, with a clean UI.")} == {"Go", "C", "UI"}
    assert not ex.extract("go to section c, then ui tweaks")


def test_readme_cleaning_drops_setup_code_and_badges():
    from app.services.extraction.sources import clean_readme
    readme = "\n".join([
        "# CineMate",
        "[![Build](https://img.shields.io/badge/build-passing-green)](x)",
        "A movie app built with React Native and Firebase.",
        "## Getting started",
        "Before running the project, make sure you have Android Studio.",
        "### Run on a device",
        "Use the iOS Simulator or Expo Go.",
        "```bash",
        "npm install",
        "```",
        "## Features",
        "Recommendations with Python and `pip install scikit-learn`.",
        "```",
        "docker compose up",
        "```",
    ])
    text = clean_readme(readme)
    assert "React Native" in text and "Recommendations with Python" in text
    for gone in ("shields", "Android Studio", "iOS Simulator", "npm install", "docker", "scikit"):
        assert gone not in text


def test_github_scan_skips_this_projects_own_repo():
    import httpx
    from app.services.extraction.sources import github_documents

    def handler(request):
        path = request.url.path
        if path == "/users/someone":
            return httpx.Response(200, json={"type": "User"})
        if path == "/users/someone/repos":
            return httpx.Response(200, json=[{"name": "skillpath-lk"}, {"name": "todo-app"}])
        if path.endswith("/languages"):
            return httpx.Response(200, json={"Python": 1})
        return httpx.Response(404)

    client = httpx.Client(base_url="https://api.github.com", transport=httpx.MockTransport(handler))
    assert [d.ref for d in github_documents("someone", client=client)] == ["todo-app"]
