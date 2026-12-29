// Purpose: Define Zod 4 validation schemas for all /api/v1/levels requests (class levels such as "JHS 1").
// Mirrors the brands template so levels and brands behave the same for the front end.

import { z } from 'zod';
import {
  createBooleanQuerySchema,
  createTextSchema,
  paginationQueryShape,
  searchQuerySchema,
} from './common.schema.js';

const levelNameSchema = createTextSchema('name', 50);

export const createLevelSchema = z.strictObject({
  name: levelNameSchema,
});

export const updateLevelSchema = z
  .strictObject({
    name: levelNameSchema.optional(),
    active: z.boolean({ error: 'active must be a boolean' }).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    error: 'At least one field (name or active) must be provided',
  });

export const levelIdParamSchema = z.strictObject({
  id: z.uuid({ error: 'id must be a valid UUID' }),
});

export const listLevelsQuerySchema = z.strictObject({
  q: searchQuerySchema,
  active: createBooleanQuerySchema('active'),
  ...paginationQueryShape,
});
