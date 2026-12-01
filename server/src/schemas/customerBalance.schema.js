// Purpose: Define Zod 4 validation schemas for customer balance endpoints.
// Validates :customer_id params and documents the /customers/balances item shape.

import { z } from 'zod';

export const customerBalanceParamSchema = z.strictObject({
  customer_id: z.uuid({ error: 'customer_id must be a valid UUID' }),
});

export const customerBalanceItemSchema = z.strictObject({
  customer_id: z.uuid(),
  active: z.boolean(),
  total_credit_sales: z.number().int(),
  total_paid: z.number().int(),
  balance_owed: z.number().int(),
  credit_limit: z.number().int().nullable(),
  over_limit: z.boolean(),
});
