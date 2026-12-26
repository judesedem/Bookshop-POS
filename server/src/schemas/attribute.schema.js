// Purpose: Define Zod 4 validation schemas for attributes and their values.

import { z } from 'zod';

const attributeIdSchema = z.uuid({ error: 'attribute_id must be a valid UUID' });
const attributeValueIdSchema = z.uuid({ error: 'attribute_value_id must be a valid UUID' });

export const attributeIdParamSchema = z.strictObject({
  attribute_id: attributeIdSchema,
});

export const attributeValueParamsSchema = z.strictObject({
  attribute_id: attributeIdSchema,
  attribute_value_id: attributeValueIdSchema,
});

export const listAttributesQuerySchema = z.strictObject({
  active: z
    .enum(['true', 'false'], { error: 'active must be true or false' })
    .transform((v) => v === 'true')
    .optional(),
});

export const createAttributeSchema = z.strictObject({
  name: z.string({ error: 'name is required' }).trim().min(1, { error: 'name cannot be empty' }),
});

export const updateAttributeSchema = z
  .strictObject({
    name: z.string().trim().min(1, { error: 'name cannot be empty' }).optional(),
    active: z.boolean({ error: 'active must be a boolean' }).optional(),
  })
  .refine((d) => Object.keys(d).length > 0, { error: 'At least one field must be provided' });

export const createAttributeValueSchema = z.strictObject({
  value: z.string({ error: 'value is required' }).trim().min(1, { error: 'value cannot be empty' }),
});

export const updateAttributeValueSchema = z
  .strictObject({
    value: z.string().trim().min(1, { error: 'value cannot be empty' }).optional(),
    active: z.boolean({ error: 'active must be a boolean' }).optional(),
  })
  .refine((d) => Object.keys(d).length > 0, { error: 'At least one field must be provided' });
