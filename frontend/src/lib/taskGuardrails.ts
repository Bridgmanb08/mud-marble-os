// Mirrors api/app/task_guard.py. Tasks, including contract and photo-update
// reminders, are all schedule_items. There is no separate reminder type.
// Keep these patterns in step with the Python module.

const CONTRACT_REMINDER =
  /photo[\s-]*updates?|update[\s-]*photos|photos?[\s-]*reminders?|contract(?:ual)?[\s-]*reminders?|compliance[\s-]*reminders?|recurring[\s-]*(?:compliance[\s-]*)?reminders?/i;

const FUTURE_REMINDER = /\breminders?\b|\brecurring\b|photo[\s-]*updates?|update[\s-]*photos/i;

export const BULK_REMINDER_REASON =
  'Contract and scheduled reminders have to be checked off one at a time — a missed photo update or compliance reminder can carry a penalty.';

export function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

export function localDateInputValue(d = new Date()): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export function isBulkProtectedReminder(
  task: { title: string; notes?: string | null; scheduled_end?: string | null },
  today = todayUtc()
): boolean {
  const text = `${task.title || ''} ${task.notes || ''}`;
  if (CONTRACT_REMINDER.test(text)) return true;
  const due = (task.scheduled_end || '').slice(0, 10);
  return Boolean(due && due > today && FUTURE_REMINDER.test(text));
}
