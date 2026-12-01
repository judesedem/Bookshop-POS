// Purpose: Define Zod 4 validation schemas for /api/v1/sales requests and the Idempotency-Key header.
// Rejects client-supplied prices, totals, bill_no, or unknown fields so the server owns all pricing.

import { z } from 'zod';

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

// Why: HTTP headers always contain standard keys (host, authorization, content-type, etc.),
// so we use z.object (not strictObject) here and validate the lowercased idempotency-key header.
export const saleIdempotencyHeaderSchema = z.object({
  'idempotency-key': z.uuid({ error: 'Idempotency-Key header must be a valid UUID' }),
});

const saleLineSchema = z.strictObject({
  product_id: z.uuid({ error: 'product_id must be a valid UUID' }),
  quantity: z
    .number({ error: 'quantity must be a number' })
    .int({ error: 'quantity must be a whole number' })
    .min(1, { error: 'quantity must be at least 1' }),
});

// Why: z.strictObject rejects client-supplied prices, unit_cost, totals, or bill_no so
// the server is the single source of truth for pricing and bill numbering.
export const createSaleSchema = z.strictObject({
  customer_id: z.uuid({ error: 'customer_id must be a valid UUID' }).optional(),
  amount_paid: z
    .number({ error: 'amount_paid must be a number' })
    .int({ error: 'amount_paid must be a whole number of pesewas' })
    .min(0, { error: 'amount_paid must be 0 or greater' })
    .optional(),
  sold_at: isoDateOrDatetimeSchema.optional(),
  lines: z
    .array(saleLineSchema, { error: 'lines must be an array of sale items' })
    .min(1, { error: 'lines must contain at least one item' }),
});

export const saleIdParamSchema = z.strictObject({
  sale_id: z.uuid({ error: 'sale_id must be a valid UUID' }),
});

export const listSalesQuerySchema = z.strictObject({
  customer_id: z.uuid({ error: 'customer_id must be a valid UUID' }).optional(),
  bill_no: z.string({ error: 'bill_no must be a string' }).trim().min(1).optional(),
  from: isoDateOrDatetimeSchema.optional(),
  to: isoDateOrDatetimeSchema.optional(),
  page: createQueryIntSchema(1, 'page'),
  limit: createQueryIntSchema(20, 'limit', 100),
});
