<!--
Purpose: Show the team how to install dependencies, configure the environment, and run the backend locally.
-->

# Bookshop POS Server

This folder contains the Node.js and Express backend for the Bookshop POS project.

## Local setup

Requires Node.js 22.14.0 or newer (the SQLite driver crashes on 22.13 and older). Run in a terminal (macOS, Linux, or Git Bash on Windows):

```bash
cd server
npm install
cp .env.example .env
```

Fill in the two secrets in `server/.env` (never commit this file):

- `JWT_SECRET`: paste the output of `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`.
- `SHOP_PASSWORD_HASH`: run `npm run hash-password`, type the shopkeeper password at the hidden prompt, and paste the printed hash. You log in with `SHOP_USERNAME` (default `shopkeeper`) and that password.

Then load sample data and start the server on `http://localhost:3000`:

```bash
npm run seed
npm run dev
```

## Your first sale (walkthrough)

With the server running and seeded, these commands log in, scan a seeded book by barcode, check the cart, sell it and fetch the receipt. They use `node` (already installed) to read fields out of JSON, so no other tool is needed. Run them in a second terminal, and put your own password in the first line.

```bash
SHOP_PASSWORD='your-password'
API=http://localhost:3000/api/v1
field() { node -e "let s='';process.stdin.on('data',c=>s+=c).on('end',()=>{const j=JSON.parse(s);if(!j.data){console.error(j.error.code+': '+j.error.message);process.exit(1)}console.log(j.data.$1)})"; }

# 1. Log in and keep the token (valid for JWT_EXPIRES_IN, default 8 hours).
TOKEN=$(curl -s -X POST "$API/auth/login" -H "Content-Type: application/json" \
  -d "{\"username\":\"shopkeeper\",\"password\":\"$SHOP_PASSWORD\"}" | field token)

# 2. Scan a barcode: the seeded "Core Mathematics" (JHS 1) book.
PRODUCT_ID=$(curl -s "$API/products/by-barcode/9789988000011" -H "Authorization: Bearer $TOKEN" | field product_id)

# 3. Preview the cart: prices, stock, problems and can_submit. Nothing is saved.
CART="{\"lines\":[{\"product_id\":\"$PRODUCT_ID\",\"quantity\":2}],\"amount_paid\":10000}"
curl -s -X POST "$API/sales/preview" -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d "$CART"; echo

# 4. Save the sale with a new Idempotency-Key (reuse a key only to retry the same sale).
SALE_ID=$(curl -s -X POST "$API/sales" -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -H "Idempotency-Key: $(node -p 'crypto.randomUUID()')" -d "$CART" | field sale_id)

# 5. Fetch the printable receipt.
curl -s "$API/sales/$SALE_ID/receipt" -H "Authorization: Bearer $TOKEN"; echo
```

To browse products instead of scanning, use `GET /api/v1/products?q=math` (search by name or barcode). If a step fails, `field` prints the server's error instead of a value, for example `UNAUTHORIZED: Invalid username or password` The usual causes are a wrong password, an expired token, or a server that was not seeded.

## Scripts

- `npm run dev` — Start the server with `node --watch` using `.env` and pipe logs through `pino-pretty` for readable local output (restarts automatically on file changes).
- `npm start` — Start the server using `.env` if it exists and print raw JSON logs for production (safe without a `.env` file).
- `npm test` — Run all Vitest unit and integration tests.
- `npm run lint` — Check code with ESLint.
- `npm run format` — Format files with Prettier.
- `npm run format:check` — Verify formatting without changing files (used in CI).
- `npm run seed` — Populate sample data through the real services: brands, levels, attributes, two suppliers, two customers, five products and one opening-stock delivery per supplier (refuses if data already exists unless you pass `npm run seed -- --force`, which skips records that already exist).
- `npm run bench` — Build a synthetic database (default 100,000 two-line sales, about three years of a busy shop; pass a count with `npm run bench -- 20000`) in a temporary folder, on both the SQLite and the JSON store, and print a server start and the median time of one sale, the sales list and the dashboard. Never touches `DATA_FILE`.
- `npm run backup` — Copy the active data file (`DATA_FILE`, default `data/bookshop.db`) to a checked, timestamped file in `server/backups/` and keep only the newest 14 backups. Safe while the server is running.
- `npm run migrate-to-sqlite` — Copy every record from `data/db.json` into a new `data/bookshop.db` and check each one (other paths: `-- --from <file.json> --to <file.db>`). Stop the server first. The JSON file is never changed; an existing database is never overwritten. See "Moving from the JSON file to SQLite".
- `npm run openapi` — Write `docs/openapi.json` from the code (`src/openapi/`). Run it after any change to an endpoint, its request schema or its response, and commit the result; `npm test` fails while the committed file is stale. `npm run openapi:check` only checks.
- `npm run hash-password` — Ask for a password at a hidden prompt (twice, at least 8 characters) and print its `scrypt` hash for `SHOP_PASSWORD_HASH`. Piped input also works (`printf '%s' "$PW" | npm run hash-password --silent`). A password given as an argument still works, but it is saved in shell history.

## Pre-commit hook

Running `npm install` inside `server/` automatically installs the Husky pre-commit hook (`server/.husky/pre-commit`). Whenever you run `git commit` from the repository root, `lint-staged` automatically runs Prettier (`--write`) and ESLint (`--fix`) on your staged files inside `server/`.

## API

All `/api/v1` endpoints except `GET /api/v1/health` and `POST /api/v1/auth/login` require `Authorization: Bearer <token>`.

### OpenAPI reference

[`docs/openapi.json`](../docs/openapi.json) is the full contract: OpenAPI 3.1, every one of the 64 operations, with every parameter, request body, response body and error status. Build the front end against it rather than against this README.

- **View it:** import it into Postman or Insomnia, or build a single-page HTML reference with `npx @redocly/cli build-docs ../docs/openapi.json -o api-reference.html` from `server/` (do not commit the HTML).
- **Typed client:** `npx openapi-typescript ../docs/openapi.json -o src/api/schema.d.ts` (run in `client/`) generates TypeScript types for every request and response.
- **It cannot drift.** It is generated from the same Zod schemas the routes validate with. Every response the test suite receives (over 1,000) is checked against it, so a field added, removed or renamed in a service fails the tests. A route without an entry also fails, and so does a stale committed file.
- **Changing the API:** update the route and its schema as usual, then the response in `src/openapi/responses.js` and the entry in `src/openapi/operations.js`. Run `npm run openapi` and commit `docs/openapi.json` with the change.

### Conventions (true for every endpoint)

- **One record:** `{ "data": { ... } }`. **Lists:** `{ "data": [ ... ], "meta": { "page", "limit", "total", "total_pages" } }`, always paged with `?page=` (default `1`) and `?limit=` (default `20`, or `10` for top products; max `100`). Pick lists accept `?q=` (search) and `?active=true|false`. Unknown query fields are refused with `400` and an `UNKNOWN_FIELD` detail. **Reports** that are a single summary (dashboard, sales summary, stock value, debts) return `{ "data": { ... } }`.
- **Writes:** `201` for a new record, `200` for an `Idempotency-Key` replay. Money and stock writes need the key (see below).
- **Errors:** `{ "error": { code, message, details? } }` (see Error details below).
- **Inactive records** (`active: false`) are closed to **new business** but never block **settling or reversing** existing business:

  | Inactive record               | Refused (new business)                                                                      | Always allowed (settle or reverse)                                |
  | ----------------------------- | ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
  | Customer                      | new sales, even cash (`INACTIVE` on `customer_id`: reactivate, or leave the customer empty) | payments, sale returns, voids, balance lookups                    |
  | Supplier                      | new deliveries, new products                                                                | payments, supplier returns, balance lookups                       |
  | Product                       | sales, deliveries                                                                           | sale returns, supplier returns, stock adjustments, barcode lookup |
  | Brand, level, attribute value | new or changed products that use it                                                         | existing products keep it                                         |

  Inactive records still appear in lists (filter with `?active=true`) and in balances and debts, so money owed is never hidden.

**Idempotency rule:** Every money and stock write (`POST /sales`, `/deliveries`, `/customer-payments`, `/supplier-payments`, `/sale-returns`, `/supplier-returns`, `/stock-adjustments`) requires an `Idempotency-Key: <UUID>` header (`400` if missing or invalid). Create one key per form submission and reuse it on every retry of that submission. A retry with the same key and the same details returns the original record with `200` (no second record, and checks such as overpayment are not re-run); the same key with different details returns `422 UNPROCESSABLE_ENTITY`. The key is stored as `idempotency_key` on the record and returned in the response.

**Limits rule:** Every write endpoint rejects with `400 VALIDATION_ERROR` any quantity above `100000` (or below `-100000` for stock adjustments), any money amount above `1000000000` pesewas (GH₵10,000,000), any `lines` array with more than `500` items, and any delivery or sale whose computed total would not be an exact integer (above `Number.MAX_SAFE_INTEGER`). Limits live in `src/schemas/limits.schema.js`.

**Request errors:** A JSON body over `100kb` returns `413 PAYLOAD_TOO_LARGE`, an unsupported body charset returns `415 UNSUPPORTED_MEDIA_TYPE`, and a broken URL encoding returns `400 BAD_REQUEST`, all in the standard `{ error: { code, message } }` shape.

**Error details:** `code` (the broad kind: `VALIDATION_ERROR`, `CONFLICT`, `UNPROCESSABLE_ENTITY`, ...) and `message` (a developer summary) are always present. When the problem is about specific fields, the error also has `details`: one entry per problem, so a form can show each one next to its input. Show your own wording keyed on `details[].code`; `message` is for developers and logs.

```json
{
  "error": {
    "code": "CONFLICT",
    "message": "Insufficient stock for \"Core Maths\": requested 4, available 3.; Insufficient stock for \"English\": requested 9, available 5.",
    "details": [
      {
        "field": "lines.0.quantity",
        "location": "body",
        "code": "INSUFFICIENT_STOCK",
        "message": "...",
        "product_id": "…",
        "requested": 4,
        "available": 3
      },
      {
        "field": "lines.1.quantity",
        "location": "body",
        "code": "INSUFFICIENT_STOCK",
        "message": "...",
        "product_id": "…",
        "requested": 9,
        "available": 5
      }
    ]
  }
}
```

- `field` is a dotted path (`lines.1.quantity`, `value_ids.0`), or `null` when the whole request is wrong (for example a body sent as `text/plain`). `location` is `body`, `query`, `params` or `headers` (the header field is `idempotency-key`).
- Headers, URL, query and body are checked together, so one response lists every input problem. Sales and deliveries list every bad line at once: missing, inactive or repeated products first (`400`), then stock shortages (`409`).
- Input detail codes come from Zod: `INVALID_TYPE`, `INVALID_FORMAT`, `INVALID_VALUE`, `TOO_SMALL`, `TOO_BIG`, `CUSTOM`, and `UNKNOWN_FIELD` (one per unexpected field).
- Business detail codes, with their extra data:

  | Code                                        | Field                                                        | Extra data                                       |
  | ------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------ |
  | `NOT_FOUND`, `INACTIVE`                     | the reference, such as `supplier_id` or `lines.2.product_id` | `id`                                             |
  | `DUPLICATE`                                 | `name`, `value` or `barcode`                                 |                                                  |
  | `DUPLICATE_PRODUCT`                         | `name`                                                       | `product_id` of the existing twin                |
  | `DUPLICATE_LINE`                            | `lines.N.product_id`                                         | `product_id`                                     |
  | `INSUFFICIENT_STOCK`                        | `lines.N.quantity` or `quantity`                             | `product_id`, `requested`, `available`           |
  | `EXCEEDS_TOTAL`                             | `amount_paid`                                                | `total`                                          |
  | `REQUIRED_FOR_CREDIT`                       | `customer_id`                                                | `total`, `amount_paid`                           |
  | `EXCEEDS_BALANCE`                           | `amount`                                                     | `balance_owed`                                   |
  | `EXCEEDS_RETURNABLE`                        | `quantity`                                                   | `returnable`, `sold`, `already_returned`         |
  | `NOT_ON_SALE`                               | `product_id`                                                 |                                                  |
  | `WRONG_SUPPLIER`                            | `lines.N.product_id`                                         | `product_id`, `product_supplier_id`              |
  | `SUPPLIER_NOT_FOUND`                        | `product_id` (supplier returns)                              | `supplier_id`                                    |
  | `REQUIRED_FOR_TYPE`, `NOT_ALLOWED_FOR_TYPE` | `level_id` or `brand_id`                                     | `type`                                           |
  | `ONE_VALUE_PER_ATTRIBUTE`                   | `value_ids.N`                                                | `attribute_id`                                   |
  | `TOTAL_TOO_LARGE`                           | `lines` or `lines.N.quantity`                                |                                                  |
  | `CREDIT_LIMIT_EXCEEDED`                     | `customer_id`                                                | `credit_limit`, `balance_before`, `balance_owed` |
  | `ALREADY_VOIDED`, `NOTHING_TO_VOID`         | `null` (the whole sale)                                      |                                                  |
  | `IDEMPOTENCY_KEY_REUSED`                    | `idempotency-key` (headers)                                  |                                                  |

- Errors not tied to a field (`401`, `404` by ID, `413`, `415`, `429`, `500`) have no `details`.

**Timestamp rule:** Client-supplied record timestamps (`delivered_at`, `sold_at`, `paid_at`, `returned_at`, `adjusted_at`) more than 5 minutes in the future are rejected with `400 VALIDATION_ERROR`. Omitting the timestamp defaults to the current server UTC time; past dates are allowed.

### Master data (pick lists for every form)

Records are never deleted: there is no `DELETE` route, and `PATCH { "active": false }` hides a record from pickers while keeping its history. Text fields are cleaned before saving (Unicode NFKC, invisible characters removed, repeated spaces collapsed, trimmed). Name checks ignore case, accents and spacing, so "Bic" and " BIC " clash.

- **Suppliers:** `POST /api/v1/suppliers` (`name` unique, optional `phone`), `GET /api/v1/suppliers` (`?q=` name or phone, `?active=`, `?page=`, `?limit=`), `GET /api/v1/suppliers/:id`, `PATCH /api/v1/suppliers/:id` (`name`, `phone` or `null`, `active`).
- **Customers:** `POST /api/v1/customers` (`name`, optional `phone`, `type` `"customer"` (default) or `"bookseller"`, `credit_limit` in pesewas or `null` for no limit), `GET /api/v1/customers` (`?q=` name or phone, `?type=`, `?active=`, `?page=`, `?limit=`), `GET /api/v1/customers/:id`, `PATCH /api/v1/customers/:id`. Names are not unique: show the phone to tell two customers apart.
- **Brands:** `POST /api/v1/brands` (`name` unique), `GET /api/v1/brands` (`?q=`, `?active=`, `?page=`, `?limit=`, sorted by name), `GET /api/v1/brands/:id`, `PATCH /api/v1/brands/:id` (`name`, `active`).
- **Levels:** `POST /api/v1/levels` (`name` unique, such as `"JHS 1"`), `GET /api/v1/levels` (`?q=`, `?active=`, `?page=`, `?limit=`, natural order: JHS 2 before JHS 10), `GET /api/v1/levels/:id`, `PATCH /api/v1/levels/:id`.
- **Attributes and values:** `POST /api/v1/attributes` (`name` unique, such as `"cover"`), `GET /api/v1/attributes` (each with its `values`; `?q=`, `?page=`, `?limit=`; `?active=true` returns only active attributes and active values), `GET /api/v1/attributes/:id`, `PATCH /api/v1/attributes/:id`, `POST /api/v1/attributes/:id/values` (`value` unique within the attribute, such as `"thick"`), `PATCH /api/v1/attributes/:id/values/:value_id`.
- **Products:** `POST /api/v1/products` with `type` (`"book"` needs `level_id` and no `brand_id`; `"stationery"` needs `brand_id` and no `level_id`), `name`, `supplier_id`, `selling_price` (pesewas), optional `barcode` (letters, digits or dashes; spaces are removed; unique, case-insensitive), `low_stock_level` (default `0`) and `value_ids` (at most one value per attribute). A new product starts with `quantity: 0` and `latest_cost: 0`; stock only changes through deliveries, sales, returns and adjustments, so `quantity` and `latest_cost` are never accepted. Two products may not share the same name, level, brand, supplier and attribute values (`409`, inactive products included). Responses add `level_name`, `brand_name` and `attributes` (`attribute_id`, `name`, `value_id`, `value`).
  - `GET /api/v1/products` — Point of Sale search: `?q=` (name, barcode, level, brand or attribute value), `?barcode=`, `?type=`, `?level_id=`, `?brand_id=`, `?supplier_id=`, `?active=`, `?low_stock=` (`quantity <= low_stock_level`), `?page=`, `?limit=` (default `20`, max `100`). Sorted by name.
  - `GET /api/v1/products/by-barcode/:barcode` — Exact lookup for a scanner; returns the product even when inactive (check `active`), or `404`.
  - `GET /api/v1/products/:id`, `PATCH /api/v1/products/:id` (`name`, `barcode` or `null`, `level_id`, `brand_id`, `selling_price`, `low_stock_level`, `value_ids`, `active`). `type` and `supplier_id` cannot change, because supplier debt for supplier returns is worked out through the product's supplier; add a new product and hide the old one instead.

### Deliveries (stock in from suppliers)

- `POST /api/v1/deliveries` — Record a delivery from one active supplier with one or more lines (`product_id`, positive integer `quantity`, integer `unit_cost` in pesewas). Atomically increases stock, replaces `product.latest_cost`, and returns `201` with lines and server-computed `total`.
- `GET /api/v1/deliveries` — List deliveries newest first, with optional `?supplier_id=`, `?from=`, `?to=` (ISO dates), and `?page=` / `?limit=` (default `20`, max `100`).
- `GET /api/v1/deliveries/:delivery_id` — Fetch one delivery with its lines and total (`404` if missing).
- Deliveries are append-only (no `PUT`, `PATCH`, or `DELETE`); corrections are handled later via supplier returns and stock adjustments.

### Supplier payments, returns, and balances

- `POST /api/v1/supplier-payments` — Record a payment to any existing supplier (active or inactive) with `supplier_id`, positive integer `amount` in pesewas, optional `paid_at`, optional `note`. Rejects overpayments with `409 CONFLICT` including the current balance owed. Append-only (no `PUT`/`PATCH`/`DELETE`).
- `GET /api/v1/supplier-payments` & `GET /api/v1/supplier-payments/:payment_id` — List payments newest first (filters `supplier_id`, `from`, `to`, pagination `page`, `limit` default `20`, max `100`) or fetch one (`404` if missing).
- `POST /api/v1/supplier-returns` — Record a single-product return to its supplier, active or inactive (`product_id`, positive integer `quantity`, integer `unit_cost` >= 0, optional `reason`, optional `returned_at`). Atomically reduces stock without changing `latest_cost` and reduces supplier debt (negative credit balances allowed). Append-only.
- `GET /api/v1/supplier-returns` & `GET /api/v1/supplier-returns/:return_id` — List returns newest first (same filters and pagination) or fetch one (`404` if missing).
- `GET /api/v1/suppliers/balances` — Paged list of `{ supplier_id, name, phone, active, total_delivered, total_paid, total_returned, balance_owed }` for every supplier (active or inactive) with a non-zero balance, largest debt first (`?q=` name or phone, `?active=`, `?page=`, `?limit=`).
- `GET /api/v1/suppliers/:supplier_id/balance` — Return the calculated balance breakdown for one supplier (`404` if missing).

### Sales (point of sale)

- `POST /api/v1/sales/preview` — Price and check a cart **without saving anything** (same body as `POST /api/v1/sales`, no `Idempotency-Key`). Always `200` for a well-formed body, with `lines` (`product_name`, `unit_price`, `line_total`, `available` stock), `total`, `amount_paid`, `balance_due`, `customer` (`balance_owed` now and `balance_after_sale`), `problems` (every error `POST /sales` would return, as error details), `warnings` (`CREDIT_LIMIT_EXCEEDED`), `needs_confirmation` and `can_submit`. Call it whenever the cart changes and before Pay.
- `POST /api/v1/sales` — Record a sale atomically (`lines: [{ product_id, quantity }]`, optional `customer_id`, optional `amount_paid`, optional `sold_at`, optional `confirm_credit_limit`). Requires an `Idempotency-Key: <UUID>` header. The server copies `product.selling_price` into `unit_price`, `product.latest_cost` into `unit_cost` and the product name into `product_name` on the stored line, deducts stock, and issues `bill_no` (`B-000001`, etc.) inside one transaction. Credit sales (`amount_paid < total`) require an active `customer_id`.
  - **Credit limit (Rule 6):** a credit sale that would take the customer over `credit_limit` is refused with `409 CONFLICT` and a `CREDIT_LIMIT_EXCEEDED` detail (`credit_limit`, `balance_before`, `balance_owed` after the sale), and nothing is saved. Show the warning, and if the shopkeeper confirms, send the same body with `"confirm_credit_limit": true`: the sale is saved (`201`) with the warning in `warnings`.
  - Returns `201` for a new sale, `200` if the same `Idempotency-Key` and payload are replayed (without warnings), `422` if the key is reused with a different payload, and `409` on insufficient stock (one detail per short line). Append-only (no `PUT`/`PATCH`/`DELETE`).
  - **Sale response:** the header fields plus `customer_name`, `lines` (`product_id`, `product_name`, `quantity`, `unit_price`, `line_total`), `total`, `balance_due` (`total - amount_paid`), `voided` and `voided_at`. `unit_cost` (the shop's buying price) is never sent, so a printed payload cannot reveal the margin; reports read it from the stored line.
- `GET /api/v1/sales` — List sales newest first, with optional `?customer_id=`, `?bill_no=`, `?from=`, `?to=` (ISO dates), and `?page=` / `?limit=` (default `20`, max `100`).
- `GET /api/v1/sales/:sale_id` — Fetch one sale in the same shape (`404` if missing).
- `GET /api/v1/sales/:sale_id/receipt` — Printable receipt data: `shop` (`SHOP_NAME`, `SHOP_ADDRESS`, `SHOP_PHONE`), `bill_no`, `sold_at`, `customer` (`name`, `phone`, and `balance_owed` across all their sales now), `lines` (`product_name`, `quantity`, `unit_price`, `line_total`), `total`, `amount_paid`, `balance_due`, `voided`.
- `POST /api/v1/sales/:sale_id/void` — Undo a sale rung up by mistake (wrong customer, wrong payment type, entered twice). Requires an `Idempotency-Key`; optional body `{ "reason": "..." }` (default `"Sale voided"`). In one transaction it writes a `sale_return` with `kind: "void"` for every unit not already returned, restocks them, and refunds with the normal split (customer debt first, the rest in cash), then records a `sale_void`. Returns `201` with the lines and `refund_total`, `credit_applied`, `cash_refunded`; `200` on a replay; `409` with `ALREADY_VOIDED` or `NOTHING_TO_VOID`; `404` for an unknown sale. To fix a mistaken sale, void it and ring it up again.

A full worked example (log in, find a product, preview, sell, receipt) is in [Your first sale](#your-first-sale-walkthrough).

### Customer payments and balances

- `POST /api/v1/customer-payments` — Record a payment from any existing customer (active or inactive) with `customer_id`, positive integer `amount` in pesewas, optional `paid_at`, optional `note`. Rejects overpayments with `409 CONFLICT` including the current balance owed. Append-only (no `PUT`/`PATCH`/`DELETE`).
- `GET /api/v1/customer-payments` & `GET /api/v1/customer-payments/:payment_id` — List payments newest first (filters `customer_id`, `from`, `to`, pagination `page`, `limit` default `20`, max `100`) or fetch one (`404` if missing).
- `GET /api/v1/customers/balances` — Paged list of `{ customer_id, name, phone, active, total_credit_sales, total_paid, balance_owed, credit_limit, over_limit }` for every customer (active or inactive) with a non-zero balance, largest debt first (`?q=` name or phone, `?active=`, `?page=`, `?limit=`).
- `GET /api/v1/customers/:customer_id/balance` — Return the calculated balance breakdown for one customer (`404` if missing).

### Customer returns (`sale_return`) and stock adjustments

- `POST /api/v1/sale-returns` — Record a customer return against a sale line (`sale_id`, `product_id`, positive integer `quantity`, required `reason`, optional `returned_at`). Atomically checks cumulative returnable quantity (`409` if exceeded), restocks the product without changing `latest_cost`, and computes `refund_total = quantity × original sale_item.unit_price`. **Refund split rule:** if the sale belongs to a customer who currently owes money, `credit_applied` reduces their balance owed first (capped so balance never goes below `0`) and `cash_refunded` is the remainder; for walk-in sales or customers with `0` balance, the full refund is `cash_refunded`. Each return has `kind: "return"`; lines written by a void have `kind: "void"` and a `void_id`. Append-only.
- `GET /api/v1/sale-returns` & `GET /api/v1/sale-returns/:return_id` — List customer returns newest first (filters `sale_id`, `customer_id`, `product_id`, `from`, `to`; pagination `page`, `limit` default `20`, max `100`) or fetch one (`404` if missing).
- `POST /api/v1/stock-adjustments` — Record a signed non-zero stock adjustment for an active or inactive product (`product_id`, signed non-zero integer `quantity`, `reason` in `"damaged" | "lost" | "stocktake"`, optional `adjusted_at`). Snapshots `product.latest_cost` into `unit_cost`, refuses any adjustment that would make stock negative (`409`), and never changes `latest_cost`. Append-only.
- `GET /api/v1/stock-adjustments` & `GET /api/v1/stock-adjustments/:adjustment_id` — List adjustments newest first (filters `product_id`, `from`, `to`; same pagination) or fetch one (`404` if missing).

### Reports (read-only, integer pesewas)

All report endpoints are `GET`-only and read one consistent in-memory snapshot without modifying data. Period parameters `from` and `to` accept ISO dates (`YYYY-MM-DD`) or UTC datetimes; date-only `to` values are inclusive through `23:59:59.999Z`. Because Ghana is UTC+0, UTC days match local shop days.

- **Revenue & profit definitions:** `net_sales = gross_sales - returns_total - voids_total` (`voids_total` counts sales undone with `POST /sales/:sale_id/void`, kept apart from real customer returns); `cost_of_goods` uses the original `sale_item.unit_cost` snapshot (and subtracts returned quantity × that original `unit_cost`, never current `latest_cost`); `gross_profit = net_sales - cost_of_goods`. _Note: profit is approximate when supplier prices change, because older stock is treated as costing the newest price._
- **Cash movement definitions:** `net_cash_in = cash_from_sales + customer_payments_received - cash_refunded`; `supplier_payments_made` is reported separately.
- `GET /api/v1/reports/sales-summary?from=&to=&group_by=day|month` — Period totals and gap-free day/month buckets (max 366-day range; `from` and `to` required).
- `GET /api/v1/reports/top-products?from=&to=&page=&limit=&sort_by=quantity|revenue|profit` — Ranked products net of returns, as a paged list (`limit` default `10`, max `100`, so page 1 is the top 10; default `sort_by=quantity`).
- `GET /api/v1/reports/stock-value` — `{ total_units, total_stock_value, product_count }` over active products using `quantity × latest_cost`.
- `GET /api/v1/reports/low-stock?page=&limit=` — Paginated active products with `quantity <= low_stock_level`, sorted by `quantity` ascending then `name` (default `20`, max `100`).
- `GET /api/v1/reports/debts` — `{ suppliers: { total_owed, count }, customers: { total_owed, count } }` summing only positive balances (active or inactive).
- `GET /api/v1/reports/dashboard` — Home-screen summary combining today's UTC sales/profit/cash, `low_stock_count`, `stock_value`, and positive `debts`.

Example `GET /api/v1/reports/sales-summary`:

```bash
curl -i "http://localhost:3000/api/v1/reports/sales-summary?from=2026-11-01&to=2026-11-30&group_by=day" \
  -H "Authorization: Bearer $TOKEN"
```

## Environment variables

- `PORT`: the port that the Express app listens on. Default value is `3000`.
- `DATA_FILE`: path to the data file; the extension picks the store. Default `data/bookshop.db` (SQLite). A path ending in `.json` uses the older JSON file store. `data/` is git-ignored.
- `JWT_SECRET`: signing secret for JWT tokens (required in non-test runs, at least 32 characters; production refuses placeholder or publicly known values). Generate one with `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`.
- `JWT_EXPIRES_IN`: JWT token lifetime. Default value is `8h`.
- `SHOP_USERNAME`: username for the single shopkeeper account.
- `SHOP_PASSWORD_HASH`: `scrypt` password hash generated via `npm run hash-password`.
- `CORS_ORIGIN`: comma-separated list of allowed front-end origins. Default value is `http://localhost:5173`.
- `RATE_LIMIT_MAX`: maximum `/api/v1` requests per minute per IP. Default value is `300`.
- `LOGIN_RATE_LIMIT_MAX`: maximum `POST /api/v1/auth/login` attempts per 15 minutes per IP. Default value is `10`.
- `SHOP_NAME`, `SHOP_ADDRESS`, `SHOP_PHONE`: printed at the top of every receipt (`GET /sales/:sale_id/receipt`). Optional; the name defaults to `Book Shop`.
- `TRUST_PROXY`: Express `trust proxy` setting (`false` by default; set to `1` behind a hosting reverse proxy so per-IP rate limiting sees real client IPs).

## Security notes

### What is protected

- **Authentication:** Every route under `/api/v1` (except `GET /health` and `POST /auth/login`) requires a valid HS256 Bearer JWT verified by `requireAuth`.
- **Password storage:** Passwords are hashed with `node:crypto` `scrypt` at the OWASP minimum cost (N=2^17, r=8, p=1: about 0.3 s and 128 MB per check) with a random salt, and checked with `timingSafeEqual`. A login with an unknown username runs a dummy check at the same cost as the configured hash, so timing and error messages match. Older N=2^14 hashes still log in, but the server logs a warning at startup asking you to run `npm run hash-password` again. A `SHOP_PASSWORD_HASH` that is not a valid scrypt hash (for example a pasted password), or has an unreasonable cost, stops the server at startup with a clear message.
- **Rate limiting:** All `/api/v1` routes share a per-IP limit (`300/min` default), with `GET /api/v1/health` exempt so uptime probes do not burn the quota. `POST /api/v1/auth/login` has a stricter per-IP limit (`10/15min` default) that counts failed attempts only (`skipSuccessfulRequests: true`), both returning `429 RATE_LIMITED`.
- **Safe logging & headers:** every `/api/v1` response (including errors and `429`) sends `Cache-Control: no-store`, so browsers, phones and proxies never keep a copy of tokens, debts or sales. `helmet` sets security headers, `cors` enforces an origin allowlist, `pino` redacts `Authorization` headers, and failed logins / rejected tokens are logged at `warn` level without secrets.
- **Production startup checks:** When `NODE_ENV=production`, the server refuses to start unless `JWT_SECRET` (32+ chars, and not a placeholder or publicly known value such as the old `.env.example` placeholder), `CORS_ORIGIN`, and `SHOP_PASSWORD_HASH` are all explicitly set.
- **Token age:** `requireAuth` also caps token age at `JWT_EXPIRES_IN` using the token's `iat` claim, so a token without an `exp` claim is still rejected once it is older than the configured lifetime.

### Known limits

- **Client-side token storage:** The JWT is kept on the client, so protecting the front end against XSS and keeping `JWT_EXPIRES_IN` short are important.
- **Logout does not revoke tokens:** There is no server-side token blocklist; logging out simply deletes the token in the front end, so a stolen token remains valid until it expires.
- **Local storage:** All data is in one SQLite file on the shop machine (`data/bookshop.db`), with no replication. Run `npm run backup` daily and copy `server/backups/` off the machine.
- **One server per data file:** The server keeps the records in memory and is the only writer. Never run two servers on the same `DATA_FILE`, and never edit the database with another tool while the server runs.
- **HTTPS required in deployment:** Always deploy behind HTTPS so passwords and Bearer tokens are never sent in plain text over the network.

## Backup & restore

The server stores all shop data in one SQLite database (`DATA_FILE`, default `server/data/bookshop.db`). SQLite also keeps `bookshop.db-wal` and `bookshop.db-shm` next to it while the server runs; they are part of the database, so never delete or copy them by hand while it is running.

**Create a backup:**

```bash
cd server
npm run backup
```

This writes a consistent copy of the database to `server/backups/db-YYYY-MM-DDTHH-MM-SSZ.db` with SQLite's `VACUUM INTO`, which is safe while the server is running (copying the file itself is not: it can miss the latest writes). The copy must pass SQLite's integrity check, or it is deleted and the command fails. Only the newest 14 backups are kept; older ones in `server/backups/` are deleted automatically. With a `.json` `DATA_FILE`, the file is copied and must parse as JSON. `server/backups/` is git-ignored.

**Restore from a backup:**

1. Stop the running server, so nothing writes during the restore.
2. Delete the old database's `-wal` and `-shm` files. **Do not skip this:** SQLite would apply what is left in them to the restored file.
   ```bash
   rm -f server/data/bookshop.db-wal server/data/bookshop.db-shm
   ```
3. Copy the chosen backup over the database (or your configured `DATA_FILE` path):
   ```bash
   cp server/backups/db-2026-12-02T10-15-00Z.db server/data/bookshop.db
   ```
4. Start the server again (`npm start` or `npm run dev`).

For a JSON data file, skip step 2 and copy the `.json` backup over the `.json` file.

### Moving from the JSON file to SQLite

Until December 2026 the data lived in `data/db.json`. If the server finds that file but no database, it refuses to start and says what to do, so the shop never starts with what looks like an empty database.

1. Stop the server, then run `npm run backup` for a last JSON backup.
2. Run `npm run migrate-to-sqlite`. It copies every record into `data/bookshop.db`, reopens the new database and compares every record with the JSON file, and only then puts the database in place. It prints a count per collection.
3. If `.env` has `DATA_FILE=data/db.json` (older copies of `.env.example` did), change it to `DATA_FILE=data/bookshop.db` or delete the line.
4. Start the server. Bill numbers, balances and stock continue exactly where they were.
5. Keep `data/db.json` as a backup. To go back, set `DATA_FILE=data/db.json` again: the JSON store still works, but it will not see anything recorded in SQLite since the move.

## Notes

- Use `node --watch` during active development so the server restarts automatically when files change.
- Keep `.env` local and never commit secrets, `data/`, or `backups/`.
