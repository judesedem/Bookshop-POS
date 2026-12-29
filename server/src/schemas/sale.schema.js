// Purpose: Define Zod 4 validation schemas for /api/v1/sales requests and the Idempotency-Key header.
// Rejects client-supplied prices, totals, bill_no, or unknown fields so the server owns all pricing.

import { z } from 'zod';
import { isoDateOrDatetimeSchema, pastOrPresentIsoDateSchema } from './date.schema.js';
import { idempotencyHeaderSchema } from './idempotency.schema.js';
import { MAX_LINES, MAX_MONEY_PESEWAS, MAX_QUANTITY } from './limits.schema.js';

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

// Why: Sales use the same shared Idempotency-Key header schema as every other money write.
export const saleIdempotencyHeaderSchema = idempotencyHeaderSchema;

const saleLineSchema = z.strictObject({
  product_id: z.uuid({ error: 'product_id must be a valid UUID' }),
  quantity: z
    .number({ error: 'quantity must be a number' })
    .int({ error: 'quantity must be a whole number' })
    .min(1, { error: 'quantity must be at least 1' })
    .max(MAX_QUANTITY, { error: `quantity must be at most ${MAX_QUANTITY}` }),
});

// Why: z.strictObject rejects client-supplied prices, unit_cost, totals, or bill_no so
// the server is the single source of truth for pricing and bill numbering.
export const createSaleSchema = z.strictObject({
  customer_id: z.uuid({ error: 'customer_id must be a valid UUID' }).optional(),
  amount_paid: z
    .number({ error: 'amount_paid must be a number' })
    .int({ error: 'amount_paid must be a whole number of pesewas' })
    .min(0, { error: 'amount_paid must be 0 or greater' })
    .max(MAX_MONEY_PESEWAS, { error: `amount_paid must be at most ${MAX_MONEY_PESEWAS} pesewas` })
    .optional(),
  sold_at: pastOrPresentIsoDateSchema.optional(),
  // Why: Rule 6. A credit sale that would take the customer over credit_limit is refused (409
  // CREDIT_LIMIT_EXCEEDED) unless the shopkeeper has seen the warning and confirmed it.
  confirm_credit_limit: z.boolean({ error: 'confirm_credit_limit must be a boolean' }).optional(),
  lines: z
    .array(saleLineSchema, { error: 'lines must be an array of sale items' })
    .min(1, { error: 'lines must contain at least one item' })
    .max(MAX_LINES, { error: `lines must contain at most ${MAX_LINES} items` }),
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

// Why: A preview takes exactly the body POST /sales takes, so the front end can send the same cart.
export const previewSaleSchema = createSaleSchema;

// Why: The body is optional so a plain "void this sale" button needs no form. The reason is shown
// in the returns list and on the void record.
export const voidSaleSchema = z
  .strictObject({
    reason: z
      .string({ error: 'reason must be a string' })
      .trim()
      .min(1, { error: 'reason must not be empty' })
      .max(200, { error: 'reason must be at most 200 characters' })
      .optional(),
  })
  .optional()
  .default({});
