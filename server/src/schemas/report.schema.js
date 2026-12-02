// Purpose: Define strict Zod 4 query schemas for all read-only /api/v1/reports endpoints.
// Enforces required date ranges, <= 366-day windows, pagination caps, and rejects unknown params.

import { z } from 'zod';
import { MAX_REPORT_RANGE_MS, toUtcTimestamp } from '../utils/dates.js';

const isoDateOrDatetimeSchema = z.union([z.iso.datetime(), z.iso.date()], {
  error: 'must be a valid ISO date (YYYY-MM-DD) or UTC datetime string',
});

/**
 * Parse a query-string integer with a default value and optional upper bound.
 *
 * @param {number} defaultValue - Value used when the query param is omitted.
 * @param {string} fieldName - Query param name for error messages.
 * @param {number | null} [maxValue=null] - Optional hard maximum.
 * @returns {import('zod').ZodType} Zod 4 schema for the query param.
 */
function createQueryIntSchema(defaultValue, fieldName, maxValue = null) {
  let numSchema = z
    .number({ error: `${fieldName} must be a whole number` })
    .int({ error: `${fieldName} must be a whole number` })
    .min(1, { error: `${fieldName} must be at least 1` });

  if (maxValue !== null) {
    numSchema = numSchema.max(maxValue, {
      error: `${fieldName} must be at most ${maxValue}`,
    });
  }

  return z
    .string()
    .regex(/^\d+$/, { error: `${fieldName} must be a positive integer` })
    .transform((value) => Number(value))
    .pipe(numSchema)
    .optional()
    .default(defaultValue);
}

/**
 * Attach shared date-range validation (from <= to and span <= 366 days) to a Zod object schema.
 *
 * @param {import('zod').ZodObject} schema - Schema containing required from and to strings.
 * @returns {import('zod').ZodType} Schema with date-range checks.
 */
function withValidatedDateRange(schema) {
  return schema
    .refine((data) => toUtcTimestamp(data.from, 'start') <= toUtcTimestamp(data.to, 'end'), {
      error: 'from must be on or before to',
    })
    .refine(
      (data) =>
        toUtcTimestamp(data.to, 'end') - toUtcTimestamp(data.from, 'start') <= MAX_REPORT_RANGE_MS,
      {
        error: 'date range must not exceed 366 days',
      },
    );
}

export const salesSummaryQuerySchema = withValidatedDateRange(
  z.strictObject({
    from: isoDateOrDatetimeSchema,
    to: isoDateOrDatetimeSchema,
    group_by: z
      .enum(['day', 'month'], { error: 'group_by must be day or month' })
      .optional()
      .default('day'),
  }),
);

export const topProductsQuerySchema = withValidatedDateRange(
  z.strictObject({
    from: isoDateOrDatetimeSchema,
    to: isoDateOrDatetimeSchema,
    limit: createQueryIntSchema(10, 'limit', 100),
    sort_by: z
      .enum(['quantity', 'revenue', 'profit'], {
        error: 'sort_by must be quantity, revenue, or profit',
      })
      .optional()
      .default('quantity'),
  }),
);

export const lowStockQuerySchema = z.strictObject({
  page: createQueryIntSchema(1, 'page'),
  limit: createQueryIntSchema(20, 'limit', 100),
});

// Why: Reject unknown query parameters on parameter-free report endpoints too.
export const emptyReportQuerySchema = z.strictObject({});
