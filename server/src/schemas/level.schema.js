// Purpose: Define Zod 4 validation schemas for /api/v1/levels endpoints.
// Mirrors brand.schema.js so request validation stays strict and consistent.

import { z } from 'zod';

const levelIdSchema = z.uuid({ error: 'level_id must be a valid UUID' });

export const levelIdParamSchema = z.strictObject({
  level_id: levelIdSchema,
});

export const listLevelsQuerySchema = z.strictObject({
  active: z
    .enum(['true', 'false'], { error: 'active must be true or false' })
    .transform((v) => v === 'true')
    .optional(),
});

export const createLevelSchema = z.strictObject({
  name: z.string({ error: 'name is required' }).trim().min(1, { error: 'name cannot be empty' }),
});

export const updateLevelSchema = z
  .strictObject({
    name: z
      .string({ error: 'name must be a string' })
      .trim()
      .min(1, { error: 'name cannot be empty' })
      .optional(),
    active: z.boolean({ error: 'active must be a boolean' }).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    error: 'At least one field must be provided',
  });
