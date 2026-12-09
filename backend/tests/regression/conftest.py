"""Fixtures for regression tests. The shared `client` and `graph` fixtures come from tests/conftest.py."""
import io
import logging
import re

import pytest

# Starts like a PDF so it takes the PDF path, but the rest is junk that pypdf cannot parse.
DAMAGED_PDF = b"%PDF-1.4\n garbage \x00\xff"


@pytest.fixture
def damaged_pdf() -> bytes:
    return DAMAGED_PDF


@pytest.fixture
def encrypted_pdf() -> bytes:
    from pypdf import PdfWriter

    writer = PdfWriter()
    writer.add_blank_page(width=200, height=200)
    writer.encrypt("secret")
    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()


@pytest.fixture
def student_headers(client, caplog):
    """Bearer headers for a signed-in student (same OTP flow as tests/test_api.py)."""
    email = "regression@sjp.ac.lk"
    caplog.clear()
    with caplog.at_level(logging.WARNING, logger="skillpath.auth"):
        assert client.post("/api/auth/request-otp", json={"email": email}).status_code == 202
    code = re.search(r"is (\d{6})", caplog.text).group(1)
    r = client.post("/api/auth/verify-otp", json={"email": email, "code": code})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}
