import { useEffect, useState, type ReactNode } from 'react';
import { IconChevronDown, IconChevronRight } from '@tabler/icons-react';

// A note longer than a few lines is what takes over the project page. Three
// wrapped lines is the preview; anything past that starts collapsed.
const PREVIEW_LINES = 3;
const LONG_CHAR_COUNT = 220;

function notesAreLong(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  return trimmed.split('\n').length > PREVIEW_LINES || trimmed.length > LONG_CHAR_COUNT;
}

function defaultOpen(text: string): boolean {
  // Nothing to preview yet, so the header is enough. A short note stays open.
  // A long note starts as a three-line preview until someone asks for the rest.
  const trimmed = text.trim();
  if (!trimmed) return false;
  return !notesAreLong(trimmed);
}

function storedOpen(key: string): boolean | null {
  try {
    const value = localStorage.getItem(key);
    if (value === '1') return true;
    if (value === '0') return false;
  } catch {
    // Private mode and blocked storage fall through to the length default.
  }
  return null;
}

function remember(key: string, open: boolean) {
  try {
    localStorage.setItem(key, open ? '1' : '0');
  } catch {
    // The section still toggles for this visit.
  }
}

export function CollapsibleNotes({
  storageKey,
  title,
  text,
  empty = 'No notes yet.',
  children,
}: {
  /** Stable id for this block, usually the record id. The open/closed choice is stored under it. */
  storageKey: string;
  title: string;
  text: string;
  empty?: string;
  /** Replaces the plain text while the section is open, so an editor can sit in the same block. */
  children?: ReactNode;
}) {
  const preferenceKey = `mmos.internalNotes.${storageKey}`;
  const long = notesAreLong(text);
  const [open, setOpen] = useState(() => storedOpen(preferenceKey) ?? defaultOpen(text));

  useEffect(() => {
    setOpen(storedOpen(preferenceKey) ?? defaultOpen(text));
    // Only re-read when the record changes. Typing into the editor must not snap the section shut.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preferenceKey]);

  function setOpenAndRemember(next: boolean) {
    setOpen(next);
    remember(preferenceKey, next);
  }

  const body = text.trim();
  const previewStyle = {
    fontSize: 13,
    color: 'var(--t2)',
    lineHeight: 1.5,
    whiteSpace: 'pre-wrap' as const,
    margin: 0,
    display: '-webkit-box',
    WebkitLineClamp: PREVIEW_LINES,
    WebkitBoxOrient: 'vertical' as const,
    overflow: 'hidden',
  };

  return (
    <div data-notes-block={storageKey}>
      <button
        type="button"
        className="btn-reset ibt"
        onClick={() => setOpenAndRemember(!open)}
        aria-expanded={open}
        style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%', cursor: 'pointer', textAlign: 'left' }}
      >
        {open ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
        <span>{title}</span>
      </button>
      {open ? (
        <>
          {children ?? (
            <p style={{ fontSize: 13, color: 'var(--t2)', lineHeight: 1.5, whiteSpace: 'pre-wrap', margin: 0 }}>{body || empty}</p>
          )}
          {long && (
            <button
              type="button"
              className="btn-reset"
              onClick={() => setOpenAndRemember(false)}
              style={{ color: 'var(--blue)', fontSize: 12, cursor: 'pointer', marginTop: 6 }}
            >
              Show less
            </button>
          )}
        </>
      ) : long && body ? (
        <div>
          <p style={previewStyle}>{body}</p>
          <button
            type="button"
            className="btn-reset"
            onClick={() => setOpenAndRemember(true)}
            style={{ color: 'var(--blue)', fontSize: 12, cursor: 'pointer', marginTop: 6 }}
          >
            Show more
          </button>
        </div>
      ) : null}
    </div>
  );
}
