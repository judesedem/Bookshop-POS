// Purpose: Define Zod 4 validation schemas for all /api/v1/products requests.
// Covers create, update, search filters for the Point of Sale picker, and the exact barcode lookup.

import { z } from 'zod';
import {
  createBooleanQuerySchema,
  createTextSchema,
  paginationQueryShape,
  searchQuerySchema,
} from './common.schema.js';
import { MAX_MONEY_PESEWAS, MAX_QUANTITY } from './limits.schema.js';

export const PRODUCT_TYPES = Object.freeze(['book', 'stationery']);

// Why: EAN-13, UPC-A, ISBN and Code 128 labels printed in the shop use letters, digits and dashes.
// Scanners and copy-paste sometimes add spaces, so spaces are removed before checking.
const BARCODE_PATTERN = /^[A-Za-z0-9-]{1,64}$/;

export const barcodeSchema = z
  .string({ error: 'barcode must be a string' })
  .transform((value) => value.normalize('NFKC').replace(/\s+/g, ''))
  .pipe(
    z.string().regex(BARCODE_PATTERN, {
      error: 'barcode must be 1 to 64 letters, digits or dashes',
    }),
  );

const productTypeSchema = z.enum(PRODUCT_TYPES, { error: 'type must be "book" or "stationery"' });

const sellingPriceSchema = z
  .number({ error: 'selling_price must be a whole number of pesewas' })
  .int({ error: 'selling_price must be a whole number of pesewas' })
  .min(0, { error: 'selling_price must not be negative' })
  .max(MAX_MONEY_PESEWAS, {
    error: `selling_price must be at most ${MAX_MONEY_PESEWAS} pesewas`,
  });

const lowStockLevelSchema = z
  .number({ error: 'low_stock_level must be a whole number' })
  .int({ error: 'low_stock_level must be a whole number' })
  .min(0, { error: 'low_stock_level must not be negative' })
  .max(MAX_QUANTITY, { error: `low_stock_level must be at most ${MAX_QUANTITY}` });

// Why: A product has at most one value per attribute; the service checks that, and here we stop
// the same value being listed twice and keep the list short enough to check cheaply.
const valueIdsSchema = z
  .array(z.uuid({ error: 'value_ids must contain valid UUIDs' }), {
    error: 'value_ids must be an array of UUIDs',
  })
  .max(20, { error: 'value_ids must contain at most 20 items' })
  .refine((ids) => new Set(ids).size === ids.length, {
    error: 'value_ids must not contain the same value twice',
  });

const productNameSchema = createTextSchema('name', 150);
const optionalUuid = (field) => z.uuid({ error: `${field} must be a valid UUID` }).nullable();

// Why: quantity and latest_cost are not accepted here. Stock only changes through deliveries,
// sales, returns and adjustments, so every unit on the shelf has a record explaining it.
export const createProductSchema = z.strictObject({
  type: productTypeSchema,
  name: productNameSchema,
  barcode: barcodeSchema.optional(),
  level_id: optionalUuid('level_id').optional(),
  brand_id: optionalUuid('brand_id').optional(),
  supplier_id: z.uuid({ error: 'supplier_id must be a valid UUID' }),
  selling_price: sellingPriceSchema,
  low_stock_level: lowStockLevelSchema.optional().default(0),
  value_ids: valueIdsSchema.optional().default([]),
});

// Why: type and supplier_id are fixed after creation. Supplier debt for supplier returns is
// worked out through product.supplier_id, so moving a product would move its past credits too.
export const updateProductSchema = z
  .strictObject({
    name: productNameSchema.optional(),
    barcode: barcodeSchema.nullable().optional(),
    level_id: optionalUuid('level_id').optional(),
    brand_id: optionalUuid('brand_id').optional(),
    selling_price: sellingPriceSchema.optional(),
    low_stock_level: lowStockLevelSchema.optional(),
    value_ids: valueIdsSchema.optional(),
    active: z.boolean({ error: 'active must be a boolean' }).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    error: 'At least one field must be provided',
  });

export const productIdParamSchema = z.strictObject({
  id: z.uuid({ error: 'id must be a valid UUID' }),
});

export const productBarcodeParamSchema = z.strictObject({
  barcode: barcodeSchema,
});

export const listProductsQuerySchema = z.strictObject({
  q: searchQuerySchema,
  barcode: barcodeSchema.optional(),
  type: productTypeSchema.optional(),
  level_id: z.uuid({ error: 'level_id must be a valid UUID' }).optional(),
  brand_id: z.uuid({ error: 'brand_id must be a valid UUID' }).optional(),
  supplier_id: z.uuid({ error: 'supplier_id must be a valid UUID' }).optional(),
  active: createBooleanQuerySchema('active'),
  low_stock: createBooleanQuerySchema('low_stock'),
  ...paginationQueryShape,
});
