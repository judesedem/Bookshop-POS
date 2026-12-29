// Purpose: Define Zod 4 validation schemas for all /api/v1/deliveries requests.
// Enforces integer pesewas, positive integer quantities, ISO UTC dates, and strict object shapes.

import { z } from 'zod';
import { isoDateOrDatetimeSchema, pastOrPresentIsoDateSchema } from './date.schema.js';
import { MAX_LINES, MAX_MONEY_PESEWAS, MAX_QUANTITY } from './limits.schema.js';

const deliveryLineSchema = z.strictObject({
  product_id: z.uuid({ error: 'product_id must be a valid UUID' }),
  quantity: z
    .number({ error: 'quantity must be a number' })
    .int({ error: 'quantity must be a whole number' })
    .min(1, { error: 'quantity must be at least 1' })
    .max(MAX_QUANTITY, { error: `quantity must be at most ${MAX_QUANTITY}` }),
  // Why: Money is stored as integer pesewas and free promotional stock (0 pesewas) is allowed,
  // while negative or fractional pesewas are rejected.
  unit_cost: z
    .number({ error: 'unit_cost must be a number' })
    .int({ error: 'unit_cost must be a whole number of pesewas' })
    .min(0, { error: 'unit_cost must be 0 or greater' })
    .max(MAX_MONEY_PESEWAS, { error: `unit_cost must be at most ${MAX_MONEY_PESEWAS} pesewas` }),
});

// Why: z.strictObject rejects unknown fields (such as a client-supplied total) so totals are
// always calculated safely on the server.
export const createDeliverySchema = z.strictObject({
  supplier_id: z.uuid({ error: 'supplier_id must be a valid UUID' }),
  delivered_at: pastOrPresentIsoDateSchema.optional(),
  lines: z
    .array(deliveryLineSchema, { error: 'lines must be an array of delivery items' })
    .min(1, { error: 'lines must contain at least one item' })
    .max(MAX_LINES, { error: `lines must contain at most ${MAX_LINES} items` }),
});

export const deliveryIdParamSchema = z.strictObject({
  delivery_id: z.uuid({ error: 'delivery_id must be a valid UUID' }),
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

export const listDeliveriesQuerySchema = z.strictObject({
  supplier_id: z.uuid({ error: 'supplier_id must be a valid UUID' }).optional(),
  from: isoDateOrDatetimeSchema.optional(),
  to: isoDateOrDatetimeSchema.optional(),
  page: createQueryIntSchema(1, 'page'),
  // Why: Cap limit at 100 so a single list request cannot return an unbounded payload.
  limit: createQueryIntSchema(20, 'limit', 100),
});
