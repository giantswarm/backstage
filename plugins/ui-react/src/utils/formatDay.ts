/**
 * Day labels for the per-day charts' axes and tooltips, and the data-start
 * notes.
 *
 * Every chart that plots days labels the same day the same way: the
 * agent-platform Usage charts, muster's tool-call chart (the Usage screen's
 * Connectors section, a connector's Usage tab) and a workflow's runs per day.
 * Every day here is a UTC calendar
 * day, matching the `YYYY-MM-DD` keys the usage reducers produce and the
 * buckets muster-backend aligns to UTC midnight.
 */

/** A `YYYY-MM-DD` day in the browser's locale, or the input if it is not one. */
function formatDay(day: string, options: Intl.DateTimeFormatOptions): string {
  const at = Date.parse(`${day}T00:00:00Z`);
  if (Number.isNaN(at)) {
    return day;
  }
  return new Date(at).toLocaleDateString(undefined, {
    ...options,
    timeZone: 'UTC',
  });
}

/** `2026-09-04` as `4 Sep`, for an axis tick. */
export function formatDayTick(day: string): string {
  return formatDay(day, { day: 'numeric', month: 'short' });
}

/** `2026-09-04` as `Fri, 4 Sep 2026` for the tooltip heading. */
export function formatDayTooltip(day: string): string {
  return formatDay(day, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/** `2026-09-04` as `4 Sep 2026`, for a day named in prose. */
export function formatDayWithYear(day: string): string {
  return formatDay(day, { day: 'numeric', month: 'short', year: 'numeric' });
}
