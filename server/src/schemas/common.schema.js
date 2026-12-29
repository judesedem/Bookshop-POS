// Purpose: Shared Zod 4 building blocks for master-data resources (names, phones, query paging and filters).
// New resources reuse these so validation rules and error messages stay identical everywhere.

import { z } from 'zod';
import { cleanText } from '../utils/text.js';

// Why: Ghana numbers are typed as "024 123 4567", "0241234567" or "+233 24 123 4567". Allow
// digits, spaces, dashes and one leading plus; the length bound keeps the regex linear and simple.
const PHONE_PATTERN = /^\+?[0-9][0-9 -]{5,18}[0-9]$/;

/**
 * Build a required, cleaned text schema (NFKC, single spaces, trimmed) with a length limit.
 *
 * @param {string} fieldName - Field name used in error messages.
 * @param {number} [maxLength=100] - Maximum length after cleaning.
 * @returns {import('zod').ZodType<string>} Zod 4 schema producing cleaned text.
 */
export function createTextSchema(fieldName, maxLength = 100) {
  return z
    .string({ error: `${fieldName} must be a string` })
    .transform(cleanText)
    .pipe(
      z
        .string()
        .min(1, { error: `${fieldName} is required` })
        .max(maxLength, { error: `${fieldName} must be at most ${maxLength} characters` }),
    );
}

// Why: null is accepted on PATCH so the shopkeeper can remove a phone number that was saved by mistake.
export const phoneSchema = z
  .string({ error: 'phone must be a string' })
  .transform(cleanText)
  .pipe(
    z.string().regex(PHONE_PATTERN, {
      error: 'phone must be 7 to 20 digits, spaces or dashes, with an optional leading +',
    }),
  );

/**
 * Parse a query-string integer with a default value and optional upper bound.
 *
 * @param {number} defaultValue - Value used when the query param is omitted.
 * @param {string} fieldName - Query param name for error messages.
 * @param {number | null} [maxValue=null] - Optional hard maximum.
 * @returns {import('zod').ZodType} Zod 4 schema for the query param.
 */
export function createQueryIntSchema(defaultValue, fieldName, maxValue = null) {
  let numSchema = z
    .number({ error: `${fieldName} must be a whole number` })
    .int({ error: `${fieldName} must be a whole number` })
    .min(1, { error: `${fieldName} must be at least 1` });

  if (maxValue !== null) {
    numSchema = numSchema.max(maxValue, { error: `${fieldName} must be at most ${maxValue}` });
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
 * Parse an optional "true" / "false" query parameter into a boolean.
 *
 * @param {string} fieldName - Query param name for error messages.
 * @returns {import('zod').ZodType} Zod 4 schema producing true, false, or undefined.
 */
export function createBooleanQuerySchema(fieldName) {
  return z
    .enum(['true', 'false'], { error: `${fieldName} must be true or false` })
    .transform((value) => value === 'true')
    .optional();
}

// Why: Every master-data list uses the same paging (default 20, max 100) as the transaction lists.
export const paginationQueryShape = {
  page: createQueryIntSchema(1, 'page'),
  limit: createQueryIntSchema(20, 'limit', 100),
};

export const searchQuerySchema = z
  .string({ error: 'q must be a string' })
  .transform(cleanText)
  .pipe(
    z
      .string()
      .min(1, { error: 'q must not be empty' })
      .max(100, { error: 'q must be at most 100 characters' }),
  )
  .optional();
