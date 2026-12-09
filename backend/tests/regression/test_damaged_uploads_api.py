"""Regression: uploading a damaged PDF to the extraction endpoints returned 500 instead of 400."""
import pytest


@pytest.mark.parametrize("path", ["/api/profile/extract/certificate", "/api/profile/extract/linkedin/file"])
def test_damaged_pdf_upload_returns_400(client, student_headers, damaged_pdf, path):
    r = client.post(path, headers=student_headers,
                    files={"file": ("broken.pdf", damaged_pdf, "application/pdf")})
    assert r.status_code == 400, r.text
    assert "damaged" in r.json()["detail"]


@pytest.mark.parametrize("path", ["/api/profile/extract/certificate", "/api/profile/extract/linkedin/file"])
def test_password_protected_pdf_upload_returns_400(client, student_headers, encrypted_pdf, path):
    r = client.post(path, headers=student_headers,
                    files={"file": ("locked.pdf", encrypted_pdf, "application/pdf")})
    assert r.status_code == 400, r.text
    assert "password-protected" in r.json()["detail"]
