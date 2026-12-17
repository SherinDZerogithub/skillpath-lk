"""Research data (Objective 1): consented capture, pseudonymous researcher panel, export and erasure.
Also the CGU Students tab (read-only career progress)."""
import csv
import io

import pytest

from tests.test_api import confirm_skill, login, set_role

TEXT = ("Built a REST API in Python with PostgreSQL and wrote unit tests. "
        "Contact Nimali Perera at nimali.perera@example.com or github.com/nimalip for the JavaScript frontend.")


def staff(client, caplog, email, role):
    login(client, caplog, email)
    set_role(email, role)
    return login(client, caplog, email)


@pytest.fixture
def collecting():
    from app.config import get_settings
    s = get_settings()
    old = (s.research_collection, s.research_info_url)
    s.research_collection, s.research_info_url = True, "https://example.org/info-sheet.pdf"
    yield s
    s.research_collection, s.research_info_url = old


def consenting_student(client, caplog, email):
    h = login(client, caplog, email)
    r = client.patch("/api/profile", json={"full_name": "Nimali Perera", "github_username": "nimalip",
                                           "research_consent": True}, headers=h)
    assert r.status_code == 200, r.text
    return h


def test_research_panel_is_researcher_only(client, caplog):
    student = login(client, caplog, "res-only-student@sjp.ac.lk")
    cgu = staff(client, caplog, "res-only-cgu@sjp.ac.lk", "cgu")
    for h in (student, cgu):
        assert client.get("/api/research/overview", headers=h).status_code == 403
        assert client.get("/api/research/export.csv", headers=h).status_code == 403
    researcher = staff(client, caplog, "res-only-researcher@sjp.ac.lk", "researcher")
    assert client.get("/api/research/overview", headers=researcher).status_code == 200


def test_nothing_is_collected_while_switched_off_or_without_consent(client, caplog, collecting):
    researcher = staff(client, caplog, "res-off-researcher@sjp.ac.lk", "researcher")
    before = client.get("/api/research/overview", headers=researcher).json()["samples"]

    no_consent = login(client, caplog, "res-off-noconsent@sjp.ac.lk")
    assert client.post("/api/profile/extract/linkedin", json={"text": TEXT}, headers=no_consent).status_code == 200

    collecting.research_collection = False
    consented = consenting_student(client, caplog, "res-off-consent@sjp.ac.lk")
    assert client.post("/api/profile/extract/linkedin", json={"text": TEXT}, headers=consented).status_code == 200
    assert client.get("/api/research/overview", headers=researcher).json()["samples"] == before


def test_capture_annotate_review_evaluate_export_and_erase(client, caplog, collecting, graph):
    researcher = staff(client, caplog, "res-flow-a@sjp.ac.lk", "researcher")
    reviewer = staff(client, caplog, "res-flow-b@sjp.ac.lk", "researcher")
    student = consenting_student(client, caplog, "res-flow-student@sjp.ac.lk")

    assert client.post("/api/profile/extract/linkedin", json={"text": TEXT}, headers=student).status_code == 200
    # The same text again is not stored twice.
    assert client.post("/api/profile/extract/linkedin", json={"text": TEXT}, headers=student).status_code == 200
    assert client.get("/api/profile", headers=student).json()["research_samples"] == 1

    overview = client.get("/api/research/overview", headers=researcher).json()
    assert overview["collection_enabled"] and overview["consenting_students"] >= 1
    assert overview["by_source"]["linkedin"]["new"] >= 1

    rows = client.get("/api/research/samples", params={"source": "linkedin", "status": "new"}, headers=researcher).json()
    sample_id = rows[0]["id"]
    assert rows[0]["participant"].startswith("P") and rows[0]["split"] in ("train", "validation", "test")
    s = client.get(f"/api/research/samples/{sample_id}", headers=researcher).json()
    # The student's identity never reaches the researcher.
    for secret in ("Nimali", "Perera", "nimali.perera@example.com", "nimalip", "res-flow-student"):
        assert secret.lower() not in s["text"].lower()
    assert "[NAME]" in s["text"] and "[EMAIL]" in s["text"] and "[GITHUB]" in s["text"]
    assert s["consent_reference"].startswith("v1@")
    assert s["predictions"], "the model's predictions are stored with the sample"

    text = s["text"]
    py = graph.search_skills("Python")[0].uri
    start = text.index("Python")
    spans = [{"start": start, "end": start + 6, "uri": py},
             {"start": text.index("unit tests"), "end": text.index("unit tests") + 10, "uri": None}]

    # Validation: outside the text, unknown concept, review before annotation.
    bad = [{"start": 0, "end": len(text) + 5, "uri": None}]
    assert client.put(f"/api/research/samples/{sample_id}/annotation", json={"spans": bad}, headers=researcher).status_code == 422
    unknown = [{"start": start, "end": start + 6, "uri": "http://example.org/not-esco"}]
    assert client.put(f"/api/research/samples/{sample_id}/annotation", json={"spans": unknown}, headers=researcher).status_code == 422
    assert client.post(f"/api/research/samples/{sample_id}/review", headers=reviewer).status_code == 409

    assert client.put(f"/api/research/samples/{sample_id}/annotation", json={"spans": spans}, headers=researcher).status_code == 200
    r = client.post(f"/api/research/samples/{sample_id}/review", headers=reviewer)
    assert r.status_code == 200 and r.json()["self_reviewed"] is False
    detail = client.get(f"/api/research/samples/{sample_id}", headers=researcher).json()
    assert detail["status"] == "reviewed" and detail["labels"][py]

    ev = client.get("/api/research/evaluation", headers=researcher).json()
    assert ev["documents"]["linkedin"] >= 1
    assert set(ev["results"]["all"]) == {"span_exact", "span_overlap", "skill_set"}
    assert 0 <= ev["results"]["all"]["skill_set"]["f1"] <= 1

    export = client.get("/api/research/export.csv", headers=researcher)
    assert export.status_code == 200 and export.headers["content-type"].startswith("text/csv")
    table = list(csv.DictReader(io.StringIO(export.text)))
    mine = [row for row in table if row["document_id"] == f"S{sample_id:05d}"]
    assert len(mine) == 2
    assert {row["esco_skill_uri_or_unmapped"] for row in mine} == {py, "unmapped"}
    assert all(row["annotation_status"] == "reviewed" and row["consent_reference"] for row in mine)
    assert {row["annotator"] for row in mine} <= {"A1", "A2", "A3"} and "res-flow" not in export.text
    assert mine[0]["text"][int(mine[0]["span_start_inclusive"]):int(mine[0]["span_end_exclusive"])] == mine[0]["skill_text"]

    # Changing an annotation sends it back for review; reopen returns it to "annotated".
    assert client.post(f"/api/research/samples/{sample_id}/reopen", headers=researcher).json()["status"] == "annotated"

    # Withdrawing consent deletes every sample.
    assert client.patch("/api/profile", json={"research_consent": False}, headers=student).status_code == 200
    assert client.get(f"/api/research/samples/{sample_id}", headers=researcher).status_code == 404
    assert client.get("/api/profile", headers=student).json()["research_samples"] == 0


def test_deleting_the_account_deletes_research_samples(client, caplog, collecting):
    researcher = staff(client, caplog, "res-del-researcher@sjp.ac.lk", "researcher")
    student = consenting_student(client, caplog, "res-del-student@sjp.ac.lk")
    assert client.post("/api/profile/extract/linkedin", json={"text": TEXT + " Docker too."}, headers=student).status_code == 200
    ids = [r["id"] for r in client.get("/api/research/samples", headers=researcher).json()]
    mine = [i for i in ids if client.get(f"/api/research/samples/{i}", headers=researcher).json()["text"].endswith("Docker too.")]
    assert mine
    assert client.request("DELETE", "/api/profile/account", json={"confirm": "DELETE"}, headers=student).status_code in (200, 204)
    assert client.get(f"/api/research/samples/{mine[0]}", headers=researcher).status_code == 404


def test_split_is_by_participant_and_stable():
    from app.routers.research import participant_split
    splits = [participant_split(f"P{i:03d}") for i in range(1, 401)]
    assert splits == [participant_split(f"P{i:03d}") for i in range(1, 401)]
    share = {k: splits.count(k) / len(splits) for k in ("train", "validation", "test")}
    assert 0.6 < share["train"] < 0.8 and 0.08 < share["validation"] < 0.22 and 0.08 < share["test"] < 0.22


def test_cgu_students_tab(client, caplog, graph):
    cgu = staff(client, caplog, "res-cgu@sjp.ac.lk", "cgu")
    student = login(client, caplog, "res-cgu-student@sjp.ac.lk")
    assert client.get("/api/cgu/students", headers=student).status_code == 403

    target = next(o for o in graph.occupations(targets_only=True))
    essential = sorted(graph.requirements(target.uri).essential)
    dep = client.get("/api/profile/departments", headers=student).json()[0]
    assert client.patch("/api/profile", json={"full_name": "Kasun Silva", "target_occupation_uri": target.uri,
                                              "department_id": dep["id"], "postal_code": "10250"},
                        headers=student).status_code == 200
    confirm_skill(client, student, essential[0])

    rows = client.get("/api/cgu/students", params={"q": "kasun"}, headers=cgu).json()
    assert len(rows) == 1
    row = rows[0]
    assert row["department"] == dep["name"] and row["goal"] and row["skills"] == 1
    assert row["coverage"] == round(1 / len(essential), 4)
    assert client.get("/api/cgu/students", params={"department": "No such dept", "q": "kasun"}, headers=cgu).json() == []
    # Staff accounts aren't listed as students.
    assert not client.get("/api/cgu/students", params={"q": "res-cgu@"}, headers=cgu).json()

    detail = client.get(f"/api/cgu/students/{row['id']}", headers=cgu).json()
    assert detail["goal"]["have"] == 1 and len(detail["goal"]["missing"]) == len(essential) - 1
    assert detail["skills"][0]["sources"] == ["manual"] and len(detail["best_matches"]) <= 3
    # Private items stay out of the CGU view.
    assert "postal_code" not in detail and "github_username" not in detail and "10250" not in str(detail)
    assert client.get("/api/cgu/students/999999", headers=cgu).status_code == 404
