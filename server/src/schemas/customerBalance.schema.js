// Purpose: Define Zod 4 validation schemas for customer balance endpoints.
// Validates :customer_id params and documents the /customers/balances item shape.

import { z } from 'zod';
import {
  createBooleanQuerySchema,
  paginationQueryShape,
  searchQuerySchema,
} from './common.schema.js';

// Why: Same paging, search and active filter as every other list.
export const listCustomerBalancesQuerySchema = z.strictObject({
  q: searchQuerySchema,
  active: createBooleanQuerySchema('active'),
  ...paginationQueryShape,
});

export const customerBalanceParamSchema = z.strictObject({
  customer_id: z.uuid({ error: 'customer_id must be a valid UUID' }),
});

export const customerBalanceItemSchema = z.strictObject({
  customer_id: z.uuid(),
  name: z.string(),
  phone: z.string().nullable(),
  active: z.boolean(),
  total_credit_sales: z.number().int(),
  total_paid: z.number().int(),
  balance_owed: z.number().int(),
  credit_limit: z.number().int().nullable(),
  over_limit: z.boolean(),
});
