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


def test_profile_export_has_all_sections_and_hides_other_email(client, caplog):
    from datetime import datetime, timezone
    from app.db import get_engine
    from app.models import (Department, Listing, Message, Milestone, MilestoneStatus, Report, RequestStatus,
                            SessionRequest, SkillSource, StudentProfile, StudentSkill, User, Role)
    from app.security import create_token
    with Session(get_engine()) as db:
        department = Department(name="Export department", faculty="Export faculty")
        db.add(department); db.flush()
        mine = User(email="exporter@sjp.ac.lk", role=Role.student, department_id=department.id)
        other = User(email="private-other@sjp.ac.lk", role=Role.student)
        db.add_all([mine, other]); db.flush()
        profile = StudentProfile(user_id=mine.id, research_consent=False)
        db.add(profile); db.flush()
        db.add(StudentSkill(profile_id=profile.id, skill_uri="urn:test:skill", source=SkillSource.manual,
                            evidence_text="matched phrase", confidence=.9, confirmed=True))
        db.add(Milestone(profile_id=profile.id, occupation_uri="urn:test:occupation", skill_uri="urn:test:skill",
                         status=MilestoneStatus.in_progress))
        listing = Listing(tutor_id=other.id, skill_uri="urn:test:skill", title="Tutor listing", description="desc", price_lkr=0)
        db.add(listing); db.flush()
        req = SessionRequest(listing_id=listing.id, learner_id=mine.id, status=RequestStatus.accepted)
        db.add(req); db.flush()
        db.add(Message(request_id=req.id, sender_id=other.id, body="private conversation"))
        db.add(Report(reporter_id=mine.id, listing_id=listing.id, reason="Please review this", status="open"))
        token = create_token(mine)
        db.commit()
    exported = client.get("/api/profile/export", headers={"Authorization": f"Bearer {token}"})
    assert exported.status_code == 200, exported.text
    data = exported.json()
    assert set(data) >= {"account", "profile", "skills", "milestones", "listings", "session_requests", "reports", "exported_at"}
    assert data["account"]["department"] == "Export department"
    assert data["skills"][0]["evidence_text"] == "matched phrase"
    assert data["session_requests"][0]["messages"][0]["sender"] == "other student"
    assert data["reports"][0]["reason"] == "Please review this"
    assert "private-other@sjp.ac.lk" not in exported.text


def test_account_deletion_preserves_thread_and_invalidates_token(client):
    from app.db import get_engine
    from app.models import (AuditLog, LearningResource, Listing, Message, Milestone, MilestoneStatus, OtpCode, Report, RequestStatus,
                            SessionRequest, SkillSource, StudentProfile, StudentSkill, User, Role)
    from app.security import create_token
    with Session(get_engine()) as db:
        removed = User(email="delete-me@sjp.ac.lk", role=Role.student)
        peer = User(email="delete-peer@sjp.ac.lk", role=Role.student)
        third = User(email="delete-third@sjp.ac.lk", role=Role.student)
        db.add_all([removed, peer, third]); db.flush()
        profile = StudentProfile(user_id=removed.id)
        db.add(profile); db.flush()
        profile.skills.append(StudentSkill(skill_uri="urn:test:skill", source=SkillSource.manual, evidence_text="evidence"))
        profile.milestones.append(Milestone(occupation_uri="urn:test:occupation", skill_uri="urn:test:skill", status=MilestoneStatus.in_progress))
        own_listing = Listing(tutor_id=removed.id, skill_uri="urn:test:skill", title="My listing", description="desc", price_lkr=0)
        peer_listing = Listing(tutor_id=peer.id, skill_uri="urn:test:skill", title="Peer listing", description="desc", price_lkr=0)
        db.add_all([own_listing, peer_listing]); db.flush()
        own_request = SessionRequest(listing_id=peer_listing.id, learner_id=removed.id, status=RequestStatus.accepted)
        listing_request = SessionRequest(listing_id=own_listing.id, learner_id=peer.id, status=RequestStatus.accepted)
        surviving_request = SessionRequest(listing_id=peer_listing.id, learner_id=third.id, status=RequestStatus.accepted)
        db.add_all([own_request, listing_request, surviving_request]); db.flush()
        db.add_all([Message(request_id=own_request.id, sender_id=removed.id, body="learner thread removed"),
                    Message(request_id=listing_request.id, sender_id=removed.id, body="listing thread removed"),
                    Message(request_id=surviving_request.id, sender_id=removed.id, body="remove my text"),
                    Message(request_id=surviving_request.id, sender_id=peer.id, body="peer text")])
        db.add(AuditLog(actor_id=removed.id, action="test"))
        suggestion = LearningResource(title="Suggested", provider="example.com", url="https://example.com/delete-test",
                                      skill_uri="urn:test:skill", suggested_by=removed.id, note="why")
        db.add(suggestion)
        token = create_token(removed)
        peer_token = create_token(peer)
        request_id = surviving_request.id
        removed_id = removed.id
        suggestion_id = suggestion.id
        db.commit()
    headers = {"Authorization": f"Bearer {token}"}
    response = client.delete("/api/profile/account", headers=headers, json={"confirm": "DELETE"})
    assert response.status_code == 200, response.text
    assert client.get("/api/auth/me", headers=headers).status_code == 401
    peer_headers = {"Authorization": f"Bearer {peer_token}"}
    thread = client.get(f"/api/marketplace/requests/{request_id}/messages", headers=peer_headers)
    assert thread.status_code == 200
    assert [m["body"] for m in thread.json()] == ["[message deleted]", "peer text"]
    with Session(get_engine()) as db:
        assert db.get(User, removed_id) is None
        assert db.query(StudentProfile).filter_by(user_id=removed_id).count() == 0
        assert db.query(SessionRequest).filter_by(learner_id=removed_id).count() == 0
        assert db.query(Listing).filter_by(tutor_id=removed_id).count() == 0
        assert db.query(Message).filter_by(sender_id=removed_id).count() == 0
        assert db.query(OtpCode).filter_by(email="delete-me@sjp.ac.lk").count() == 0
        assert db.query(AuditLog).filter_by(actor_id=removed_id).count() == 0
        assert db.get(LearningResource, suggestion_id).suggested_by is None


def test_rejects_non_university_email(client):
    assert client.post("/api/auth/request-otp", json={"email": "someone@gmail.com"}).status_code == 400


def test_wrong_otp_rejected(client, caplog):
    client.post("/api/auth/request-otp", json={"email": "wrong@sjp.ac.lk"})
    assert client.post("/api/auth/verify-otp", json={"email": "wrong@sjp.ac.lk", "code": "abcdef"}).status_code == 400


def test_student_resource_suggestion_rules(client, caplog, graph):
    from app.db import get_engine
    from app.models import LearningResource, ReviewStatus, User
    from sqlalchemy.orm import Session

    headers = login(client, caplog, "resource-suggester@sjp.ac.lk")
    skill = graph.search_skills("JavaScript")[0].uri
    unknown = client.post("/api/resources/suggest", headers=headers,
                          json={"skill_uri": "urn:missing:skill", "url": "https://example.com/course", "title": "Course"})
    assert unknown.status_code == 404
    assert client.post("/api/resources/suggest", headers=headers, json={
        "skill_uri": skill, "url": "not-a-url", "title": "Course"}).status_code == 422
    assert client.post("/api/resources/suggest", headers=headers, json={
        "skill_uri": skill, "url": "https://example.com/long-title", "title": "x" * 301}).status_code == 422
    assert client.post("/api/resources/suggest", headers=headers, json={
        "skill_uri": skill, "url": "https://example.com/long-why", "title": "Course", "why": "x" * 501}).status_code == 422

    payload = {"skill_uri": skill, "url": "https://example.com/course", "title": "Course", "why": "Clear lessons"}
    created = client.post("/api/resources/suggest", headers=headers, json=payload)
    assert created.status_code == 201, created.text
    duplicate = client.post("/api/resources/suggest", headers=headers, json=payload)
    assert duplicate.status_code == 409
    assert duplicate.json()["detail"] == "Someone already suggested this link."
    with Session(get_engine()) as db:
        row = db.get(LearningResource, created.json()["id"])
        user_id = db.query(LearningResource.suggested_by).filter_by(id=row.id).scalar()
        assert user_id == db.query(User.id).filter_by(email="resource-suggester@sjp.ac.lk").scalar()
        assert row.provider == "example.com"
        assert row.review_status == ReviewStatus.pending
        assert row.note == "Clear lessons"
        assert user_id is not None

    # Ten outstanding suggestions exhaust the per-user allowance.
    with Session(get_engine()) as db:
        user_id = db.query(LearningResource.suggested_by).filter_by(url="https://example.com/course").scalar()
        db.add_all([LearningResource(title=f"Waiting {n}", provider="other.example",
                    url=f"https://other.example/{n}", skill_uri=skill, suggested_by=user_id,
                    review_status=ReviewStatus.pending) for n in range(9)])
        db.commit()
    limited = client.post("/api/resources/suggest", headers=headers,
                          json={"skill_uri": skill, "url": "https://example.com/another", "title": "Another"})
    assert limited.status_code == 429
    assert limited.json()["detail"] == "You have 10 suggestions waiting for review."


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


def test_roadmap_skill_origin_undo_and_preserves_imported_skill(client, caplog, graph):
    from app.models import SkillSource

    h = login(client, caplog, "roadmap-origin@sjp.ac.lk")
    occ = client.get("/api/careers").json()[0]["uri"]
    gap0 = client.get("/api/careers/gap", params={"occupation_uri": occ}, headers=h).json()
    skill = gap0["missing_essential"][0]["uri"]

    done = client.put("/api/profile/milestones", headers=h, json={
        "occupation_uri": occ, "skill_uri": skill, "status": "completed"})
    assert done.status_code == 200
    profile = client.get("/api/profile", headers=h).json()
    assert next(s for s in profile["skills"] if s["skill_uri"] == skill)["origin"] == "roadmap"

    # An imported row for the same skill remains after undoing the roadmap row.
    assert client.post("/api/profile/skills/confirm", headers=h, json={
        "skill_uri": skill, "source": SkillSource.github.value, "evidence_text": "repo"}).status_code == 200
    undone = client.put("/api/profile/milestones", headers=h, json={
        "occupation_uri": occ, "skill_uri": skill, "status": "in_progress"})
    assert undone.status_code == 200
    gap1 = client.get("/api/careers/gap", params={"occupation_uri": occ}, headers=h).json()
    assert gap1["essential_coverage"] == gap0["essential_coverage"]
    remaining = [s for s in client.get("/api/profile", headers=h).json()["skills"] if s["skill_uri"] == skill]
    assert len(remaining) == 1 and remaining[0]["source"] == "github"

    # With only a roadmap row, undo removes the skill and lowers coverage.
    other = gap0["missing_essential"][1]["uri"]
    client.put("/api/profile/milestones", headers=h, json={"occupation_uri": occ, "skill_uri": other, "status": "completed"})
    raised = client.get("/api/careers/gap", params={"occupation_uri": occ}, headers=h).json()
    client.put("/api/profile/milestones", headers=h, json={"occupation_uri": occ, "skill_uri": other, "status": "not_started"})
    lowered = client.get("/api/careers/gap", params={"occupation_uri": occ}, headers=h).json()
    assert lowered["essential_coverage"] < raised["essential_coverage"]
    assert other not in {s["skill_uri"] for s in client.get("/api/profile", headers=h).json()["skills"]}

    typed = gap0["missing_essential"][2]["uri"]
    client.post("/api/profile/skills", headers=h, json={"skill_uri": typed})
    client.put("/api/profile/milestones", headers=h, json={"occupation_uri": occ, "skill_uri": typed, "status": "completed"})
    client.put("/api/profile/milestones", headers=h, json={"occupation_uri": occ, "skill_uri": typed, "status": "in_progress"})
    kept = next(s for s in client.get("/api/profile", headers=h).json()["skills"] if s["skill_uri"] == typed)
    assert kept["origin"] == "typed"


def test_governance_roles_are_separated(client, caplog, graph):
    h_student = login(client, caplog, "student2@sjp.ac.lk")
    assert client.get("/api/cgu/queue", headers=h_student).status_code == 403
    login(client, caplog, "cgu1@sjp.ac.lk")
    set_role("cgu1@sjp.ac.lk", "cgu")
    h_cgu = login(client, caplog, "cgu1@sjp.ac.lk")
    assert client.get("/api/cgu/queue", headers=h_cgu).status_code == 200
    assert client.get("/api/it-admin/users", headers=h_cgu).status_code == 403
    h_reviewer = login(client, caplog, "cgu2@sjp.ac.lk")
    set_role("cgu2@sjp.ac.lk", "cgu")
    h_reviewer = login(client, caplog, "cgu2@sjp.ac.lk")

    occ = client.get("/api/careers").json()[0]["uri"]
    a, b = sorted(graph.requirements(occ).essential)[:2]
    pid = client.post("/api/cgu/prerequisites", headers=h_cgu, json={
        "prerequisite_skill_uri": a, "dependent_skill_uri": b, "evidence_url": "https://csed.acm.org/",
        "evidence_location": "CS2023 SDF", "rationale": "test"}).json()["id"]
    pending = client.get("/api/cgu/queue", headers=h_reviewer).json()["prerequisites"]
    assert pending[0]["prerequisite_label"] and pending[0]["dependent_label"]
    assert pending[0]["prerequisite_label"] != pending[0]["prerequisite_skill_uri"]
    assert pending[0]["dependent_label"] != pending[0]["dependent_skill_uri"]
    assert client.post(f"/api/cgu/prerequisites/{pid}/decision", json={"status": "approved"}, headers=h_cgu).status_code == 403
    decided = client.post(f"/api/cgu/prerequisites/{pid}/decision", json={"status": "approved", "reason": "Evidence confirmed"}, headers=h_reviewer)
    assert decided.status_code == 200
    assert client.post(f"/api/cgu/prerequisites/{pid}/decision", json={"status": "rejected"}, headers=h_cgu).status_code == 409
    history = client.get("/api/cgu/history?limit=50", headers=h_cgu)
    assert history.status_code == 200 and history.json()[0]["reviewer_name"]
    assert history.json()[0]["reason"] == "Evidence confirmed"
    assert (a, b) in graph.prerequisite_edges(occ)
    rid = client.post("/api/cgu/prerequisites", headers=h_cgu, json={
        "prerequisite_skill_uri": b, "dependent_skill_uri": a, "evidence_url": "https://csed.acm.org/",
        "evidence_location": "x", "rationale": "creates cycle"}).json()["id"]
    assert client.post(f"/api/cgu/prerequisites/{rid}/decision", json={"status": "approved"}, headers=h_reviewer).status_code == 409
    graph.replace_prerequisites([])


def test_marketplace_listing_distance_request_and_messages(client, caplog, graph, monkeypatch):
    from app.config import get_settings
    monkeypatch.setattr(get_settings(), "allow_paid_sessions", True)
    tutor = login(client, caplog, "tutor@sjp.ac.lk")
    learner = login(client, caplog, "learner@sjp.ac.lk")
    client.patch("/api/profile", json={"postal_code": "10250"}, headers=tutor)    # Nugegoda area
    client.patch("/api/profile", json={"postal_code": "20000"}, headers=learner)  # Kandy
    skill = graph.search_skills("JavaScript")[0].uri
    from app.db import get_engine
    from app.models import Department, User
    with Session(get_engine()) as db:
        tutor_user = db.query(User).filter_by(email="tutor@sjp.ac.lk").one()
        department = db.query(Department).first()
        tutor_user.full_name = "Serini Perera"
        tutor_user.department_id = department.id if department else None
        db.commit()
    assert client.patch("/api/profile", json={"avatar_colour": "hib"}, headers=tutor).status_code == 200
    assert client.patch("/api/profile", json={"avatar_colour": "purple"}, headers=tutor).status_code == 422
    lid = client.post("/api/marketplace/listings", headers=tutor, json={
        "skill_uri": skill, "title": "JS basics", "description": "Two sessions", "price_lkr": 500, "mode": "in_person"}).json()["id"]
    near = client.get("/api/marketplace/listings", params={"within_km": 20}, headers=learner).json()
    far = client.get("/api/marketplace/listings", params={"within_km": 200}, headers=learner).json()
    assert lid not in [x["id"] for x in near] and lid in [x["id"] for x in far]
    public_listing = next(x for x in far if x["id"] == lid)
    assert public_listing["distance_km"] > 50
    assert public_listing["tutor"]["name"] == "Serini"
    assert "tutor@sjp.ac.lk" not in str(public_listing)
    assert public_listing["tutor"]["avatar_colour"] == "hib"
    assert public_listing["tutor"]["sessions_completed"] == 0

    rid = client.post(f"/api/marketplace/listings/{lid}/requests", json={"note": "Weekend?"}, headers=learner).json()["id"]
    assert client.get("/api/marketplace/requests", headers=learner).json()[0]["other_name"] == "Serini"
    assert client.post(f"/api/marketplace/requests/{rid}/status", params={"status": "accepted"}, headers=learner).status_code == 403
    assert client.post(f"/api/marketplace/requests/{rid}/status", params={"status": "accepted"}, headers=tutor).status_code == 200
    first_id = client.post(f"/api/marketplace/requests/{rid}/messages", json={"body": "Saturday 10am?"}, headers=learner).json()["id"]
    second_id = client.post(f"/api/marketplace/requests/{rid}/messages", json={"body": "Sunday works too"}, headers=tutor).json()["id"]
    last_id = client.post(f"/api/marketplace/requests/{rid}/messages", json={"body": "Let's do Sunday"}, headers=learner).json()["id"]
    msgs = client.get(f"/api/marketplace/requests/{rid}/messages", headers=tutor).json()
    assert msgs[0]["body"] == "Saturday 10am?" and not msgs[0]["mine"]
    assert [m["id"] for m in client.get(f"/api/marketplace/requests/{rid}/messages", params={"after_id": first_id}, headers=tutor).json()] == [second_id, last_id]
    assert client.get(f"/api/marketplace/requests/{rid}/messages", params={"after_id": last_id}, headers=tutor).json() == []
    assert client.post(f"/api/marketplace/requests/{rid}/status", params={"status": "completed"}, headers=tutor).status_code == 200
    after_complete = client.get("/api/marketplace/listings", params={"within_km": 200}, headers=learner).json()
    assert next(x for x in after_complete if x["id"] == lid)["tutor"]["sessions_completed"] == 1
    outsider = login(client, caplog, "outsider@sjp.ac.lk")
    assert client.get(f"/api/marketplace/requests/{rid}/messages", headers=outsider).status_code == 403


def test_marketplace_is_free_only_by_default(client, caplog, graph, monkeypatch):
    from app.config import get_settings
    from app.db import get_engine
    from app.models import Listing, User

    settings = get_settings()
    monkeypatch.setattr(settings, "allow_paid_sessions", False)
    tutor = login(client, caplog, "free-mode-tutor@sjp.ac.lk")
    learner = login(client, caplog, "free-mode-learner@sjp.ac.lk")
    skill = graph.search_skills("JavaScript")[0].uri
    rejected = client.post("/api/marketplace/listings", headers=tutor, json={
        "skill_uri": skill, "title": "Paid JS", "description": "Basics", "price_lkr": 500, "mode": "online"})
    assert rejected.status_code == 422
    assert rejected.json()["detail"] == "Peer sessions are free during the test period."
    free = client.post("/api/marketplace/listings", headers=tutor, json={
        "skill_uri": skill, "title": "Free JS", "description": "Basics", "price_lkr": 0, "mode": "online"}).json()["id"]
    # Simulate a legacy paid listing that predates free-only mode.
    with Session(get_engine()) as db:
        owner = db.query(User).filter_by(email="free-mode-tutor@sjp.ac.lk").one()
        legacy = Listing(tutor_id=owner.id, skill_uri=skill, title="Legacy paid", description="Legacy",
                         price_lkr=500, mode="online")
        db.add(legacy)
        db.commit()
        paid_id = legacy.id
    visible = client.get("/api/marketplace/listings", headers=learner).json()
    assert free in [item["id"] for item in visible]
    assert paid_id not in [item["id"] for item in visible]
    assert client.post(f"/api/marketplace/listings/{paid_id}/requests", headers=learner, json={}).status_code == 404
    assert client.get("/api/config").json()["allow_paid_sessions"] is False


def test_marketplace_unnamed_tutor_uses_public_fallback(client, caplog, graph):
    tutor = login(client, caplog, "unnamedtutor@sjp.ac.lk")
    learner = login(client, caplog, "fallbacklearner@sjp.ac.lk")
    skill = graph.search_skills("JavaScript")[0].uri
    listing_id = client.post("/api/marketplace/listings", headers=tutor, json={
        "skill_uri": skill, "title": "JS help", "description": "Basics", "price_lkr": 0, "mode": "online",
    }).json()["id"]
    listing = next(x for x in client.get("/api/marketplace/listings", headers=learner).json() if x["id"] == listing_id)
    assert listing["tutor"]["name"] == "A SkillPath student"
    assert "unnamedtutor@sjp.ac.lk" not in str(listing)


def test_marketplace_open_requests_are_unique_per_listing(client, caplog, graph):
    tutor_one = login(client, caplog, "same-title-tutor-one@sjp.ac.lk")
    tutor_two = login(client, caplog, "same-title-tutor-two@sjp.ac.lk")
    learner = login(client, caplog, "same-title-learner@sjp.ac.lk")
    skill = graph.search_skills("JavaScript")[0].uri
    listing_ids = []
    for tutor in (tutor_one, tutor_two):
        listing_ids.append(client.post("/api/marketplace/listings", headers=tutor, json={
            "skill_uri": skill, "title": "Git basics", "description": "Learn the basics", "price_lkr": 0,
            "mode": "online",
        }).json()["id"])

    first = client.post(f"/api/marketplace/listings/{listing_ids[0]}/requests", headers=learner, json={})
    assert first.status_code == 200
    duplicate = client.post(f"/api/marketplace/listings/{listing_ids[0]}/requests", headers=learner, json={})
    assert duplicate.status_code == 409
    assert duplicate.json() == {
        "detail": "You already have an open request for this session.", "request_id": first.json()["id"],
    }

    requests = client.get("/api/marketplace/requests", headers=learner).json()
    assert [(r["listing_id"], r["listing_title"]) for r in requests] == [(listing_ids[0], "Git basics")]
    second = client.post(f"/api/marketplace/listings/{listing_ids[1]}/requests", headers=learner, json={})
    assert second.status_code == 200

    assert client.post(f"/api/marketplace/requests/{first.json()['id']}/status", params={"status": "cancelled"}, headers=learner).status_code == 200
    retry = client.post(f"/api/marketplace/listings/{listing_ids[0]}/requests", headers=learner, json={})
    assert retry.status_code == 200


def test_marketplace_location_validation_and_distance_without_postal(client, caplog, graph):
    learner = login(client, caplog, "location-learner@sjp.ac.lk")
    assert client.get("/api/marketplace/location", headers=learner).json() == {"status": "missing", "area_label": None}
    assert client.patch("/api/profile", headers=learner, json={"postal_code": "99999"}).status_code == 422

    tutor = login(client, caplog, "location-tutor@sjp.ac.lk")
    client.patch("/api/profile", headers=tutor, json={"postal_code": "10250"})
    assert client.get("/api/marketplace/location", headers=tutor).json() == {"status": "ok", "area_label": "Nugegoda, Colombo"}
    skill = graph.search_skills("JavaScript")[0].uri
    listing = client.post("/api/marketplace/listings", headers=tutor, json={
        "skill_uri": skill, "title": "Nearby session", "description": "Basics", "price_lkr": 0,
        "mode": "in_person"}).json()
    # Simulate legacy data with an unrecognised code to exercise the unknown state and ignored filter.
    client.patch("/api/profile", headers=learner, json={"postal_code": None})
    from app.db import get_engine
    from app.models import StudentProfile, User
    with Session(get_engine()) as db:
        p = db.query(StudentProfile).join(User).filter(User.email == "location-learner@sjp.ac.lk").one()
        p.postal_code = "99999"
        db.commit()
    unknown = client.get("/api/marketplace/location", headers=learner)
    assert unknown.json() == {"status": "unknown", "area_label": None}
    # A legacy unknown code resolves like no location, so the distance filter is ignored.
    result = client.get("/api/marketplace/listings", params={"within_km": 5}, headers=learner)
    assert result.headers.get("x-distance-filter") == "ignored"
    assert result.status_code == 200 and listing["id"] in [item["id"] for item in result.json()]
