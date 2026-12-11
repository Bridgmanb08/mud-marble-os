"""Cost-code and task guardrails. These stay pure so they don't need a database."""

from app.cost_code_guard import STRUCTURAL_FIELDS, update_needs_cost_code
from app.task_guard import (
    DUE_INVALID,
    DUE_REQUIRED,
    OWNER_AND_DUE_REQUIRED,
    OWNER_REQUIRED,
    create_requirements_error,
    is_bulk_protected_reminder,
    update_requirements_error,
)


def test_reorder_and_rename_do_not_require_a_cost_code():
    assert update_needs_cost_code({"sort_order"}) is False
    assert update_needs_cost_code({"group_name", "bucket"}) is False
    assert update_needs_cost_code(set()) is False
    assert STRUCTURAL_FIELDS == {"sort_order", "group_name", "bucket"}


def test_editing_a_line_requires_a_cost_code():
    assert update_needs_cost_code({"title"}) is True
    assert update_needs_cost_code({"cost_code_id"}) is True
    assert update_needs_cost_code({"markup_value", "group_name"}) is True
    assert update_needs_cost_code({"notes_external"}) is True


def test_new_task_requires_owner_and_due_date():
    assert create_requirements_error([], None, None) == OWNER_AND_DUE_REQUIRED
    assert create_requirements_error([], None, "2026-12-20") == OWNER_REQUIRED
    assert create_requirements_error(["Brent Bridgman"], None, None) == DUE_REQUIRED
    assert create_requirements_error([], "Shannon", "not-a-date") == DUE_INVALID
    assert create_requirements_error(["Brent"], None, "2026-12-20") is None
    assert create_requirements_error([], "Shannon Ingram", "2026-12-20T15:00:00Z") is None


def test_task_form_save_rejects_a_cleared_owner_or_due_date():
    assert update_requirements_error({"status": "complete"}) is None
    assert update_requirements_error({"scheduled_start": "2026-12-01", "scheduled_end": "2026-12-20"}) is None
    assert update_requirements_error({"assignees": [], "assigned_to": None, "scheduled_end": "2026-12-20"}) == OWNER_REQUIRED
    assert update_requirements_error({"assignees": ["Brent"], "scheduled_end": None}) == DUE_REQUIRED
    assert update_requirements_error({"assignees": ["Brent"], "scheduled_end": "2026-12-20"}) is None
    assert update_requirements_error({"project_id": None}) is None


def test_bulk_complete_skips_contract_and_future_reminders():
    today = "2026-12-11"
    assert is_bulk_protected_reminder("Recurring photo-update reminder", "Client contract — penalty if missed", "2026-12-01", today)
    assert is_bulk_protected_reminder("Update photos", None, None, today)
    assert is_bulk_protected_reminder("Monthly compliance reminder", None, "2026-11-01", today)
    assert is_bulk_protected_reminder("Contract reminder: insurance cert", None, "2026-12-20", today)
    assert is_bulk_protected_reminder("Recurring reminder", "check the job site", "2026-12-20", today)
    assert is_bulk_protected_reminder("Reminder to order tile", None, "2026-12-20", today)
    # A past one-off reminder is not a contract/photo reminder, so bulk complete may include it.
    assert not is_bulk_protected_reminder("Reminder to order tile", None, "2026-12-01", today)
    assert not is_bulk_protected_reminder("Frame the basement", None, "2026-12-20", today)
    assert not is_bulk_protected_reminder("Send the contract", None, "2026-12-20", today)
