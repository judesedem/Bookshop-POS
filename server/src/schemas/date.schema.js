// Purpose: Provide shared Zod 4 date schemas (including the no-future-dates rule) for all resource schemas.
// Centralizing this prevents duplicating date validation and clock-skew checks across every resource.

import { z } from 'zod';
import { isNotTooFarInFuture } from '../utils/dates.js';

export const isoDateOrDatetimeSchema = z.union([z.iso.datetime(), z.iso.date()], {
  error: 'must be a valid ISO date (YYYY-MM-DD) or UTC datetime string',
});

// Why: Reject transaction dates more than 5 minutes in the future so typos or misconfigured
// clocks cannot back-fill future sales, deliveries, payments, returns, or adjustments.
export const pastOrPresentIsoDateSchema = isoDateOrDatetimeSchema.refine(
  (value) => isNotTooFarInFuture(value),
  {
    error: 'date must not be more than 5 minutes in the future',
  },
);
