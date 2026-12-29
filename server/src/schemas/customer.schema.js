// Purpose: Define Zod 4 validation schemas for all /api/v1/customers requests.
// Keeps input rules (customer type, credit limit, phone format, paging, filters) out of services.

import { z } from 'zod';
import {
  createBooleanQuerySchema,
  createTextSchema,
  paginationQueryShape,
  phoneSchema,
  searchQuerySchema,
} from './common.schema.js';
import { MAX_MONEY_PESEWAS } from './limits.schema.js';

export const CUSTOMER_TYPES = Object.freeze(['customer', 'bookseller']);

const customerTypeSchema = z.enum(CUSTOMER_TYPES, {
  error: 'type must be "customer" or "bookseller"',
});

// Why: null means "no limit". A limit of 0 is allowed and means every credit sale gets a warning.
const creditLimitSchema = z
  .number({ error: 'credit_limit must be a whole number of pesewas' })
  .int({ error: 'credit_limit must be a whole number of pesewas' })
  .min(0, { error: 'credit_limit must not be negative' })
  .max(MAX_MONEY_PESEWAS, {
    error: `credit_limit must be at most ${MAX_MONEY_PESEWAS} pesewas`,
  })
  .nullable();

const customerNameSchema = createTextSchema('name');

export const createCustomerSchema = z.strictObject({
  name: customerNameSchema,
  phone: phoneSchema.optional(),
  type: customerTypeSchema.optional().default('customer'),
  credit_limit: creditLimitSchema.optional().default(null),
});

export const updateCustomerSchema = z
  .strictObject({
    name: customerNameSchema.optional(),
    phone: phoneSchema.nullable().optional(),
    type: customerTypeSchema.optional(),
    credit_limit: creditLimitSchema.optional(),
    active: z.boolean({ error: 'active must be a boolean' }).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    error: 'At least one field (name, phone, type, credit_limit or active) must be provided',
  });

export const customerIdParamSchema = z.strictObject({
  id: z.uuid({ error: 'id must be a valid UUID' }),
});

export const listCustomersQuerySchema = z.strictObject({
  q: searchQuerySchema,
  type: customerTypeSchema.optional(),
  active: createBooleanQuerySchema('active'),
  ...paginationQueryShape,
});
