"""Regenerate the synthetic demo assets in data/demo/ from personas.json.

    pip install reportlab            # only needed for the sample certificate PDFs
    python -m scripts.make_demo_assets

Writes:
  data/demo/github/demo-<key>.json        offline GitHub profiles
  data/demo/certificates/<key>-*.pdf      SAMPLE certificates from a fictional provider
  data/demo/student_annotations_demo.csv  auto-labelled spans (same columns as the real annotation sheet)
"""
import csv
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.config import get_settings  # noqa: E402
from app.graph.store import MemoryGraphStore  # noqa: E402
from app.services.extraction.dictionary import DictionaryExtractor  # noqa: E402

DEMO = get_settings().reference_dir.parent / "demo"

REPOS = {
    "nimal": [
        ("library-api", "REST API for a library system built with Spring Boot", ["java", "spring-boot", "rest-api"], ["Java"],
         "# Library API\nA REST API in Java with Spring Boot. Uses software design patterns (repository, factory). Unit tests with JUnit; debugged in IntelliJ IDEA."),
        ("react-dashboard", "Admin dashboard for the library API", ["react", "javascript"], ["JavaScript", "CSS"],
         "# Dashboard\nReact and JavaScript front end. Uses software libraries such as axios and chart.js."),
    ],
    "tharushi": [
        ("survey-analysis", "Analysis of a student wellbeing survey", ["python", "pandas", "data-analysis"], ["Python", "Jupyter Notebook"],
         "# Survey analysis\nData cleansing with pandas, statistics with scipy, data mining with scikit-learn. Visualised in Power BI."),
        ("sql-practice", "SQL exercises", ["sql", "postgresql"], ["PLpgSQL"],
         "# SQL practice\nQueries against a PostgreSQL database: joins, window functions, normalise data to 3NF."),
    ],
    "kasun": [
        ("ci-pipeline-demo", "Jenkins pipeline for a Node.js app", ["jenkins", "docker", "devops"], ["JavaScript", "Dockerfile", "Groovy"],
         "# CI pipeline\nJenkins builds a Docker image and deploys it to a cloud VM. Shell scripts automate cloud tasks."),
        ("linux-notes", "Notes on Linux administration", ["linux"], ["Shell"],
         "# Linux notes\nOperating systems concepts, process management, cron jobs, backups."),
    ],
    "ishara": [
        ("galle-cafe-site", "Responsive website for a cafe", ["html", "css", "responsive"], ["HTML", "CSS", "JavaScript"],
         "# Cafe website\nHTML and CSS with a responsive layout following W3C standards. Contact form in PHP."),
        ("ts-todo", "To-do app in TypeScript", ["typescript"], ["TypeScript"],
         "# To-do\nTypeScript web programming exercise with local storage."),
    ],
    "sanduni": [
        ("selenium-tests", "Automated UI tests for a demo shop", ["selenium", "testing", "python"], ["Python"],
         "# UI tests\nSelenium tests in Python. Execute software tests nightly and report test findings as HTML."),
    ],
    "dilan": [
        ("sinhala-text-classifier", "Sinhala news classification", ["machine-learning", "nlp", "python"], ["Python", "Jupyter Notebook"],
         "# Sinhala text classifier\nArtificial neural networks (LSTM) in Python with TensorFlow. Data mining of news articles; statistics for evaluation."),
        ("algorithms-practice", "Competitive programming solutions", ["algorithms"], ["C++", "Python"],
         "# Algorithms\nGraph algorithms, dynamic programming and greedy algorithms in C++."),
    ],
}


def write_github(personas):
    out = DEMO / "github"
    out.mkdir(parents=True, exist_ok=True)
    for p in personas:
        repos = [{"name": n, "description": d, "topics": t, "languages": l, "readme": r} for n, d, t, l, r in REPOS[p["key"]]]
        (out / f"{p['github']}.json").write_text(json.dumps({"login": p["github"], "synthetic": True, "repos": repos}, indent=2))


def write_certificates(personas):
    try:
        from reportlab.lib.colors import Color
        from reportlab.lib.pagesizes import A4, landscape
        from reportlab.pdfgen import canvas
    except ImportError:
        print("reportlab not installed: skipping certificate PDFs")
        return
    out = DEMO / "certificates"
    out.mkdir(parents=True, exist_ok=True)
    w, h = landscape(A4)
    for p in personas:
        for i, cert in enumerate(p["certificates"], 1):
            c = canvas.Canvas(str(out / f"{p['key']}-{i}.pdf"), pagesize=(w, h))
            c.setTitle(f"SAMPLE certificate - {cert['title']}")
            c.saveState()
            c.setFillColor(Color(0.85, 0.85, 0.85))
            c.setFont("Helvetica-Bold", 70)
            c.translate(w / 2, h / 2)
            c.rotate(25)
            c.drawCentredString(0, 0, "SAMPLE - NOT REAL")
            c.restoreState()
            c.setFont("Helvetica-Bold", 28)
            c.drawCentredString(w / 2, h - 120, "Certificate of Completion")
            c.setFont("Helvetica", 16)
            c.drawCentredString(w / 2, h - 170, "This demo certificate is issued to")
            c.setFont("Helvetica-Bold", 22)
            c.drawCentredString(w / 2, h - 210, p["full_name"])
            c.setFont("Helvetica", 16)
            c.drawCentredString(w / 2, h - 255, f"for completing the course: {cert['title']}")
            c.drawCentredString(w / 2, h - 285, f"Skills covered: {cert['skills']}")
            c.setFont("Helvetica-Oblique", 11)
            c.drawCentredString(w / 2, 60, "Issued by SkillPath Demo Academy (fictional) - synthetic test document, not a credential")
            c.showPage()
            c.save()


def write_annotations(personas):
    s = get_settings()
    graph = MemoryGraphStore(s.reference_dir, s.curated_dir)
    ex = DictionaryExtractor(graph.aliases())
    cols = ["record_id", "participant_pseudonym", "source_type", "consent_reference", "document_id", "text",
            "span_start_inclusive", "span_end_exclusive", "skill_text", "esco_skill_uri_or_unmapped", "annotator",
            "reviewer", "split", "annotation_status"]
    splits = ["train", "train", "train", "train", "dev", "test"]  # by persona, never by sentence
    rows, n = [], 0
    for idx, p in enumerate(personas):
        docs = [("linkedin", f"{p['key']}-li", p["linkedin"])]
        docs += [("github", f"{p['key']}-gh-{r[0]}", "\n".join([r[1], *r[2], *r[3], r[4]])) for r in REPOS[p["key"]]]
        for source, doc_id, text in docs:
            cands = [c for c in ex.extract(text) if c.skill_uris]
            if not cands:
                cands = [None]
            for c in cands:
                n += 1
                rows.append([f"DEMO{n:04d}", f"DEMO-{p['key'].upper()}", source, "SYNTHETIC-NO-CONSENT-NEEDED", doc_id, text,
                             c.start if c else "", c.end if c else "", c.text if c else "",
                             c.skill_uris[0] if c else "", "auto-dictionary", "none", splits[idx], "reviewed"])
    with (DEMO / "student_annotations_demo.csv").open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(cols)
        w.writerows(rows)
    print(f"{n} demo annotation rows")


if __name__ == "__main__":
    personas = json.loads((DEMO / "personas.json").read_text(encoding="utf-8"))
    write_github(personas)
    write_certificates(personas)
    write_annotations(personas)
    print("Demo assets written to", DEMO)
