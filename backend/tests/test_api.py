import logging
import re

from sqlalchemy import update
from sqlalchemy.orm import Session


def login(client, caplog, email):
    caplog.clear()
    with caplog.at_level(logging.WARNING, logger="skillpath.auth"):
        assert client.post("/api/auth/request-otp", json={"email": email}).status_code == 202
    code = re.search(r"is (\d{6})", caplog.text).group(1)
    r = client.post("/api/auth/verify-otp", json={"email": email, "code": code})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def set_role(email, role):
    from app.db import get_engine
    from app.models import Role, User
    with Session(get_engine()) as db:
        db.execute(update(User).where(User.email == email).values(role=Role(role)))
        db.commit()


def test_rejects_non_university_email(client):
    assert client.post("/api/auth/request-otp", json={"email": "someone@gmail.com"}).status_code == 400


def test_wrong_otp_rejected(client, caplog):
    client.post("/api/auth/request-otp", json={"email": "wrong@sjp.ac.lk"})
    assert client.post("/api/auth/verify-otp", json={"email": "wrong@sjp.ac.lk", "code": "abcdef"}).status_code == 400


def test_student_journey_profile_gap_roadmap(client, caplog, graph):
    h = login(client, caplog, "student1@sjp.ac.lk")
    careers = client.get("/api/careers").json()
    assert len(careers) >= 10
    occ = careers[0]["uri"]
    gap0 = client.get("/api/careers/gap", params={"occupation_uri": occ}, headers=h).json()
    first = gap0["missing_essential"][0]["uri"]

    # extraction suggests, but nothing counts until confirmed
    sug = client.post("/api/profile/extract/linkedin", json={"text": "Skills: Python, JavaScript, SQL"}, headers=h).json()
    assert sug["suggestions"]
    assert client.get("/api/profile", headers=h).json()["skills"] == []

    assert client.post("/api/profile/skills", json={"skill_uri": first}, headers=h).status_code == 200
    gap1 = client.get("/api/careers/gap", params={"occupation_uri": occ}, headers=h).json()
    assert gap1["essential_coverage"] > gap0["essential_coverage"]

    rm = client.get("/api/careers/roadmap", params={"occupation_uri": occ}, headers=h).json()
    second = rm["steps"][0][0]["uri"]
    client.put("/api/profile/milestones", json={"occupation_uri": occ, "skill_uri": second, "status": "completed"}, headers=h)
    rm2 = client.get("/api/careers/roadmap", params={"occupation_uri": occ}, headers=h).json()
    assert second not in {s["uri"] for step in rm2["steps"] for s in step}


def test_governance_roles_are_separated(client, caplog, graph):
    h_student = login(client, caplog, "student2@sjp.ac.lk")
    assert client.get("/api/cgu/queue", headers=h_student).status_code == 403
    login(client, caplog, "cgu1@sjp.ac.lk")
    set_role("cgu1@sjp.ac.lk", "cgu")
    h_cgu = login(client, caplog, "cgu1@sjp.ac.lk")
    assert client.get("/api/cgu/queue", headers=h_cgu).status_code == 200
    assert client.get("/api/it-admin/users", headers=h_cgu).status_code == 403

    occ = client.get("/api/careers").json()[0]["uri"]
    a, b = sorted(graph.requirements(occ).essential)[:2]
    pid = client.post("/api/cgu/prerequisites", headers=h_cgu, json={
        "prerequisite_skill_uri": a, "dependent_skill_uri": b, "evidence_url": "https://csed.acm.org/",
        "evidence_location": "CS2023 SDF", "rationale": "test"}).json()["id"]
    assert client.post(f"/api/cgu/prerequisites/{pid}/decision", json={"status": "approved"}, headers=h_cgu).status_code == 200
    assert (a, b) in graph.prerequisite_edges(occ)
    rid = client.post("/api/cgu/prerequisites", headers=h_cgu, json={
        "prerequisite_skill_uri": b, "dependent_skill_uri": a, "evidence_url": "https://csed.acm.org/",
        "evidence_location": "x", "rationale": "creates cycle"}).json()["id"]
    assert client.post(f"/api/cgu/prerequisites/{rid}/decision", json={"status": "approved"}, headers=h_cgu).status_code == 409
    graph.replace_prerequisites([])


def test_marketplace_listing_distance_request_and_messages(client, caplog, graph):
    tutor = login(client, caplog, "tutor@sjp.ac.lk")
    learner = login(client, caplog, "learner@sjp.ac.lk")
    client.patch("/api/profile", json={"postal_code": "10250"}, headers=tutor)    # Nugegoda area
    client.patch("/api/profile", json={"postal_code": "20000"}, headers=learner)  # Kandy
    skill = graph.search_skills("JavaScript")[0].uri
    lid = client.post("/api/marketplace/listings", headers=tutor, json={
        "skill_uri": skill, "title": "JS basics", "description": "Two sessions", "price_lkr": 500, "mode": "in_person"}).json()["id"]
    near = client.get("/api/marketplace/listings", params={"within_km": 20}, headers=learner).json()
    far = client.get("/api/marketplace/listings", params={"within_km": 200}, headers=learner).json()
    assert lid not in [x["id"] for x in near] and lid in [x["id"] for x in far]
    assert [x for x in far if x["id"] == lid][0]["distance_km"] > 50

    rid = client.post(f"/api/marketplace/listings/{lid}/requests", json={"note": "Weekend?"}, headers=learner).json()["id"]
    assert client.post(f"/api/marketplace/requests/{rid}/status", params={"status": "accepted"}, headers=learner).status_code == 403
    assert client.post(f"/api/marketplace/requests/{rid}/status", params={"status": "accepted"}, headers=tutor).status_code == 200
    client.post(f"/api/marketplace/requests/{rid}/messages", json={"body": "Saturday 10am?"}, headers=learner)
    msgs = client.get(f"/api/marketplace/requests/{rid}/messages", headers=tutor).json()
    assert msgs[0]["body"] == "Saturday 10am?" and not msgs[0]["mine"]
    outsider = login(client, caplog, "outsider@sjp.ac.lk")
    assert client.get(f"/api/marketplace/requests/{rid}/messages", headers=outsider).status_code == 403
