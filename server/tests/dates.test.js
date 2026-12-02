// Purpose: Unit tests for the shared UTC date helper functions in src/utils/dates.js.
// Covers date-only start/end boundaries, full ISO strings, invalid inputs, normalization, and future-date checks.

import { describe, expect, it } from 'vitest';
import {
  isNotTooFarInFuture,
  listUtcPeriods,
  MAX_FUTURE_SKEW_MS,
  normalizeToUtcIso,
  toUtcDayString,
  toUtcMonthString,
  toUtcTimestamp,
} from '../src/utils/dates.js';

describe('utils/dates', () => {
  describe('toUtcTimestamp', () => {
    it('parses a date-only string to start of UTC day by default', () => {
      const ts = toUtcTimestamp('2026-11-15');
      expect(ts).toBe(Date.parse('2026-11-15T00:00:00.000Z'));
    });

    it('parses a date-only string to end of UTC day when boundary is "end"', () => {
      const ts = toUtcTimestamp('2026-11-15', 'end');
      expect(ts).toBe(Date.parse('2026-11-15T23:59:59.999Z'));
    });

    it('parses full ISO datetime strings with Z or timezone offsets', () => {
      expect(toUtcTimestamp('2026-11-15T14:30:00.000Z')).toBe(
        Date.parse('2026-11-15T14:30:00.000Z'),
      );
      expect(toUtcTimestamp('2026-11-15T16:30:00+02:00')).toBe(
        Date.parse('2026-11-15T14:30:00.000Z'),
      );
    });

    it('returns NaN for invalid or non-string inputs', () => {
      expect(Number.isNaN(toUtcTimestamp('not-a-date'))).toBe(true);
      expect(Number.isNaN(toUtcTimestamp(''))).toBe(true);
      expect(Number.isNaN(toUtcTimestamp('2026-99-99'))).toBe(true);
      expect(Number.isNaN(toUtcTimestamp(null))).toBe(true);
      expect(Number.isNaN(toUtcTimestamp(undefined))).toBe(true);
    });
  });

  describe('normalizeToUtcIso', () => {
    it('defaults to current UTC ISO string when omitted', () => {
      const before = Date.now();
      const result = normalizeToUtcIso(undefined);
      const after = Date.now();

      const parsed = Date.parse(result);
      expect(parsed).toBeGreaterThanOrEqual(before);
      expect(parsed).toBeLessThanOrEqual(after);
    });

    it('normalizes date-only strings to UTC midnight ISO string', () => {
      expect(normalizeToUtcIso('2026-11-15')).toBe('2026-11-15T00:00:00.000Z');
    });

    it('normalizes full ISO datetime strings with offset to canonical UTC Z format', () => {
      expect(normalizeToUtcIso('2026-11-15T16:30:00+02:00')).toBe('2026-11-15T14:30:00.000Z');
    });
  });

  describe('isNotTooFarInFuture', () => {
    const fixedNow = Date.parse('2026-11-20T12:00:00.000Z');

    it('accepts past dates and the current timestamp', () => {
      expect(isNotTooFarInFuture('2020-01-01', fixedNow)).toBe(true);
      expect(isNotTooFarInFuture('2026-11-20T12:00:00.000Z', fixedNow)).toBe(true);
    });

    it('accepts timestamps up to 5 minutes ahead for clock skew', () => {
      const thirtySecondsAhead = new Date(fixedNow + 30_000).toISOString();
      const exactlyFiveMinutesAhead = new Date(fixedNow + MAX_FUTURE_SKEW_MS).toISOString();

      expect(isNotTooFarInFuture(thirtySecondsAhead, fixedNow)).toBe(true);
      expect(isNotTooFarInFuture(exactlyFiveMinutesAhead, fixedNow)).toBe(true);
    });

    it('rejects timestamps more than 5 minutes in the future or invalid strings', () => {
      const fiveMinutesAndOneMs = new Date(fixedNow + MAX_FUTURE_SKEW_MS + 1).toISOString();
      const tomorrow = '2026-11-21';

      expect(isNotTooFarInFuture(fiveMinutesAndOneMs, fixedNow)).toBe(false);
      expect(isNotTooFarInFuture(tomorrow, fixedNow)).toBe(false);
      expect(isNotTooFarInFuture('invalid-date', fixedNow)).toBe(false);
    });
  });

  describe('period formatting helpers', () => {
    it('formats UTC day and month strings and lists contiguous periods', () => {
      const start = toUtcTimestamp('2026-11-29', 'start');
      const end = toUtcTimestamp('2026-12-01', 'end');

      expect(toUtcDayString(start)).toBe('2026-11-29');
      expect(toUtcMonthString(start)).toBe('2026-11');
      expect(listUtcPeriods(start, end, 'day')).toEqual(['2026-11-29', '2026-11-30', '2026-12-01']);
      expect(listUtcPeriods(start, end, 'month')).toEqual(['2026-11', '2026-12']);
    });
  });
});
