"""Names that are safe to print for a client.

`title` on an estimate and `name` on a project are the client-facing names.
`internal_title`, `notes_internal`, and `internal_notes` are team-only.
Proposal PDFs, invoice PDFs, change-order PDFs, and their Excel downloads
must go through the helpers here so a working label cannot ride along.
"""

from __future__ import annotations

import re

# Same phrases the estimate/project form warns on. Keep the frontend copy in
# frontend/src/lib/naming.ts aligned with this pattern.
_PRICING = re.compile(r"(\$|/sf|per sq|profit|margin|target)", re.IGNORECASE)
_ORIGINAL_TITLE = re.compile(r"original title was '([^']+)'\.")
_MAX_LEADING_TITLE = 120


def title_looks_internal(value: str | None) -> bool:
    """True when a client-facing name looks like an internal pricing note."""
    text = (value or "").strip()
    if not text:
        return False
    return _PRICING.search(text) is not None


def client_facing_project_name(project: dict | None) -> str:
    """Project name printed on a client document.

    The stored name is often "Job name | Client". Client documents use the
    job name in front of the pipe. internal_title is never read.
    """
    if not project:
        return ""
    return (project.get("name") or "").split("|")[0].strip()


def client_facing_estimate_title(estimate: dict, fallback: str) -> str:
    """Estimate name printed on a proposal.

    An empty client-facing title uses the supplied fallback (the project
    breadcrumb). internal_title and notes_internal are never read.
    """
    title = (estimate.get("title") or "").strip()
    return title or fallback


def internal_title_from_notes(notes: str | None, current_title: str | None) -> str | None:
    """A team-only name to copy out of notes. This never changes `title`.

    Two safe shapes, and nothing else:
    - The notes start with a short line that itself looks like a pricing
      title and is not the current client-facing title.
    - The notes contain exactly one sentence of the form
      original title was '...'. and that quote looks like a pricing title
      and is not the current client-facing title.

    A long draft log that merely mentions a price does not qualify, and a
    quote that does not match the pricing phrases (for example "standard
    pricing") is left alone.
    """
    if not notes or not notes.strip():
        return None
    current = (current_title or "").strip()
    first = notes.split("\n", 1)[0].strip()
    # A cleanup sentence ("original title was '...'") is handled below, so a
    # short first line that is that sentence is not copied in whole.
    if (
        1 <= len(first) <= _MAX_LEADING_TITLE
        and first != current
        and "original title was" not in first.lower()
        and title_looks_internal(first)
    ):
        return first
    quoted = _ORIGINAL_TITLE.findall(notes)
    if len(quoted) != 1:
        return None
    original = quoted[0].strip()
    if not original or original == current or not title_looks_internal(original):
        return None
    return original
