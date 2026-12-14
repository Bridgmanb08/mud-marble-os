"""Blue Tape stays an open job everywhere a status set decides open vs closed."""

from app.project_statuses import (
    CONSTRUCTION_PERFORMANCE_STATUSES,
    FIELD_JOB_STATUSES,
    INACTIVE_PROJECT_STATUSES,
    MEETING_PROJECT_STATUSES,
    OVERDUE_TO_CLOSE_STATUSES,
    PROJECT_STATUS_OPTIONS,
    project_status_label,
)


def test_blue_tape_sits_between_active_and_closed():
    options = list(PROJECT_STATUS_OPTIONS)
    assert options.index("blue_tape") == options.index("active") + 1
    assert options.index("closed") == options.index("blue_tape") + 1


def test_blue_tape_counts_as_open_work():
    assert "blue_tape" in FIELD_JOB_STATUSES
    assert "blue_tape" in OVERDUE_TO_CLOSE_STATUSES
    assert "blue_tape" in MEETING_PROJECT_STATUSES
    assert "blue_tape" in CONSTRUCTION_PERFORMANCE_STATUSES
    assert "blue_tape" not in INACTIVE_PROJECT_STATUSES
    assert "closed" in INACTIVE_PROJECT_STATUSES
    assert "closed" not in FIELD_JOB_STATUSES


def test_blue_tape_label():
    assert project_status_label("blue_tape") == "Blue Tape"


def test_punch_list_is_not_a_project_status():
    assert "punch_list" not in PROJECT_STATUS_OPTIONS
    assert "punch_list" not in FIELD_JOB_STATUSES
