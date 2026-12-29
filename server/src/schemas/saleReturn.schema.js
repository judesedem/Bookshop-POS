// Purpose: Define Zod 4 validation schemas for /api/v1/sale-returns requests.
// Rejects client-supplied prices or refund amounts so the server always uses the original sale_item price.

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

// Why: z.strictObject rejects client-sent prices or refund totals so refunds always use
// the original sale_item.unit_price snapshot stored on the server.
export const createSaleReturnSchema = z.strictObject({
  sale_id: z.uuid({ error: 'sale_id must be a valid UUID' }),
  product_id: z.uuid({ error: 'product_id must be a valid UUID' }),
  quantity: z
    .number({ error: 'quantity must be a number' })
    .int({ error: 'quantity must be a whole number' })
    .min(1, { error: 'quantity must be at least 1' })
    .max(MAX_QUANTITY, { error: `quantity must be at most ${MAX_QUANTITY}` }),
  reason: z
    .string({ error: 'reason is required' })
    .trim()
    .min(1, { error: 'reason is required' })
    .max(250, { error: 'reason must be at most 250 characters' }),
  returned_at: pastOrPresentIsoDateSchema.optional(),
});

export const saleReturnIdParamSchema = z.strictObject({
  return_id: z.uuid({ error: 'return_id must be a valid UUID' }),
});

export const listSaleReturnsQuerySchema = z.strictObject({
  sale_id: z.uuid({ error: 'sale_id must be a valid UUID' }).optional(),
  customer_id: z.uuid({ error: 'customer_id must be a valid UUID' }).optional(),
  product_id: z.uuid({ error: 'product_id must be a valid UUID' }).optional(),
  from: isoDateOrDatetimeSchema.optional(),
  to: isoDateOrDatetimeSchema.optional(),
  page: createQueryIntSchema(1, 'page'),
  limit: createQueryIntSchema(20, 'limit', 100),
});
