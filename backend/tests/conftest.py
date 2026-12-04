import os

import pytest

os.environ.setdefault("GRAPH_BACKEND", "memory")
os.environ.setdefault("ENVIRONMENT", "test")
os.environ.setdefault("JWT_SECRET", "test-secret-that-is-at-least-32-bytes-long")
# Tests drop and recreate every table, so they only ever use a database whose name ends in "_test".
# Set TEST_DATABASE_URL to point elsewhere; DATABASE_URL (your real/dev database) is ignored on purpose.
os.environ["DATABASE_URL"] = os.environ.get(
    "TEST_DATABASE_URL", "postgresql+psycopg://skillpath:skillpath@localhost:5432/skillpath_test")
if not os.environ["DATABASE_URL"].rsplit("/", 1)[-1].split("?")[0].endswith("_test"):
    raise SystemExit("Refusing to run tests: the test database name must end with _test")


@pytest.fixture(scope="session")
def graph():
    from app.graph import get_graph
    return get_graph()


def _db_available() -> bool:
    try:
        from sqlalchemy import text

        from app.db import get_engine
        with get_engine().connect() as c:
            c.execute(text("select 1"))
        return True
    except Exception:
        return False


@pytest.fixture(scope="session")
def client():
    if not _db_available():
        pytest.skip("PostgreSQL/PostGIS test database not reachable (see README: Running the tests)")
    from fastapi.testclient import TestClient

    from app.db import Base, get_engine, init_db
    from app.main import app
    from scripts.load_reference_data import load_postgres

    init_db()
    Base.metadata.drop_all(get_engine())
    load_postgres()
    return TestClient(app)
