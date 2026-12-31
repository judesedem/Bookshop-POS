// Purpose: Turn the server's error codes into wording a shopkeeper can act on. The server's own
// `message` is written for developers, so it is only the last resort.

import { money } from '../lib/format.js';

export class ApiError extends Error {
  /**
   * @param {number} status - HTTP status (0 when no answer arrived).
   * @param {string} code - Machine-readable code (or NETWORK_ERROR / TIMEOUT).
   * @param {string} message - Wording for the screen.
   * @param {Array<Record<string, any>>} [details] - One entry per problem.
   */
  constructor(status, code, message, details = []) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = Array.isArray(details) ? details : [];
  }

  /** True when we cannot know whether the server processed the request. */
  get isUncertain() {
    return this.status === 0 || this.status >= 500;
  }

  /**
   * Whether a write sent with an Idempotency-Key may be saved, now that this error came back.
   *
   * @param {boolean} before - Whether an earlier attempt with the same key may be saved.
   * @returns {boolean} True when it may be saved.
   */
  mayBeSaved(before) {
    if (this.isUncertain) return true;
    // Why: The server looks for the key before it checks stock and credit, so a conflict proves nothing
    // was saved. Other refusals (e.g. an expired login) can come first and say nothing about it.
    return this.status === 409 ? false : before;
  }

  /**
   * Problems with a given detail code, e.g. "INSUFFICIENT_STOCK".
   *
   * @param {string} code - Detail code.
   * @returns {Array<Record<string, any>>} Matching details.
   */
  withCode(code) {
    return this.details.filter((d) => d.code === code);
  }
}

const DETAIL_TEXT = {
  DUPLICATE: (d) =>
    d.field === 'barcode'
      ? 'Another product already uses this barcode.'
      : `This ${d.field ?? 'name'} is already in use.`,
  DUPLICATE_PRODUCT: () => 'This exact product already exists (it may be hidden).',
  DUPLICATE_LINE: () => 'The same product is listed twice. Combine the quantities.',
  INSUFFICIENT_STOCK: (d) =>
    `Not enough stock: ${d.requested ?? 'more'} requested, ${d.available ?? 0} available.`,
  EXCEEDS_TOTAL: (d) => `The amount paid is more than the total of ${money(d.total)}.`,
  REQUIRED_FOR_CREDIT: () => 'Choose a customer to sell on credit.',
  EXCEEDS_BALANCE: (d) => `The amount is more than the balance owed (${money(d.balance_owed)}).`,
  EXCEEDS_RETURNABLE: (d) => `Only ${d.returnable} can still be returned.`,
  NOT_ON_SALE: () => 'That product is not on this receipt.',
  WRONG_SUPPLIER: () => 'One of the products belongs to a different publisher.',
  ALREADY_VOIDED: () => 'This sale is already voided.',
  NOTHING_TO_VOID: () => 'Every item on this receipt has already been returned.',
  CREDIT_LIMIT_EXCEEDED: () => 'This sale would take the customer over their credit limit.',
  TOTAL_TOO_LARGE: () => 'The total is too large. Check the quantities.',
  ONE_VALUE_PER_ATTRIBUTE: () => 'Choose only one value for each attribute.',
  IDEMPOTENCY_KEY_REUSED: () =>
    'An earlier attempt of this form was already saved with different details. Check the records before entering it again.',
  NOT_FOUND: (d) => `The chosen ${fieldName(d.field)} no longer exists. Refresh and try again.`,
  INACTIVE: (d) =>
    fieldName(d.field) === 'customer'
      ? 'This customer is inactive. Reactivate them, or sell as a walk-in.'
      : `The chosen ${fieldName(d.field)} is hidden or inactive.`,
};

function fieldName(field) {
  const last =
    String(field ?? '')
      .split('.')
      .filter((part) => !/^\d+$/.test(part))
      .pop() ?? '';
  const name = last.replace(/_ids?$/, '').replace(/_/g, ' ');
  return name === 'supplier' ? 'publisher' : name || 'item';
}

const STATUS_TEXT = {
  401: 'Please log in again.',
  404: 'That record could not be found.',
  413: 'That is too much to save at once. Split it into smaller parts.',
  429: 'Too many requests. Wait a minute and try again.',
};

/**
 * Wording for an error envelope.
 *
 * @param {number} status - HTTP status.
 * @param {{ code?: string, message?: string, details?: Array<Record<string, any>> }} [error] - Envelope.
 * @returns {string} Message for the screen.
 */
export function errorText(status, error) {
  const details = Array.isArray(error?.details) ? error.details : [];
  if (details.length > 0) {
    const lines = details.map(
      (d) => DETAIL_TEXT[d.code]?.(d) ?? d.message ?? 'Check the details and try again.',
    );
    return [...new Set(lines)].slice(0, 3).join(' ');
  }
  if (STATUS_TEXT[status]) return STATUS_TEXT[status];
  if (status >= 500) return 'The server had a problem. Try again in a moment.';
  return error?.message ?? `Request failed (${status}).`;
}
