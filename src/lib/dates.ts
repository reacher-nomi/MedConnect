/**
 * Date formatting for clinical contexts.
 *
 * Two rules that matter here more than in a typical app:
 *
 * 1. Never show a bare relative time for something a person has to act on.
 *    "in 3 days" is friendly but useless for an appointment — you cannot put
 *    it in a calendar or tell a family member. Show the real date, and use
 *    relative time only as supporting context.
 *
 * 2. Use the user's locale, not a hardcoded one. A German patient reading
 *    "07/03" will parse it as 7 March; an American as 3 July. For a date that
 *    determines when someone shows up for treatment, that is not cosmetic.
 */

const RELATIVE_THRESHOLD_DAYS = 7;

export function parseDate(value?: string | null): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** "Mon 3 Mar, 14:30" — the full, unambiguous form. */
export function formatDateTime(value?: string | null): string | null {
  const d = parseDate(value);
  if (!d) return null;
  return d.toLocaleString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDate(value?: string | null): string | null {
  const d = parseDate(value);
  if (!d) return null;
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * "Tomorrow", "in 4 days", "3 weeks ago".
 * Returns null beyond the threshold so callers fall back to an absolute date.
 */
export function relativeDay(value?: string | null): string | null {
  const d = parseDate(value);
  if (!d) return null;

  const startOfDay = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate());
  const days = Math.round(
    (startOfDay(d).getTime() - startOfDay(new Date()).getTime()) / 86_400_000,
  );

  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days === -1) return 'Yesterday';
  if (Math.abs(days) > RELATIVE_THRESHOLD_DAYS) return null;

  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  return rtf.format(days, 'day');
}

export function isUpcoming(value?: string | null): boolean {
  const d = parseDate(value);
  return d !== null && d.getTime() >= Date.now();
}

/** Correct plural without pulling in an i18n library for one string. */
export function pluralise(count: number, singular: string, plural?: string): string {
  return `${count} ${count === 1 ? singular : plural ?? `${singular}s`}`;
}
