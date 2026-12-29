// Purpose: Define Zod 4 validation schemas for all /api/v1/suppliers requests.
// Keeps input rules (lengths, phone format, paging, filters) out of controllers and services.

import { z } from 'zod';
import {
  createBooleanQuerySchema,
  createTextSchema,
  paginationQueryShape,
  phoneSchema,
  searchQuerySchema,
} from './common.schema.js';

const supplierNameSchema = createTextSchema('name');

// Why: z.strictObject rejects unknown fields, so a typo such as "phon" fails with 400 instead of
// being silently dropped.
export const createSupplierSchema = z.strictObject({
  name: supplierNameSchema,
  phone: phoneSchema.optional(),
});

export const updateSupplierSchema = z
  .strictObject({
    name: supplierNameSchema.optional(),
    // Why: null removes a phone number that was saved by mistake.
    phone: phoneSchema.nullable().optional(),
    active: z.boolean({ error: 'active must be a boolean' }).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    error: 'At least one field (name, phone or active) must be provided',
  });

export const supplierIdParamSchema = z.strictObject({
  id: z.uuid({ error: 'id must be a valid UUID' }),
});

export const listSuppliersQuerySchema = z.strictObject({
  q: searchQuerySchema,
  active: createBooleanQuerySchema('active'),
  ...paginationQueryShape,
});
