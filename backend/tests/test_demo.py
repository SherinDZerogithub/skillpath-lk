import json

import httpx
import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.services.extraction.sources import github_documents


def test_demo_github_profile_is_read_offline():
    docs = github_documents("demo-nimal", demo_dir=get_settings().github_demo_dir, allow_demo_github=True)
    assert {d.ref for d in docs} == {"library-api", "react-dashboard"}
    assert "Spring Boot" in docs[0].text


def test_unknown_demo_profile_is_an_error():
    with pytest.raises(ValueError):
        github_documents("demo-nobody", demo_dir=get_settings().github_demo_dir, allow_demo_github=True)


def test_demo_username_uses_github_api_when_offline_profiles_are_disabled(tmp_path):
    calls = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request.url.path)
        if request.url.path == "/users/demo-nimal":
            return httpx.Response(200, json={"type": "User"})
        if request.url.path == "/users/demo-nimal/repos":
            return httpx.Response(200, json=[])
        return httpx.Response(404)

    client = httpx.Client(base_url="https://api.github.com", transport=httpx.MockTransport(handler))
    docs = github_documents("demo-nimal", client=client, demo_dir=tmp_path, allow_demo_github=False)
    assert docs == []
    assert calls == ["/users/demo-nimal", "/users/demo-nimal/repos"]


def test_github_organization_profiles_use_org_endpoint():
    calls = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request.url.path)
        if request.url.path == "/users/skillpath-test":
            return httpx.Response(200, json={"type": "Organization"})
        if request.url.path == "/orgs/skillpath-test/repos":
            return httpx.Response(200, json=[{"name": "demo-app", "description": "Flask API", "topics": ["python"]}])
        if request.url.path.endswith("/languages"):
            return httpx.Response(200, json={"Python": 100})
        return httpx.Response(404)

    client = httpx.Client(base_url="https://api.github.com", transport=httpx.MockTransport(handler))
    docs = github_documents("skillpath-test", client=client)
    assert "/orgs/skillpath-test/repos" in calls and ("language", "Python") in docs[0].signals


def test_seed_demo_loads_orders_roadmaps_and_wipes_cleanly(client, caplog, graph):
    from app.db import get_engine
    from app.models import PrerequisiteReview, SalaryObservation, User
    from app.routers.admin import sync_prerequisites
    from scripts.seed_demo import seed, wipe
    from tests.test_api import login

    with Session(get_engine()) as db:
        result = seed(db)
        sync_prerequisites(db, graph)
        db.commit()
    assert result["prerequisite_edges"] == 0 and result["salary_records"] == 90  # edges are real CGU-approved data now

    status = client.get("/api/demo-status").json()
    assert status["demo_data_loaded"]
    scale = client.get("/api/careers/salary/scale")
    assert scale.status_code == 200 and scale.json()["max_lkr"] is not None

    # a demo student signs in (dev OTP) and gets an ordered roadmap with linked resources
    h = login(client, caplog, "demo.ishara@sjp.ac.lk")
    careers = {c["display_name"]: c["uri"] for c in client.get("/api/careers").json()}
    rm = client.get("/api/careers/roadmap", params={"occupation_uri": careers["Web Developer"]}, headers=h).json()
    assert rm["ordered_by_prerequisites"]
    sal = client.get("/api/careers/salary", params={"occupation_uri": careers["Web Developer"]}).json()
    assert all(s["sufficient"] and s["includes_demo"] for s in sal) and len(sal) == 3

    listings = client.get("/api/marketplace/listings", params={"within_km": 30}, headers=h).json()
    # online sessions show at any distance; in-person ones only within the radius
    assert all(x["mode"] == "online" or x["distance_km"] <= 30 for x in listings)
    assert any(x["mode"] == "online" for x in listings)

    with Session(get_engine()) as db:
        wipe(db)
        remaining_real_edges = sync_prerequisites(db, graph)  # real (non-demo) approvals must survive
        db.commit()
        assert db.scalar(select(func.count()).select_from(User).where(User.is_demo.is_(True))) == 0
        assert db.scalar(select(func.count()).select_from(SalaryObservation).where(SalaryObservation.is_demo.is_(True))) == 0
        assert db.scalar(select(func.count()).select_from(PrerequisiteReview).where(PrerequisiteReview.is_demo.is_(True))) == 0
    assert not client.get("/api/demo-status").json()["demo_data_loaded"]
    assert len(graph.prerequisite_edges(None)) == remaining_real_edges >= 50  # wiping demo data keeps approved edges
