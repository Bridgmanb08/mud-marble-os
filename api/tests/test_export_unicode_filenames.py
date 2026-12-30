"""PDF/Excel exports must not 500 when a project name has non-ASCII characters."""

from urllib.parse import unquote

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.security import create_access_token

PROJECT_NAME = "4811 N Central Ave — Addition (Nina & Nate Robinson)"
UNICODE_NAMES = [
    PROJECT_NAME,
    "Job 12–14 Main",
    "The “Smith” remodel",
    "José Peña Café",
]


def _token() -> str:
    return create_access_token(
        user_id="user-1",
        email="brent@example.com",
        name="Brent",
        role="member",
        is_admin=True,
    )


def _client() -> TestClient:
    client = TestClient(app)
    client.cookies.set("session", _token())
    return client


def _assert_safe_download(response, expected_original_fragment: str):
    assert response.status_code == 200, response.text
    disposition = response.headers["content-disposition"]
    disposition.encode("latin-1")
    assert disposition.startswith("attachment;")
    assert "filename=" in disposition
    assert "filename*=UTF-8''" in disposition
    encoded = disposition.split("filename*=UTF-8''", 1)[1]
    decoded = unquote(encoded)
    assert expected_original_fragment.replace(" ", "-") in decoded
    # The quoted fallback itself must be ASCII so older clients stay safe.
    fallback = disposition.split('filename="', 1)[1].split('"', 1)[0]
    fallback.encode("ascii")
    assert "—" not in fallback
    assert "–" not in fallback


def _install_invoice_db(monkeypatch, project_name: str):
    async def fake_get(table, query=""):
        if table == "invoices":
            return [
                {
                    "id": "inv-1",
                    "invoice_number": "1042",
                    "title": None,
                    "status": "sent",
                    "invoice_type": "progress",
                    "issued_at": "2026-12-01",
                    "due_date": "2026-12-15",
                    "notes_external": None,
                    "amount_due": 1000,
                    "amount_paid": 0,
                    "projects": {
                        "name": project_name,
                        "address": "4811 N Central Ave",
                        "clients": {"first_name": "Nina", "last_name": "Robinson"},
                    },
                }
            ]
        if table == "invoice_line_items":
            return []
        return []

    monkeypatch.setattr("app.routers.invoices.db_get", fake_get)


def _install_estimate_db(monkeypatch, project_name: str):
    async def fake_get(table, query=""):
        if table == "estimates":
            return [
                {
                    "id": "est-1",
                    "title": None,
                    "version": 1,
                    "introductory_text": None,
                    "closing_text": None,
                    "grand_total_owner_price": 0,
                    "group_order": None,
                    "projects": {
                        "name": project_name,
                        "address": "4811 N Central Ave",
                        "clients": {"first_name": "Nina", "last_name": "Robinson"},
                    },
                }
            ]
        if table == "estimate_line_items":
            return []
        return []

    monkeypatch.setattr("app.routers.estimates.db_get", fake_get)


def _install_change_order_db(monkeypatch, project_name: str):
    async def fake_get(table, query=""):
        if table == "change_orders":
            return [
                {
                    "id": "co-1",
                    "co_number": 3,
                    "title": "Tile upgrade",
                    "status": "pending",
                    "co_type": "client_addition",
                    "discovered_by": "client",
                    "description": None,
                    "owner_price": 500,
                    "projects": {
                        "name": project_name,
                        "address": "4811 N Central Ave",
                        "clients": {"first_name": "Nina", "last_name": "Robinson"},
                    },
                }
            ]
        return []

    async def fake_list_items(parent_column, parent_id):
        return []

    monkeypatch.setattr("app.routers.change_orders.db_get", fake_get)
    monkeypatch.setattr("app.routers.change_orders.line_items.list_items", fake_list_items)


@pytest.mark.parametrize("project_name", UNICODE_NAMES)
def test_invoice_pdf_export_handles_unicode_project_names(monkeypatch, project_name):
    _install_invoice_db(monkeypatch, project_name)
    response = _client().get("/api/invoices/inv-1/export/pdf")
    _assert_safe_download(response, project_name)
    assert response.headers["content-type"].startswith("application/pdf")
    assert response.content.startswith(b"%PDF")


@pytest.mark.parametrize("project_name", UNICODE_NAMES)
def test_invoice_excel_export_handles_unicode_project_names(monkeypatch, project_name):
    _install_invoice_db(monkeypatch, project_name)
    response = _client().get("/api/invoices/inv-1/export/excel")
    _assert_safe_download(response, project_name)


@pytest.mark.parametrize("project_name", UNICODE_NAMES)
def test_estimate_pdf_export_handles_unicode_project_names(monkeypatch, project_name):
    _install_estimate_db(monkeypatch, project_name)
    response = _client().get("/api/estimates/est-1/export/pdf")
    _assert_safe_download(response, project_name)
    assert response.headers["content-type"].startswith("application/pdf")
    assert response.content.startswith(b"%PDF")


@pytest.mark.parametrize("project_name", UNICODE_NAMES)
def test_estimate_excel_export_handles_unicode_project_names(monkeypatch, project_name):
    _install_estimate_db(monkeypatch, project_name)
    response = _client().get("/api/estimates/est-1/export/excel")
    _assert_safe_download(response, project_name)


@pytest.mark.parametrize("project_name", UNICODE_NAMES)
def test_change_order_pdf_export_handles_unicode_project_names(monkeypatch, project_name):
    _install_change_order_db(monkeypatch, project_name)
    response = _client().get("/api/change-orders/co-1/export/pdf")
    _assert_safe_download(response, project_name)
    assert response.headers["content-type"].startswith("application/pdf")
    assert response.content.startswith(b"%PDF")


@pytest.mark.parametrize("project_name", UNICODE_NAMES)
def test_change_order_excel_export_handles_unicode_project_names(monkeypatch, project_name):
    _install_change_order_db(monkeypatch, project_name)
    response = _client().get("/api/change-orders/co-1/export/excel")
    _assert_safe_download(response, project_name)


def test_ascii_project_name_keeps_readable_filename(monkeypatch):
    _install_invoice_db(monkeypatch, "224 N Summit")
    response = _client().get("/api/invoices/inv-1/export/pdf")
    assert response.status_code == 200
    disposition = response.headers["content-disposition"]
    assert 'filename="invoice-1042-224-N-Summit-' in disposition
