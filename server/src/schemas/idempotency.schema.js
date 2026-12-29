// Purpose: Shared Zod 4 schema for the Idempotency-Key header required on every money and stock write.
// One definition keeps sales, payments, deliveries, returns, and adjustments validating the header identically.

import { z } from 'zod';

// Why: HTTP headers always contain standard keys (host, authorization, content-type, etc.),
// so we use z.object (not strictObject) here and validate only the lowercased idempotency-key header.
export const idempotencyHeaderSchema = z.object({
  'idempotency-key': z.uuid({ error: 'Idempotency-Key header must be a valid UUID' }),
});
