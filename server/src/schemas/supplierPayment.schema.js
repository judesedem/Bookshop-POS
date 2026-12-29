// Purpose: Define Zod 4 validation schemas for /api/v1/supplier-payments requests.
// Enforces positive integer pesewas for amount, ISO UTC dates, and strict object shapes.

import { z } from 'zod';
import { isoDateOrDatetimeSchema, pastOrPresentIsoDateSchema } from './date.schema.js';
import { MAX_MONEY_PESEWAS } from './limits.schema.js';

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

// Why: z.strictObject rejects unknown fields (like a client-supplied balance) so only
// valid data-model fields enter the service layer.
export const createSupplierPaymentSchema = z.strictObject({
  supplier_id: z.uuid({ error: 'supplier_id must be a valid UUID' }),
  amount: z
    .number({ error: 'amount must be a number' })
    .int({ error: 'amount must be a whole number of pesewas' })
    .min(1, { error: 'amount must be at least 1 pesewa' })
    .max(MAX_MONEY_PESEWAS, { error: `amount must be at most ${MAX_MONEY_PESEWAS} pesewas` }),
  paid_at: pastOrPresentIsoDateSchema.optional(),
  note: z
    .string({ error: 'note must be a string' })
    .trim()
    .max(250, { error: 'note must be at most 250 characters' })
    .optional(),
});

export const supplierPaymentIdParamSchema = z.strictObject({
  payment_id: z.uuid({ error: 'payment_id must be a valid UUID' }),
});

export const listSupplierPaymentsQuerySchema = z.strictObject({
  supplier_id: z.uuid({ error: 'supplier_id must be a valid UUID' }).optional(),
  from: isoDateOrDatetimeSchema.optional(),
  to: isoDateOrDatetimeSchema.optional(),
  page: createQueryIntSchema(1, 'page'),
  limit: createQueryIntSchema(20, 'limit', 100),
});
