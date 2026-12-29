// Purpose: Shared helpers for master-data services: name comparison, natural sorting and name/phone search.
// Keeps suppliers, customers, levels, attributes and products sorting and matching the same way.

import { containsText, toComparableText } from '../utils/text.js';

// Why: Natural, case-insensitive order puts "JHS 2" before "JHS 10" and "bic" next to "Bic".
const nameCollator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/**
 * Compare two names for sorting and uniqueness, ignoring case, accents, spacing and invisible characters.
 *
 * @param {string} a - First name.
 * @param {string} b - Second name.
 * @returns {number} Negative, zero or positive, like Array.prototype.sort expects.
 */
export function compareNames(a, b) {
  return nameCollator.compare(toComparableText(a), toComparableText(b));
}

/**
 * Keep only the digits of a phone number or search term.
 *
 * @param {string | null | undefined} value - Phone number or search text.
 * @returns {string} Digits only.
 */
function digitsOnly(value) {
  return typeof value === 'string' ? value.replace(/\D/g, '') : '';
}

/**
 * Check whether a supplier or customer matches a search term by name or phone number.
 *
 * @param {{ name: string, phone: string | null }} record - Supplier or customer.
 * @param {string} term - Cleaned search term.
 * @returns {boolean} True when the name contains the term, or the phone digits contain its digits.
 */
export function matchesNameOrPhone(record, term) {
  if (containsText(record.name, term)) {
    return true;
  }
  // Why: "0241 23" should find "024 123 4567", so compare digits only, and only when the term
  // has at least 3 digits so a single "2" does not match every customer.
  const termDigits = digitsOnly(term);
  return termDigits.length >= 3 && digitsOnly(record.phone).includes(termDigits);
}
