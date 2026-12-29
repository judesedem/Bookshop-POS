// Purpose: Shared upper limits for quantities, money amounts, and line counts on every write endpoint.
// Keeping them in one file means every resource rejects the same absurd values (such as a barcode scanned into a quantity field).

// Why: A small book shop never moves 100,000 units of one product in a single delivery, sale,
// return, or adjustment. Anything above this is almost certainly a typing or scanning mistake.
export const MAX_QUANTITY = 100_000;

// Why: GH₵10,000,000 (1,000,000,000 pesewas) is far above any single price, cost, or payment
// this shop will record, while keeping each line's quantity × money (at most 10^14) well inside
// Number.MAX_SAFE_INTEGER so line totals stay exact integers.
export const MAX_MONEY_PESEWAS = 1_000_000_000;

// Why: A real cart or delivery note has at most a few dozen lines. Services still check the
// whole bill total with isSafeTotal() because many maximum-size lines could add up past the limit.
export const MAX_LINES = 500;
