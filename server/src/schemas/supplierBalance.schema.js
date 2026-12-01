// Purpose: Define Zod 4 validation schemas for supplier balance endpoints.
// Validates :supplier_id params and documents the /suppliers/balances item shape (including active).

import { z } from 'zod';

export const supplierBalanceParamSchema = z.strictObject({
  supplier_id: z.uuid({ error: 'supplier_id must be a valid UUID' }),
});

export const supplierBalanceItemSchema = z.strictObject({
  supplier_id: z.uuid(),
  active: z.boolean(),
  total_delivered: z.number().int(),
  total_paid: z.number().int(),
  total_returned: z.number().int(),
  balance_owed: z.number().int(),
});
