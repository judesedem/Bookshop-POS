// Purpose: Define Zod 4 validation schemas for all /api/v1/brands requests.
// Keeps input rules (types, lengths, UUIDs, allowed query flags) out of controllers and services.

import { z } from 'zod';

// Why: Reuse the same name rules for both create and update so length and trimming
// always stay in sync.
const brandNameSchema = z
  .string({ error: 'name must be a string' })
  .trim()
  .min(1, { error: 'name is required' })
  .max(100, { error: 'name must be at most 100 characters' });

// Why: z.strictObject (Zod 4) rejects unexpected extra fields so typos or invented
// properties fail fast with a clear 400 error instead of being silently ignored.
export const createBrandSchema = z.strictObject({
  name: brandNameSchema,
});

export const updateBrandSchema = z
  .strictObject({
    name: brandNameSchema.optional(),
    active: z.boolean({ error: 'active must be a boolean' }).optional(),
  })
  .refine((data) => data.name !== undefined || data.active !== undefined, {
    // Why: An empty PATCH {} does nothing and usually signals a client bug.
    error: 'At least one field (name or active) must be provided',
  });

export const brandIdParamSchema = z.strictObject({
  id: z.uuid({ error: 'id must be a valid UUID' }),
});

export const listBrandsQuerySchema = z.strictObject({
  active: z
    .enum(['true', 'false'], { error: 'active must be true or false' })
    // Why: Query strings are always text in URLs; converting to a real boolean here
    // keeps the service layer clean.
    .transform((value) => value === 'true')
    .optional(),
});
