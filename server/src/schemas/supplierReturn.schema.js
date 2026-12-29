// Purpose: Define Zod 4 validation schemas for /api/v1/supplier-returns requests.
// Follows docs/data-model.md single-product supplier_return fields with strict validation.

import { z } from 'zod';
import { isoDateOrDatetimeSchema, pastOrPresentIsoDateSchema } from './date.schema.js';
import { MAX_MONEY_PESEWAS, MAX_QUANTITY } from './limits.schema.js';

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

// Why: Per docs/data-model.md, a supplier_return references one product (whose supplier_id
// identifies the supplier), quantity, unit_cost credit, optional reason, and returned_at date.
export const createSupplierReturnSchema = z.strictObject({
  product_id: z.uuid({ error: 'product_id must be a valid UUID' }),
  quantity: z
    .number({ error: 'quantity must be a number' })
    .int({ error: 'quantity must be a whole number' })
    .min(1, { error: 'quantity must be at least 1' })
    .max(MAX_QUANTITY, { error: `quantity must be at most ${MAX_QUANTITY}` }),
  unit_cost: z
    .number({ error: 'unit_cost must be a number' })
    .int({ error: 'unit_cost must be a whole number of pesewas' })
    .min(0, { error: 'unit_cost must be 0 or greater' })
    .max(MAX_MONEY_PESEWAS, { error: `unit_cost must be at most ${MAX_MONEY_PESEWAS} pesewas` }),
  reason: z
    .string({ error: 'reason must be a string' })
    .trim()
    .max(250, { error: 'reason must be at most 250 characters' })
    .optional(),
  returned_at: pastOrPresentIsoDateSchema.optional(),
});

export const supplierReturnIdParamSchema = z.strictObject({
  return_id: z.uuid({ error: 'return_id must be a valid UUID' }),
});

export const listSupplierReturnsQuerySchema = z.strictObject({
  supplier_id: z.uuid({ error: 'supplier_id must be a valid UUID' }).optional(),
  from: isoDateOrDatetimeSchema.optional(),
  to: isoDateOrDatetimeSchema.optional(),
  page: createQueryIntSchema(1, 'page'),
  limit: createQueryIntSchema(20, 'limit', 100),
});
