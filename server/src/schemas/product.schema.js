// Purpose: Define Zod 4 validation schemas for /api/v1/products endpoints.

import { z } from 'zod';

const uuidSchema = (field) => z.uuid({ error: `${field} must be a valid UUID` });

export const productIdParamSchema = z.strictObject({
  product_id: uuidSchema('product_id'),
});

export const listProductsQuerySchema = z.strictObject({
  active: z
    .enum(['true', 'false'], { error: 'active must be true or false' })
    .transform((v) => v === 'true')
    .optional(),
  level_id: uuidSchema('level_id').optional(),
  brand_id: uuidSchema('brand_id').optional(),
  supplier_id: uuidSchema('supplier_id').optional(),
  low_stock: z
    .enum(['true', 'false'], { error: 'low_stock must be true or false' })
    .transform((v) => v === 'true')
    .optional(),
});

export const createProductSchema = z.strictObject({
  name: z.string({ error: 'name is required' }).trim().min(1, { error: 'name cannot be empty' }),
  kind: z.enum(['textbook', 'stationery'], { error: 'kind must be textbook or stationery' }),
  supplier_id: uuidSchema('supplier_id'),
  brand_id: uuidSchema('brand_id').nullable().optional(),
  level_id: uuidSchema('level_id').nullable().optional(),
  selling_price: z.number().int().min(0),
  latest_cost: z.number().int().min(0).optional(),
  quantity: z.number().int().min(0).optional(),
  low_stock_level: z.number().int().min(0).optional(),
  attribute_value_ids: z.array(uuidSchema('attribute_value_id')).optional(),
});

export const updateProductSchema = z
  .strictObject({
    name: z.string().trim().min(1).optional(),
    brand_id: uuidSchema('brand_id').nullable().optional(),
    level_id: uuidSchema('level_id').nullable().optional(),
    selling_price: z.number().int().min(0).optional(),
    low_stock_level: z.number().int().min(0).optional(),
    active: z.boolean().optional(),
  })
  .refine((d) => Object.keys(d).length > 0, { error: 'At least one field must be provided' });
