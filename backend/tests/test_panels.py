"""CGU panel and IT Admin panel endpoints, plus departments on the student profile."""
from tests.test_api import confirm_skill, login, set_role


def staff(client, caplog, email, role):
    login(client, caplog, email)
    set_role(email, role)
    return login(client, caplog, email)


def test_student_picks_a_department(client, caplog):
    h = login(client, caplog, "panel-dept-student@sjp.ac.lk")
    departments = client.get("/api/profile/departments", headers=h).json()
    assert departments and {"id", "name", "faculty"} <= set(departments[0])
    chosen = departments[0]
    assert client.patch("/api/profile", json={"department_id": chosen["id"]}, headers=h).status_code == 200
    profile = client.get("/api/profile", headers=h).json()
    assert profile["department_id"] == chosen["id"] and profile["department"] == chosen["name"]
    assert client.patch("/api/profile", json={"department_id": 999999}, headers=h).status_code == 422
    assert client.patch("/api/profile", json={"department_id": None}, headers=h).status_code == 200
    assert client.get("/api/profile", headers=h).json()["department"] is None


def test_it_admin_panel(client, caplog):
    it = staff(client, caplog, "panel-it@sjp.ac.lk", "it_admin")
    student = login(client, caplog, "panel-it-student@sjp.ac.lk")
    for path in ("/api/it-admin/overview", "/api/it-admin/audit", "/api/it-admin/departments"):
        assert client.get(path, headers=student).status_code == 403
        assert client.get(path, headers=it).status_code == 200

    overview = client.get("/api/it-admin/overview", headers=it).json()
    assert overview["by_role"]["it_admin"] >= 1 and overview["users"] >= overview["active"]
    users = {u["email"]: u for u in client.get("/api/it-admin/users", headers=it).json()}
    target = users["panel-it-student@sjp.ac.lk"]
    assert {"full_name", "department", "created_at", "is_demo"} <= set(target)
    assert client.post(f"/api/it-admin/users/{target['id']}/role", json={"role": "cgu"}, headers=it).status_code == 200

    dep = client.post("/api/it-admin/departments", params={"name": "Panel Dept", "faculty": "Panel Faculty"}, headers=it).json()["id"]
    assert client.patch(f"/api/it-admin/departments/{dep}", json={"name": "Panel Dept Renamed"}, headers=it).status_code == 200
    listed = {d["id"]: d for d in client.get("/api/it-admin/departments", headers=it).json()}
    assert listed[dep]["name"] == "Panel Dept Renamed" and listed[dep]["members"] == 0

    # A department with members can't be deleted; an empty one can.
    assert client.patch("/api/profile", json={"department_id": dep}, headers=student).status_code == 200
    assert client.delete(f"/api/it-admin/departments/{dep}", headers=it).status_code == 409
    assert client.patch("/api/profile", json={"department_id": None}, headers=student).status_code == 200
    assert client.delete(f"/api/it-admin/departments/{dep}", headers=it).status_code == 200

    log = client.get("/api/it-admin/audit", params={"action": "account."}, headers=it).json()
    assert any(row["action"] == "account.role" and row["actor"] == "panel-it@sjp.ac.lk" for row in log)
    assert all(row["action"].startswith("account.") for row in log)


def test_cgu_panel_publish_withdraw_and_listings(client, caplog, graph):
    author = staff(client, caplog, "panel-cgu-a@sjp.ac.lk", "cgu")
    reviewer = staff(client, caplog, "panel-cgu-b@sjp.ac.lk", "cgu")
    student = login(client, caplog, "panel-cgu-student@sjp.ac.lk")
    assert client.get("/api/cgu/overview", headers=student).status_code == 403

    skill = graph.search_skills("JavaScript")[0].uri
    rid = client.post("/api/cgu/resources", headers=author, json={
        "title": "Panel resource", "provider": "Example", "url": "https://example.com/panel-resource",
        "skill_uri": skill}).json()["id"]
    before = client.get("/api/cgu/overview", headers=reviewer).json()
    assert client.post(f"/api/cgu/resources/{rid}/decision", json={"status": "approved"}, headers=reviewer).status_code == 200
    after = client.get("/api/cgu/overview", headers=reviewer).json()
    assert after["published"]["resources"] == before["published"]["resources"] + 1

    published = client.get("/api/cgu/content/resources", params={"q": "panel resource"}, headers=reviewer).json()
    assert [r["id"] for r in published] == [rid] and published[0]["summary"] == "Panel resource"
    assert client.get("/api/cgu/content/nonsense", headers=reviewer).status_code == 404

    assert client.post(f"/api/cgu/resources/{rid}/withdraw", json={"reason": "x"}, headers=reviewer).status_code == 422
    assert client.post(f"/api/cgu/resources/{rid}/withdraw", json={"reason": "Link is dead"}, headers=reviewer).status_code == 200
    assert client.post(f"/api/cgu/resources/{rid}/withdraw", json={"reason": "Link is dead"}, headers=reviewer).status_code == 409
    assert not client.get("/api/cgu/content/resources", params={"q": "panel resource"}, headers=reviewer).json()
    history = client.get("/api/cgu/history", headers=reviewer).json()
    assert any(h["status"] == "withdrawn" and h["reason"] == "Link is dead" for h in history)

    # Withdrawing a prerequisite removes it from the graph.
    edges_before = client.get("/api/graph/stats").json()["approved_prerequisite_edges"]
    prereq = client.get("/api/cgu/content/prerequisites", headers=reviewer).json()[0]["id"]
    assert client.post(f"/api/cgu/prerequisites/{prereq}/withdraw", json={"reason": "Not needed"}, headers=reviewer).status_code == 200
    assert client.get("/api/graph/stats").json()["approved_prerequisite_edges"] == edges_before - 1

    # Hidden listings can be listed and restored (to closed, for the tutor to reopen).
    tutor = login(client, caplog, "panel-cgu-tutor@sjp.ac.lk")
    confirm_skill(client, tutor, skill)
    lid = client.post("/api/marketplace/listings", headers=tutor, json={
        "skill_uri": skill, "title": "Panel listing", "description": "d", "price_lkr": 0, "mode": "online"}).json()["id"]
    assert client.post(f"/api/cgu/listings/{lid}/unhide", headers=reviewer).status_code == 409
    assert client.post(f"/api/cgu/listings/{lid}/hide", json={"reason": "Spam"}, headers=reviewer).status_code == 200
    assert client.post(f"/api/cgu/listings/{lid}/hide", json={"reason": "Spam"}, headers=reviewer).status_code == 200
    hidden = {x["id"]: x for x in client.get("/api/cgu/listings", headers=reviewer).json()}
    assert hidden[lid]["hide_reason"] == "Spam"
    assert client.post(f"/api/cgu/listings/{lid}/unhide", headers=reviewer).status_code == 200
    mine = {x["id"]: x for x in client.get("/api/marketplace/listings/mine", headers=tutor).json()}
    assert mine[lid]["status"] == "closed"


def test_set_role_command_creates_staff(client):
    from scripts.set_role import set_role as command
    from app.models import Role
    assert "Created" in command("panel-cli@sjp.ac.lk", Role.it_admin)
    assert "it_admin -> cgu" in command("panel-cli@sjp.ac.lk", Role.cgu)
