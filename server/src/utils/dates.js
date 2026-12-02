// Purpose: Provide shared UTC date parsing and period-bucketing helpers for list filters and reports.
// Ghana is UTC+0, so UTC calendar days and months match local shop days without timezone drift.

export const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
export const MAX_REPORT_RANGE_MS = 366 * 24 * 60 * 60 * 1000;

/**
 * Convert an ISO date (YYYY-MM-DD) or UTC datetime string to epoch milliseconds.
 *
 * @param {string} isoString - ISO date or UTC datetime string.
 * @param {'start' | 'end'} [boundary='start'] - For date-only strings, use start or end of UTC day.
 * @returns {number} Milliseconds since Unix epoch.
 */
export function toUtcTimestamp(isoString, boundary = 'start') {
  if (DATE_ONLY_PATTERN.test(isoString)) {
    const suffix = boundary === 'end' ? 'T23:59:59.999Z' : 'T00:00:00.000Z';
    return Date.parse(`${isoString}${suffix}`);
  }
  return Date.parse(isoString);
}

/**
 * Format an epoch timestamp as a UTC calendar date string ("YYYY-MM-DD").
 *
 * @param {number} timestampMs - Milliseconds since Unix epoch.
 * @returns {string} UTC date string.
 */
export function toUtcDayString(timestampMs) {
  return new Date(timestampMs).toISOString().slice(0, 10);
}

/**
 * Format an epoch timestamp as a UTC year-month string ("YYYY-MM").
 *
 * @param {number} timestampMs - Milliseconds since Unix epoch.
 * @returns {string} UTC month string.
 */
export function toUtcMonthString(timestampMs) {
  return new Date(timestampMs).toISOString().slice(0, 7);
}

/**
 * Generate every UTC day ("YYYY-MM-DD") or month ("YYYY-MM") covering [fromMs, toMs] inclusive.
 *
 * @param {number} fromMs - Inclusive range start in epoch milliseconds.
 * @param {number} toMs - Inclusive range end in epoch milliseconds.
 * @param {'day' | 'month'} groupBy - Bucket granularity.
 * @returns {string[]} Ordered list of period labels with no gaps.
 */
export function listUtcPeriods(fromMs, toMs, groupBy) {
  const periods = [];
  const startDate = new Date(fromMs);
  const endDate = new Date(toMs);

  if (groupBy === 'month') {
    let year = startDate.getUTCFullYear();
    let month = startDate.getUTCMonth();
    const endYear = endDate.getUTCFullYear();
    const endMonth = endDate.getUTCMonth();

    // Why: Step by UTC year/month integers so varying month lengths (28/30/31 days) never skip a month.
    while (year < endYear || (year === endYear && month <= endMonth)) {
      periods.push(`${year}-${String(month + 1).padStart(2, '0')}`);
      month += 1;
      if (month === 12) {
        month = 0;
        year += 1;
      }
    }
    return periods;
  }

  let cursorMs = Date.UTC(
    startDate.getUTCFullYear(),
    startDate.getUTCMonth(),
    startDate.getUTCDate(),
  );
  const lastDayMs = Date.UTC(endDate.getUTCFullYear(), endDate.getUTCMonth(), endDate.getUTCDate());
  const oneDayMs = 24 * 60 * 60 * 1000;

  while (cursorMs <= lastDayMs) {
    periods.push(toUtcDayString(cursorMs));
    cursorMs += oneDayMs;
  }

  return periods;
}
