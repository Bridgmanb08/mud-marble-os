"""Owner, due date, and bulk-complete rules for schedule_items (tasks).

Tasks, including contract and compliance reminders, all live in
`schedule_items`. There is no separate reminder type and no recurring-series
table. Photo-update and contract reminders are ordinary tasks whose title or
notes say what they are (for example "recurring photo-update reminder" on a
client contract). Quick reminders (`quick_reminders`) are a different
checklist and are not on the task-board bulk action.

Existing rows with no owner or due date still list and can be checked off
one at a time. Creating a task, and saving the task form (which always sends
owner and due date), requires both. A status-only or calendar-drag patch of
a legacy row is not rejected just because the other field is still empty —
clearing an owner or a due date that the caller did send is rejected.

Bulk "mark complete" skips contract / compliance / photo-update reminders,
and future-dated reminder tasks, so a multi-select can't clear a penalty
item by accident. Checking one of those off on its own card still works.
"""

import re
from datetime import datetime, timezone

_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}")

# Contract, compliance, and photo-update reminders — protected from bulk
# check-off whether or not the due date has passed. Missing one can carry
# a penalty, so each has to be completed on its own.
_CONTRACT_REMINDER = re.compile(
    r"photo[\s-]*updates?|update[\s-]*photos|photos?[\s-]*reminders?"
    r"|contract(?:ual)?[\s-]*reminders?|compliance[\s-]*reminders?"
    r"|recurring[\s-]*(?:compliance[\s-]*)?reminders?",
    re.IGNORECASE,
)

# A future-dated task that is itself a reminder (or a recurring one).
_FUTURE_REMINDER = re.compile(
    r"\breminders?\b|\brecurring\b|photo[\s-]*updates?|update[\s-]*photos",
    re.IGNORECASE,
)

OWNER_AND_DUE_REQUIRED = "An owner and a due date are required."
OWNER_REQUIRED = "An owner is required."
DUE_REQUIRED = "A due date is required."
DUE_INVALID = "That due date isn't a real date."
BULK_REMINDER_REASON = (
    "Contract and scheduled reminders have to be checked off one at a time — "
    "a missed photo update or compliance reminder can carry a penalty."
)


def today_utc() -> str:
    return datetime.now(timezone.utc).date().isoformat()


def owner_names(assignees, assigned_to) -> list[str]:
    names = [str(a).strip() for a in (assignees or []) if a and str(a).strip()]
    if names:
        return names
    if assigned_to and str(assigned_to).strip():
        return [str(assigned_to).strip()]
    return []


def due_date_value(scheduled_end) -> str | None:
    """YYYY-MM-DD prefix, or None when the value is blank or not a date."""
    if scheduled_end is None:
        return None
    text = str(scheduled_end).strip()
    if not text:
        return None
    if not _DATE.match(text):
        return None
    return text[:10]


def create_requirements_error(assignees, assigned_to, scheduled_end) -> str | None:
    has_owner = bool(owner_names(assignees, assigned_to))
    raw_due = scheduled_end is not None and str(scheduled_end).strip()
    has_due = due_date_value(scheduled_end) is not None
    if has_owner and has_due:
        return None
    if not has_owner and not has_due:
        return OWNER_AND_DUE_REQUIRED
    if not has_owner:
        return OWNER_REQUIRED
    if raw_due and not has_due:
        return DUE_INVALID
    return DUE_REQUIRED


def update_requirements_error(updates: dict) -> str | None:
    """Validate only the owner / due fields this patch actually writes.

    The task form sends both, so a save of a legacy unassigned or undated
    task is rejected until they're filled in. A checkbox or drag that does
    not mention them is left alone, so opening the board never 400s a row
    that predates the rule. Sending an empty owner or a blank due date —
    clearing one — is rejected.
    """
    touches_owner = "assignees" in updates or "assigned_to" in updates
    touches_due = "scheduled_end" in updates
    if not touches_owner and not touches_due:
        return None

    if touches_owner:
        if "assignees" in updates:
            names = owner_names(updates.get("assignees"), None)
        else:
            names = owner_names(None, updates.get("assigned_to"))
        if not names:
            return OWNER_REQUIRED

    if touches_due:
        raw = updates.get("scheduled_end")
        if raw is not None and str(raw).strip() and due_date_value(raw) is None:
            return DUE_INVALID
        if due_date_value(raw) is None:
            return DUE_REQUIRED
    return None


def is_bulk_protected_reminder(
    title: str | None,
    notes: str | None,
    scheduled_end: str | None,
    today: str | None = None,
) -> bool:
    """True when bulk-complete must leave this task alone."""
    text = f"{title or ''} {notes or ''}"
    if _CONTRACT_REMINDER.search(text):
        return True
    due = due_date_value(scheduled_end)
    day = today or today_utc()
    if due and due > day and _FUTURE_REMINDER.search(text):
        return True
    return False
