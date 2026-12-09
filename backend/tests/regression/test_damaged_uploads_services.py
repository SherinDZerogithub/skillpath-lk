"""Regression: damaged or unreadable uploads raised raw pypdf/PIL errors, which the API returned as 500s.
They must now raise ValueError with a message the student can act on."""
import pytest

from app.services.extraction.sources import certificate_document, linkedin_documents, pdf_text


def test_pdf_text_rejects_damaged_pdf(damaged_pdf):
    with pytest.raises(ValueError, match="damaged"):
        pdf_text(damaged_pdf)


def test_certificate_document_rejects_damaged_pdf(damaged_pdf):
    with pytest.raises(ValueError, match="damaged"):
        certificate_document("cert.pdf", damaged_pdf)


def test_linkedin_documents_rejects_damaged_pdf(damaged_pdf):
    with pytest.raises(ValueError, match="damaged"):
        linkedin_documents("Profile.pdf", damaged_pdf)


def test_pdf_text_rejects_password_protected_pdf(encrypted_pdf):
    with pytest.raises(ValueError, match="password-protected"):
        pdf_text(encrypted_pdf)


def test_damaged_pdf_error_keeps_original_cause(damaged_pdf):
    with pytest.raises(ValueError) as info:
        pdf_text(damaged_pdf)
    assert info.value.__cause__ is not None


def test_certificate_document_rejects_unreadable_image():
    pytest.importorskip("pytesseract")
    pytest.importorskip("PIL")
    with pytest.raises(ValueError, match="isn't a readable PDF or image"):
        certificate_document("cert.png", b"definitely not an image")
