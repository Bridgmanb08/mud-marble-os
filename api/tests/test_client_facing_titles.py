"""Client documents use the client-facing name, never the team-only fields."""

import ast
from pathlib import Path

from app.client_facing import (
    client_facing_estimate_title,
    client_facing_project_name,
    internal_title_from_notes,
    title_looks_internal,
)

ROOT = Path(__file__).resolve().parents[2]

# Export functions a client can receive. Their AST must not mention team-only fields.
_EXPORTS = (
    (ROOT / "api/app/routers/estimates.py", "export_estimate_pdf", "client_facing_estimate_title"),
    (ROOT / "api/app/routers/estimates.py", "export_estimate_excel", "client_facing_estimate_title"),
    (ROOT / "api/app/routers/invoices.py", "export_invoice_pdf", "client_facing_project_name"),
    (ROOT / "api/app/routers/invoices.py", "export_invoice_excel", "client_facing_project_name"),
    (ROOT / "api/app/routers/change_orders.py", "export_change_order_pdf", "client_facing_project_name"),
    (ROOT / "api/app/routers/change_orders.py", "export_change_order_excel", "client_facing_project_name"),
    (ROOT / "api/app/pdf_export.py", "breadcrumb_for", "client_facing_project_name"),
)
_FORBIDDEN = ("internal_title", "notes_internal", "internal_notes")


def _tokens(path: Path, name: str) -> str:
    tree = ast.parse(path.read_text())
    fn = next(
        node
        for node in tree.body
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and node.name == name
    )
    parts: list[str] = []
    for node in ast.walk(fn):
        if isinstance(node, ast.Name):
            parts.append(node.id)
        elif isinstance(node, ast.Attribute):
            parts.append(node.attr)
        elif isinstance(node, ast.Constant) and isinstance(node.value, str):
            parts.append(node.value)
    return "\n".join(parts)


def test_pricing_phrases_match_the_warning_list():
    assert title_looks_internal("$25/SF profit target")
    assert title_looks_internal("v3 – $100/SF cost target")
    assert title_looks_internal("labor per sq ft")
    assert title_looks_internal("thin margin")
    assert title_looks_internal("price TARGET")
    assert not title_looks_internal("Kitchen Remodel")
    assert not title_looks_internal("standard pricing")
    assert not title_looks_internal("  ")
    assert not title_looks_internal(None)


def test_client_facing_estimate_title_ignores_team_fields():
    estimate = {
        "title": "Kitchen remodel",
        "internal_title": "$25/SF profit target",
        "notes_internal": "do not print this margin note",
    }
    assert client_facing_estimate_title(estimate, "Proposal for Jones") == "Kitchen remodel"


def test_empty_client_title_does_not_fall_back_to_the_internal_title():
    estimate = {"title": "  ", "internal_title": "$25/SF profit target", "notes_internal": "secret"}
    assert client_facing_estimate_title(estimate, "Proposal for Jones") == "Proposal for Jones"


def test_client_facing_project_name_ignores_the_internal_title():
    project = {
        "name": "4040 N Park Ave | Jenny",
        "internal_title": "high margin / $40/SF",
        "internal_notes": "team only",
    }
    assert client_facing_project_name(project) == "4040 N Park Ave"
    assert client_facing_project_name({}) == ""
    assert client_facing_project_name(None) == ""


def test_notes_that_start_with_a_short_pricing_title_backfill_it():
    notes = "$25/SF profit target\nThe rest of the note stays in notes."
    assert internal_title_from_notes(notes, "Kitchen remodel") == "$25/SF profit target"
    assert internal_title_from_notes(notes, "$25/SF profit target") is None


def test_a_long_draft_log_that_mentions_a_price_is_not_a_title():
    notes = (
        "v2 DRAFT ($125/SF target, one attached quad) by Rachel Zane (AI bot) 12/9/26. "
        "v1 unchanged. NOT SENT. HOLD FOR BRENT'S OK - nothing goes to Curtis.\n"
        "SOURCE - a long internal writeup that keeps going."
    )
    assert len(notes.split("\n", 1)[0]) > 120
    assert internal_title_from_notes(notes, "Greenwood Quad Townhomes") is None


def test_quoted_original_title_backfill_matches_the_cleaned_greenwood_notes():
    # The 12/14 cleanup appended this sentence. The notes do not start with the old title.
    def note(original: str) -> str:
        return (
            "v2 DRAFT ($125/SF target, one attached quad) by Rachel Zane. A long first line "
            "that is a draft log, not a title, and runs well past the short-line limit.\n\n"
            f"[12/14/2026 – Rachel Zane (AI bot)] 12/14 title cleanup: original title was '{original}'. "
            "New client-ready title: 'Greenwood Quad Townhomes'."
        )

    current = "Greenwood Quad Townhomes – v2 – One Attached Quad, Stripped Scope"
    assert (
        internal_title_from_notes(note("v2 – $125/SF target (one attached quad, stripped scope)"), current)
        == "v2 – $125/SF target (one attached quad, stripped scope)"
    )
    assert (
        internal_title_from_notes(note("v3 – $100/SF cost target (simplified quad, LP SmartSide)"), current)
        == "v3 – $100/SF cost target (simplified quad, LP SmartSide)"
    )
    assert (
        internal_title_from_notes(note("v4 – $125/SF, appliances included (simplified quad, LP SmartSide)"), current)
        == "v4 – $125/SF, appliances included (simplified quad, LP SmartSide)"
    )
    assert (
        internal_title_from_notes(note("v6 – Option F, one gable, white windows, $25/SF profit (4-unit quad)"), current)
        == "v6 – Option F, one gable, white windows, $25/SF profit (4-unit quad)"
    )
    # "standard pricing" is not one of the pricing phrases, so v5 is left alone.
    assert (
        internal_title_from_notes(
            note("v5 – Option F exterior, standard pricing (4-unit quad, LP SmartSide)"),
            current,
        )
        is None
    )


def test_two_quoted_original_titles_are_left_alone():
    notes = "original title was '$10/SF'.\noriginal title was '$20/SF profit'.\n"
    assert internal_title_from_notes(notes, "Kitchen") is None


def test_migration_adds_columns_and_does_not_rewrite_client_titles():
    sql = (ROOT / "supabase/migrations/0092_internal_titles.sql").read_text().lower()
    assert "add column if not exists internal_title text" in sql
    assert "alter table estimates" in sql
    assert "alter table projects" in sql
    assert "set title" not in sql
    assert "set name" not in sql
    assert "set internal_title" in sql
    assert "original title was" in sql


def test_client_exports_never_mention_team_only_fields():
    for path, name, required in _EXPORTS:
        tokens = _tokens(path, name)
        for word in _FORBIDDEN:
            assert word not in tokens, f"{path.name}:{name} mentions {word}"
        assert required in tokens, f"{path.name}:{name} should call {required}"
