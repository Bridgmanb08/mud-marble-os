"""Safe Content-Disposition headers for file downloads.

Starlette encodes every response header as Latin-1. Putting a project or
document name straight into ``filename="..."`` 500s the export when that
name contains a character outside Latin-1 -- an em dash, curly quotes,
and similar punctuation that shows up in real job names.

RFC 6266 / RFC 5987: send an ASCII ``filename`` fallback for older clients
and a UTF-8 ``filename*`` so modern browsers can keep the original name.
"""

from __future__ import annotations

import re
import unicodedata
from urllib.parse import quote

# Quoted-string Content-Disposition values cannot contain these, and CR/LF
# would split the header. Strip them from the ASCII fallback; filename*
# percent-encodes them instead.
_UNSAFE_IN_QUOTED_FILENAME = re.compile(r'[\x00-\x1f\x7f"\\]')

# Map common typographic punctuation to ASCII before dropping anything
# that still isn't ASCII, so "Addition — Job" becomes "Addition - Job"
# rather than "Addition  Job".
_PUNCTUATION_TO_ASCII = str.maketrans(
    {
        "\u2010": "-",  # hyphen
        "\u2011": "-",  # non-breaking hyphen
        "\u2012": "-",  # figure dash
        "\u2013": "-",  # en dash
        "\u2014": "-",  # em dash
        "\u2015": "-",  # horizontal bar
        "\u2212": "-",  # minus sign
        "\u2018": "'",  # left single quotation mark
        "\u2019": "'",  # right single quotation mark
        "\u201a": "'",  # single low-9 quotation mark
        "\u201b": "'",  # single high-reversed-9 quotation mark
        "\u201c": "'",  # left double quotation mark
        "\u201d": "'",  # right double quotation mark
        "\u201e": "'",  # double low-9 quotation mark
        "\u00a0": " ",  # no-break space
        "\u202f": " ",  # narrow no-break space
        "\u2007": " ",  # figure space
        "\u2009": " ",  # thin space
    }
)


def ascii_fallback_filename(filename: str, default: str = "download") -> str:
    """Return a Latin-1-safe filename suitable for ``filename="..."``."""
    mapped = (filename or "").translate(_PUNCTUATION_TO_ASCII)
    decomposed = unicodedata.normalize("NFKD", mapped)
    ascii_name = decomposed.encode("ascii", "ignore").decode("ascii")
    ascii_name = _UNSAFE_IN_QUOTED_FILENAME.sub("", ascii_name).strip()
    return ascii_name or default


def content_disposition_attachment(filename: str, default: str = "download") -> str:
    """Build an ``attachment`` Content-Disposition value Starlette can encode.

    ``filename`` is the intended download name and may contain Unicode.
    The returned header is always ASCII.
    """
    original = filename or default
    fallback = ascii_fallback_filename(original, default=default)
    # RFC 5987: charset'language'value. Encode every reserved character so
    # the parameter cannot break out of the header.
    encoded = quote(original, safe="")
    return f"attachment; filename=\"{fallback}\"; filename*=UTF-8''{encoded}"
