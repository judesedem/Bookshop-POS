// Purpose: Define Zod 4 validation schemas for /api/v1/attributes and their values.
// Attributes ("cover", "length") and values ("thick", "30 cm") are pick lists, so spelling stays the same.

import { z } from 'zod';
import {
  createBooleanQuerySchema,
  createTextSchema,
  paginationQueryShape,
  searchQuerySchema,
} from './common.schema.js';

const attributeNameSchema = createTextSchema('name', 50);
const attributeValueSchema = createTextSchema('value', 50);

export const createAttributeSchema = z.strictObject({
  name: attributeNameSchema,
});

export const updateAttributeSchema = z
  .strictObject({
    name: attributeNameSchema.optional(),
    active: z.boolean({ error: 'active must be a boolean' }).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    error: 'At least one field (name or active) must be provided',
  });

export const createAttributeValueSchema = z.strictObject({
  value: attributeValueSchema,
});

export const updateAttributeValueSchema = z
  .strictObject({
    value: attributeValueSchema.optional(),
    active: z.boolean({ error: 'active must be a boolean' }).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    error: 'At least one field (value or active) must be provided',
  });

export const attributeIdParamSchema = z.strictObject({
  id: z.uuid({ error: 'id must be a valid UUID' }),
});

export const attributeValueParamSchema = z.strictObject({
  id: z.uuid({ error: 'id must be a valid UUID' }),
  value_id: z.uuid({ error: 'value_id must be a valid UUID' }),
});

export const listAttributesQuerySchema = z.strictObject({
  q: searchQuerySchema,
  active: createBooleanQuerySchema('active'),
  ...paginationQueryShape,
});
