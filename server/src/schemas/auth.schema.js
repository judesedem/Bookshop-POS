// Purpose: Define Zod 4 validation schemas for /api/v1/auth endpoints.
// Keeps login payload validation consistent with the rest of the API.

import { z } from 'zod';

export const loginSchema = z.strictObject({
  username: z
    .string({ error: 'username is required' })
    .trim()
    .min(1, { error: 'username is required' }),
  // Why: Do not trim password because a user's password may intentionally include spaces.
  password: z.string({ error: 'password is required' }).min(1, { error: 'password is required' }),
});
