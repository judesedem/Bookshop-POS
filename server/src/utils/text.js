// Purpose: Shared text clean-up for names, phone numbers, and barcodes typed or pasted by the shopkeeper.
// Gives every uniqueness check the same idea of "the same name", whatever spacing, case, or pasted characters.

// Why: Text copied from WhatsApp or a web page often carries invisible zero-width characters,
// which would let "Bic" and "Bic\u200b" pass a uniqueness check as two different brands.
const INVISIBLE_CHARACTERS = /[\u200B-\u200D\u2060\uFEFF]/g;
const WHITESPACE_RUN = /\s+/g;

/**
 * Clean user-typed text for storage: Unicode NFKC, no invisible characters, single spaces, trimmed.
 *
 * @param {string} value - Raw text from a request.
 * @returns {string} Cleaned text that is safe to store and display.
 */
export function cleanText(value) {
  return value
    .normalize('NFKC')
    .replace(INVISIBLE_CHARACTERS, '')
    .replace(WHITESPACE_RUN, ' ')
    .trim();
}

/**
 * Turn text into a case-insensitive key for uniqueness checks and search.
 *
 * @param {string} value - Stored or incoming text.
 * @returns {string} Lowercase cleaned text.
 */
export function toComparableText(value) {
  return cleanText(value).toLowerCase();
}

/**
 * Check whether stored text contains a search term, ignoring case and spacing.
 *
 * @param {string | null | undefined} value - Stored text (null is never a match).
 * @param {string} term - Search term, already cleaned.
 * @returns {boolean} True when value contains term.
 */
export function containsText(value, term) {
  return typeof value === 'string' && toComparableText(value).includes(toComparableText(term));
}
