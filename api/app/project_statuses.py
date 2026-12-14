"""Project pipeline statuses.

The database check constraint projects_status_check (see
supabase/migrations/0092_project_status_blue_tape.sql) is what can actually
be stored. This module is how the API decides which of those values still
count as an open job. The same order and the "Blue Tape" label live in
frontend/src/lib/projectStatuses.ts.
"""

PROJECT_STATUS_OPTIONS = (
    "lead",
    "vetting",
    "estimating",
    "proposed",
    "pre_construction",
    "active",
    "blue_tape",
    "closed",
    "warranty",
    "on_hold",
    "lost",
)

# Still on the tools: construction underway, including the final walkthrough.
# Dashboard "Active builds", client-communication follow-up, and the project
# timeline use this. On hold, closed, warranty, and lost do not.
# punch_list used to be this walkthrough stage; those jobs are blue_tape now.
FIELD_JOB_STATUSES = frozenset({"active", "blue_tape"})

# Past the estimated completion date and still not closed.
OVERDUE_TO_CLOSE_STATUSES = frozenset({"active", "blue_tape"})

# A meeting transcript or the in-app assistant can still attach work to these.
# Blue tape is current work. Closed, warranty, lost, and on hold are not.
MEETING_PROJECT_STATUSES = (
    "active",
    "blue_tape",
    "estimating",
    "proposed",
    "pre_construction",
)

# Estimates on these jobs are history, so they drop out of "Reference from
# another job". Blue tape is absent on purpose: the walkthrough is still an
# open job, and its estimate stays available as a reference.
INACTIVE_PROJECT_STATUSES = frozenset({"closed", "lost", "warranty"})

# Sub Intelligence "project performance" is real construction jobs, including
# ones that have already closed. Leads and pre-construction stay out.
CONSTRUCTION_PERFORMANCE_STATUSES = frozenset(
    {"active", "blue_tape", "closed", "warranty"}
)

PROJECT_STATUS_LABEL = {
    "lead": "Lead",
    "vetting": "Vetting",
    "estimating": "Estimating",
    "proposed": "Proposed",
    "pre_construction": "Pre Construction",
    "active": "Active",
    "blue_tape": "Blue Tape",
    "closed": "Closed",
    "warranty": "Warranty",
    "on_hold": "On Hold",
    "lost": "Lost",
}


def project_status_label(status: str) -> str:
    return PROJECT_STATUS_LABEL.get(status) or status.replace("_", " ")
