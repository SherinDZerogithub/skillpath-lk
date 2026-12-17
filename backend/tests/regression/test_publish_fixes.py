"""Regression tests for bugs fixed before publishing (see the commit that added this file)."""
from sqlalchemy import update
from sqlalchemy.orm import Session

from tests.test_api import confirm_skill, login, set_role


def test_distance_filter_keeps_online_sessions(client, caplog, graph):
    """within_km limits in-person sessions only: an online tutor far away is still listed."""
    tutor = login(client, caplog, "fix-online-tutor@sjp.ac.lk")
    learner = login(client, caplog, "fix-online-learner@sjp.ac.lk")
    client.patch("/api/profile", json={"postal_code": "10250"}, headers=tutor)    # Nugegoda
    client.patch("/api/profile", json={"postal_code": "20000"}, headers=learner)  # Kandy, ~90 km away
    skill = graph.search_skills("JavaScript")[0].uri
    confirm_skill(client, tutor, skill)
    online = client.post("/api/marketplace/listings", headers=tutor, json={
        "skill_uri": skill, "title": "Online far", "description": "d", "price_lkr": 0, "mode": "online"}).json()["id"]
    in_person = client.post("/api/marketplace/listings", headers=tutor, json={
        "skill_uri": skill, "title": "In person far", "description": "d", "price_lkr": 0, "mode": "in_person"}).json()["id"]
    near = [x["id"] for x in client.get("/api/marketplace/listings", params={"within_km": 10}, headers=learner).json()]
    assert online in near and in_person not in near


def test_report_must_point_at_something_the_reporter_can_see(client, caplog, graph):
    reporter = login(client, caplog, "fix-reporter@sjp.ac.lk")
    assert client.post("/api/marketplace/reports", headers=reporter,
                       json={"reason": "spam listing", "listing_id": 987654}).status_code == 404
    assert client.post("/api/marketplace/reports", headers=reporter,
                       json={"reason": "rude message", "message_id": 987654}).status_code == 404

    # A message in someone else's conversation can't be reported by an outsider.
    tutor = login(client, caplog, "fix-report-tutor@sjp.ac.lk")
    learner = login(client, caplog, "fix-report-learner@sjp.ac.lk")
    skill = graph.search_skills("JavaScript")[0].uri
    confirm_skill(client, tutor, skill)
    lid = client.post("/api/marketplace/listings", headers=tutor, json={
        "skill_uri": skill, "title": "Report me", "description": "d", "price_lkr": 0, "mode": "online"}).json()["id"]
    rid = client.post(f"/api/marketplace/listings/{lid}/requests", json={}, headers=learner).json()["id"]
    mid = client.post(f"/api/marketplace/requests/{rid}/messages", json={"body": "hello"}, headers=tutor).json()["id"]
    assert client.post("/api/marketplace/reports", headers=reporter,
                       json={"reason": "not my chat", "message_id": mid}).status_code == 403
    assert client.post("/api/marketplace/reports", headers=learner,
                       json={"reason": "rude message", "message_id": mid}).status_code == 200


def test_otp_requests_are_rate_limited(client):
    from app.config import get_settings
    email = "fix-otp-flood@sjp.ac.lk"
    for _ in range(get_settings().otp_max_requests):
        assert client.post("/api/auth/request-otp", json={"email": email}).status_code == 202
    assert client.post("/api/auth/request-otp", json={"email": email}).status_code == 429


def test_deactivated_account_cannot_sign_in(client, caplog):
    from app.db import get_engine
    from app.models import User
    email = "fix-deactivated@sjp.ac.lk"
    login(client, caplog, email)
    with Session(get_engine()) as db:
        db.execute(update(User).where(User.email == email).values(is_active=False))
        db.commit()
    import logging
    import re
    caplog.clear()
    with caplog.at_level(logging.WARNING, logger="skillpath.auth"):
        client.post("/api/auth/request-otp", json={"email": email})
    code = re.search(r"is (\d{6})", caplog.text).group(1)
    assert client.post("/api/auth/verify-otp", json={"email": email, "code": code}).status_code == 403


def test_review_queue_survives_blank_tutor_name(client, caplog, graph):
    """A whitespace-only full name used to crash the CGU queue (IndexError -> 500)."""
    from app.db import get_engine
    from app.models import User
    tutor = login(client, caplog, "fix-blank-name@sjp.ac.lk")
    learner = login(client, caplog, "fix-blank-learner@sjp.ac.lk")
    login(client, caplog, "fix-blank-cgu@sjp.ac.lk")
    set_role("fix-blank-cgu@sjp.ac.lk", "cgu")
    cgu = login(client, caplog, "fix-blank-cgu@sjp.ac.lk")
    with Session(get_engine()) as db:
        db.execute(update(User).where(User.email == "fix-blank-name@sjp.ac.lk").values(full_name="   "))
        db.commit()
    skill = graph.search_skills("JavaScript")[0].uri
    confirm_skill(client, tutor, skill)
    lid = client.post("/api/marketplace/listings", headers=tutor, json={
        "skill_uri": skill, "title": "Blank", "description": "d", "price_lkr": 0, "mode": "online"}).json()["id"]
    assert client.post("/api/marketplace/reports", headers=learner,
                       json={"reason": "please check", "listing_id": lid}).status_code == 200
    queue = client.get("/api/cgu/queue", headers=cgu)
    assert queue.status_code == 200, queue.text
    assert any(r["listing_id"] == lid and r["tutor_public_name"] == "A SkillPath student" for r in queue.json()["reports"])


def test_bad_admin_input_is_422_or_409_not_500(client, caplog):
    login(client, caplog, "fix-admin-cgu@sjp.ac.lk")
    set_role("fix-admin-cgu@sjp.ac.lk", "cgu")
    cgu = login(client, caplog, "fix-admin-cgu@sjp.ac.lk")
    occ = client.get("/api/careers").json()[0]["uri"]
    salary = {"occupation_uri": occ, "job_title": "Engineer", "experience_level": "entry", "min_lkr": 200000,
              "max_lkr": 100000, "observation_date": "2026-01-01", "source_name": "Ad", "source_url": "https://example.com",
              "method": "job_ad"}
    assert client.post("/api/cgu/salaries", headers=cgu, json=salary).status_code == 422       # min > max
    assert client.post("/api/cgu/salaries", headers=cgu, json={**salary, "min_lkr": 100000, "max_lkr": 200000,
                                                               "experience_level": "x" * 50}).status_code == 422
    assert client.post("/api/cgu/salaries", headers=cgu, json={**salary, "min_lkr": 100000, "max_lkr": 200000,
                                                               "occupation_uri": "urn:nope"}).status_code == 404

    login(client, caplog, "fix-admin-it@sjp.ac.lk")
    set_role("fix-admin-it@sjp.ac.lk", "it_admin")
    it = login(client, caplog, "fix-admin-it@sjp.ac.lk")
    params = {"name": "Department of Regression Testing", "faculty": "Faculty of Computing"}
    assert client.post("/api/it-admin/departments", headers=it, params=params).status_code == 200
    assert client.post("/api/it-admin/departments", headers=it, params=params).status_code == 409


def test_profile_rejects_values_the_columns_cannot_hold(client, caplog):
    h = login(client, caplog, "fix-profile@sjp.ac.lk")
    assert client.patch("/api/profile", json={"riasec_code": "TOOLONGCODE"}, headers=h).status_code == 422
    assert client.patch("/api/profile", json={"riasec_code": "ICR"}, headers=h).status_code == 200
    assert client.patch("/api/profile", json={"target_occupation_uri": "urn:not-a-career"}, headers=h).status_code == 422
    assert client.put("/api/profile/milestones", headers=h, json={
        "occupation_uri": "urn:x", "skill_uri": "urn:y", "status": "completed"}).status_code == 404
