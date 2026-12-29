// Purpose: Define Zod 4 validation schemas for /api/v1/stock-adjustments requests.
// Enforces signed non-zero integer quantity, strict reason enum from docs/data-model.md, and strict objects.

import { z } from 'zod';
import { isoDateOrDatetimeSchema, pastOrPresentIsoDateSchema } from './date.schema.js';
import { MAX_QUANTITY } from './limits.schema.js';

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

// Why: z.strictObject rejects client-sent unit_cost or unknown fields so unit_cost is always
// snapshotted from product.latest_cost on the server.
export const createStockAdjustmentSchema = z.strictObject({
  product_id: z.uuid({ error: 'product_id must be a valid UUID' }),
  quantity: z
    .number({ error: 'quantity must be a number' })
    .int({ error: 'quantity must be a whole number' })
    .min(-MAX_QUANTITY, { error: `quantity must be at least -${MAX_QUANTITY}` })
    .max(MAX_QUANTITY, { error: `quantity must be at most ${MAX_QUANTITY}` })
    .refine((value) => value !== 0, { error: 'quantity must not be 0' }),
  reason: z.enum(['damaged', 'lost', 'stocktake'], {
    error: 'reason must be damaged, lost, or stocktake',
  }),
  adjusted_at: pastOrPresentIsoDateSchema.optional(),
});

export const stockAdjustmentIdParamSchema = z.strictObject({
  adjustment_id: z.uuid({ error: 'adjustment_id must be a valid UUID' }),
});

export const listStockAdjustmentsQuerySchema = z.strictObject({
  product_id: z.uuid({ error: 'product_id must be a valid UUID' }).optional(),
  from: isoDateOrDatetimeSchema.optional(),
  to: isoDateOrDatetimeSchema.optional(),
  page: createQueryIntSchema(1, 'page'),
  limit: createQueryIntSchema(20, 'limit', 100),
});
