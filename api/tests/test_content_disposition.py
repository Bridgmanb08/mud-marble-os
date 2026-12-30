"""Content-Disposition must stay Latin-1-safe when export names have Unicode."""

from urllib.parse import unquote

from fastapi.responses import Response

from app.content_disposition import ascii_fallback_filename, content_disposition_attachment

EM_DASH_NAME = "4811 N Central Ave — Addition (Nina & Nate Robinson)"
EN_DASH_NAME = "Job 12–14 Main"
CURLY_QUOTE_NAME = "The “Smith” remodel"
ACCENTED_NAME = "José Peña Café"


def test_ascii_fallback_replaces_em_dash_and_keeps_the_rest():
    fallback = ascii_fallback_filename(f"invoice-1042-{EM_DASH_NAME}-Dec-30.pdf")
    assert "—" not in fallback
    assert fallback == "invoice-1042-4811 N Central Ave - Addition (Nina & Nate Robinson)-Dec-30.pdf"
    fallback.encode("latin-1")


def test_ascii_fallback_handles_en_dash_curly_quotes_and_accents():
    assert ascii_fallback_filename(EN_DASH_NAME) == "Job 12-14 Main"
    assert ascii_fallback_filename(CURLY_QUOTE_NAME) == "The 'Smith' remodel"
    assert ascii_fallback_filename(ACCENTED_NAME) == "Jose Pena Cafe"


def test_ascii_fallback_strips_header_breaking_characters():
    assert ascii_fallback_filename('bad"name\\here\r\n.pdf') == "badnamehere.pdf"
    assert ascii_fallback_filename("   ") == "download"


def test_content_disposition_is_latin1_and_carries_rfc5987_filename():
    filename = f"invoice-1042-{EM_DASH_NAME}-Dec-30.pdf".replace(" ", "-")
    header = content_disposition_attachment(filename)
    header.encode("latin-1")
    assert 'filename="invoice-1042-4811-N-Central-Ave---Addition-(Nina-&-Nate-Robinson)-Dec-30.pdf"' in header
    assert "filename*=UTF-8''" in header
    encoded = header.split("filename*=UTF-8''", 1)[1]
    assert unquote(encoded) == filename
    assert "—" not in header


def test_starlette_response_accepts_unicode_export_filenames():
    filename = f"proposal-{EM_DASH_NAME}-v1-Dec-30.pdf".replace(" ", "-")
    response = Response(
        content=b"%PDF-1.4",
        media_type="application/pdf",
        headers={"Content-Disposition": content_disposition_attachment(filename)},
    )
    # Building the raw header list is what 500s in production when the
    # value cannot be encoded as Latin-1.
    raw = response.raw_headers
    disposition = dict(raw)[b"content-disposition"].decode("latin-1")
    assert disposition.startswith("attachment;")
    assert "filename*=" in disposition
