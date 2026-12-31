// Purpose: Formatting and parsing helpers. Money is always integer pesewas on the server;
// these helpers convert to and from "GH₵ 12.50" for people. Dates use Ghana time (GMT).

export const TIME_ZONE = 'Africa/Accra';
const CEDI = 'GH₵';

const moneyFormatter = new Intl.NumberFormat('en-GH', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const compactFormatter = new Intl.NumberFormat('en-GH', { maximumFractionDigits: 0 });
const numberFormatter = new Intl.NumberFormat('en-GH');

/**
 * Format pesewas as cedis, e.g. 10500 → "GH₵ 105.00".
 *
 * @param {number} pesewas - Amount in pesewas.
 * @param {{ compact?: boolean, signed?: boolean }} [options] - compact drops decimals for big totals.
 * @returns {string} Formatted amount.
 */
export function money(pesewas, options = {}) {
  const value = Number(pesewas || 0) / 100;
  const abs = Math.abs(value);
  // Why: Big headline figures (stat cards) read better without pesewas, e.g. "GH₵ 3,450".
  const body =
    options.compact && abs >= 1000
      ? compactFormatter.format(Math.round(abs))
      : moneyFormatter.format(abs);
  const sign = value < 0 ? '−' : options.signed && value > 0 ? '+' : '';
  return `${sign}${CEDI} ${body}`;
}

/**
 * Short cedi label for chart axes, e.g. 80000 → "800", 1250000 → "12.5k".
 *
 * @param {number} pesewas - Amount in pesewas.
 * @returns {string} Label.
 */
export function axisMoney(pesewas) {
  const cedis = Number(pesewas || 0) / 100;
  if (Math.abs(cedis) >= 1000) {
    return `${Number((cedis / 1000).toFixed(cedis % 1000 === 0 ? 0 : 1))}k`;
  }
  return String(Math.round(cedis * 10) / 10);
}

/**
 * Plain number with thousands separators.
 *
 * @param {number} value - Number.
 * @returns {string} Formatted number.
 */
export function num(value) {
  return numberFormatter.format(Number(value || 0));
}

/**
 * Parse a cedi amount typed by a person ("12", "12.5", "1,200.50") into pesewas.
 *
 * @param {string | number} text - User input.
 * @returns {number | null} Pesewas, or null when the text is not a valid amount.
 */
export function parseMoney(text) {
  const clean = String(text ?? '')
    .replace(/[,\s]/g, '')
    .replace(/^GH₵/i, '');
  if (clean === '' || !/^\d+(\.\d{0,2})?$/.test(clean)) {
    return null;
  }
  return Math.round(Number(clean) * 100);
}

/**
 * Show pesewas as an editable cedi string ("12.50").
 *
 * @param {number | null | undefined} pesewas - Amount.
 * @returns {string} Editable text.
 */
export function moneyInputValue(pesewas) {
  if (pesewas === null || pesewas === undefined) return '';
  return (pesewas / 100).toFixed(2);
}

/**
 * Parse a whole number typed by a person.
 *
 * @param {string | number} text - User input.
 * @returns {number | null} Integer or null when invalid.
 */
export function parseIntSafe(text) {
  const clean = String(text ?? '').trim();
  if (!/^-?\d+$/.test(clean)) return null;
  return Number(clean);
}

const dateFormatter = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  timeZone: TIME_ZONE,
});
const timeFormatter = new Intl.DateTimeFormat('en-US', {
  hour: 'numeric',
  minute: '2-digit',
  timeZone: TIME_ZONE,
});
const dayLabelFormatter = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' });
const shortDayFormatter = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit',
  month: 'short',
  timeZone: 'UTC',
});

/** "08 Nov 2026" */
export const fmtDate = (iso) => (iso ? dateFormatter.format(new Date(iso)) : '—');
/** "11:45 AM" */
export const fmtTime = (iso) => (iso ? timeFormatter.format(new Date(iso)) : '');
/** "08 Nov 2026, 11:45 AM" */
export const fmtDateTime = (iso) => (iso ? `${fmtDate(iso)}, ${fmtTime(iso)}` : '—');
/** Day key "2026-11-08" → "Sun" */
export const fmtWeekday = (day) => dayLabelFormatter.format(new Date(`${day}T00:00:00Z`));
/** Day key "2026-11-08" → "08 Nov" */
export const fmtShortDay = (day) => shortDayFormatter.format(new Date(`${day}T00:00:00Z`));
/** Day key "2026-11-08" → "08 Nov 2026" */
export const fmtDay = (day) => (day ? fmtDate(`${day}T12:00:00Z`) : '—');

/**
 * Today's date in Ghana as YYYY-MM-DD (matches how the server groups days).
 *
 * @returns {string} Day key.
 */
export function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Shift a day key by some days.
 *
 * @param {string} day - YYYY-MM-DD.
 * @param {number} offset - Days to add.
 * @returns {string} YYYY-MM-DD.
 */
export function shiftDay(day, offset) {
  const t = Date.parse(`${day}T00:00:00Z`) + offset * 86400000;
  return new Date(t).toISOString().slice(0, 10);
}

/**
 * First day of the month of a day key.
 *
 * @param {string} day - YYYY-MM-DD.
 * @returns {string} YYYY-MM-01.
 */
export function monthStart(day) {
  return `${day.slice(0, 7)}-01`;
}

/**
 * "1 item" / "3 items".
 *
 * @param {number} count - Count.
 * @param {string} word - Singular word.
 * @param {string} [plural] - Plural form.
 * @returns {string} Phrase.
 */
export function plural(count, word, pluralWord = `${word}s`) {
  return `${num(count)} ${count === 1 ? word : pluralWord}`;
}

export const STATUS_LABELS = {
  completed: 'Completed',
  partially_returned: 'Part returned',
  returned: 'Returned',
  voided: 'Voided',
  in_stock: 'Available',
  low_stock: 'Low stock',
  out_of_stock: 'Out of stock',
  open: 'Open',
  settled: 'Settled',
  credit: 'In credit',
};

export const ADJUSTMENT_REASONS = [
  { value: 'damaged', label: 'Damaged' },
  { value: 'lost', label: 'Lost / missing' },
  { value: 'stocktake', label: 'Stocktake correction' },
];

/**
 * Check a phone number the way the server does (7 to 20 digits, spaces or dashes, optional +).
 *
 * @param {string} text - User input.
 * @returns {boolean} True when valid.
 */
export function isPhone(text) {
  return /^\+?[0-9][0-9 -]{5,18}[0-9]$/.test(text.trim());
}

/**
 * Turn what a person types for a receipt number into the stored form ("12" or "b-12" → "B-000012").
 *
 * @param {string} text - User input.
 * @returns {string} Receipt number.
 */
export function billNumber(text) {
  const clean = text.trim().replace(/^#/, '');
  const digits = /^(?:b-?)?(\d+)$/i.exec(clean)?.[1];
  return digits ? `B-${digits.padStart(6, '0')}` : clean;
}

/**
 * A product's descriptive line: level or brand plus attribute values.
 *
 * @param {Record<string, any>} p - Enriched product.
 * @returns {string} e.g. "Primary 6" or "Vistaline · A4 · 80 leaves".
 */
export function productDetail(p) {
  return [p.level_name ?? p.brand_name, p.variant].filter(Boolean).join(' · ');
}

/**
 * Full display name used on receipts and in lists.
 *
 * @param {Record<string, any>} p - Enriched product.
 * @returns {string} e.g. "Mathematics — Primary 6".
 */
export function productLabel(p) {
  const detail = productDetail(p);
  return detail ? `${p.name} — ${detail}` : p.name;
}

/**
 * Turn rows into CSV text and download it.
 *
 * @param {string} filename - File name.
 * @param {string[]} headers - Column headers.
 * @param {Array<Array<string | number>>} rows - Rows.
 * @returns {void}
 */
export function downloadCsv(filename, headers, rows) {
  const escape = (value) => {
    const text = String(value ?? '');
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const csv = [...(headers ? [headers] : []), ...rows]
    .map((row) => row.map(escape).join(','))
    .join('\r\n');
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Random UUID v4 that also works on plain-HTTP LAN addresses (where crypto.randomUUID is missing).
 *
 * @returns {string} UUID.
 */
export function uuid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    try {
      return crypto.randomUUID();
    } catch {
      // fall through to the manual version
    }
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Multi-word, case-insensitive match used by the till's instant search.
 *
 * @param {Record<string, any>} p - Enriched product.
 * @param {string} query - Search text.
 * @returns {boolean} True when every word matches.
 */
export function matchesProduct(p, query) {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const haystack = [
    p.name,
    p.barcode,
    p.level_name,
    p.brand_name,
    p.supplier_name,
    p.variant,
    p.type === 'book' ? 'textbook book' : 'stationery',
  ]
    .join(' ')
    .toLowerCase();
  return terms.every((t) => haystack.includes(t));
}
