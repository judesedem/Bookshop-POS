# Security and Usability Review: Bookshop POS

- **Reviewed:** branch `dev` at `7a0b8cd` (fetched from origin on 2026-12-02)
- **Resolution (2026-12-29):** all ten findings are fixed on `dev`. See [section 7](#7-resolution) for the commit for each finding and what is still open. Sections 1 to 6 are the original review, unchanged.
- **Scope:** `server/` (Express 5 API, Zod 4, JSON store, auth), `.github/`, `docs/`, the git history of all branches. **There is no `client/` folder**, so the client-side items (A8, B5) were not reviewed. The API was judged against the screens in `docs/wireframes/` and the workflows in `docs/data-model.md`.
- **Method:** I read all the server code and ran throwaway Vitest probes and `curl` calls against a temporary copy of the repo, each with its own temporary `DATA_FILE`. I did not touch the real `server/.env` or `server/data/db.json`. I did not change, commit or push anything; this report is the only file I created.
- **Documents read first:** `docs/data-model.md`, `docs/dev-log/jude.md`, `server/AI_GUIDE.md`, `server/README.md` and the root `README.md`. These do not exist: `docs/decisions.md`, `docs/known-limitations.md`, `docs/security.md` and `docs/api.md`. I treated the "Known limits" section of `server/README.md` and the rules in `docs/data-model.md` as the list of accepted limitations.

## Baseline

| Check                                    | Result                                                                                                                                                                                          |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm ci` (server)                        | Pass                                                                                                                                                                                            |
| `npm test`                               | Pass: 14 files, 106 tests                                                                                                                                                                       |
| `npm run lint`                           | Pass                                                                                                                                                                                            |
| `npm run format:check`                   | Pass                                                                                                                                                                                            |
| `npm audit --omit=dev`                   | Pass: 0 vulnerabilities                                                                                                                                                                         |
| `npm audit` (including dev dependencies) | 4 issues: `cross-spawn` (critical, command injection with Windows batch files) and `minimatch` (moderate, through ESLint). These are dev-only and never shipped. `npm audit fix` resolves them. |
| Client install, lint and build           | Not applicable: no `client/` folder exists                                                                                                                                                      |

---

## 1. Summary

The authentication core is carefully built. JWTs are pinned to HS256, every route except health and login sits behind `requireAuth`, schemas are strict, stock cannot be oversold even under a concurrent burst, and the git history contains no secrets. The most serious security gap is configuration. The placeholder `JWT_SECRET` in `.env.example` is long enough to pass the production startup check, so a deployment that keeps it lets anyone on the internet forge a valid login token. The most serious money gap is that only sales are protected against double submission. A double tap or a retry on a flaky mobile connection records a customer payment, supplier payment, delivery, cash refund or stock adjustment twice. Nothing limits quantities or amounts, so one slip such as a scanned barcode landing in a quantity field writes absurd stock and debt figures that are beyond safe integer precision. On usability, the API cannot support the shop yet: there are no endpoints to create or list products, suppliers, customers or levels, so no workflow can start. Error responses are also not in a shape a form can attach to individual fields.

**Overall verdict: security.** Sound design with one serious configuration trap (F1) and one money-integrity gap (F3). Both need fixing before a public deployment.

**Overall verdict: usability.** Not yet usable end to end. The transaction endpoints (sales, deliveries, payments, returns, reports) are well specified, but the master-data endpoints they depend on are missing, and the error contract and the Point of Sale support need work before a front end can be built on them comfortably.

## 2. Findings table

| ID  | Severity                                         | Type                    | Title                                                                                                                                                         | Status               |
| --- | ------------------------------------------------ | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| F1  | High (Critical if deployed with the placeholder) | Security                | The `.env.example` JWT secret passes the production check, so tokens can be forged                                                                            | Confirmed            |
| F2  | High                                             | Usability               | No endpoints for products, suppliers, customers or levels, so no shop workflow can start                                                                      | Confirmed            |
| F3  | High                                             | Security (money)        | Payments, deliveries, returns and adjustments have no idempotency: a double tap or retry records them twice                                                   | Confirmed            |
| F4  | Medium                                           | Security (money)        | No upper bounds on quantities or money, so totals go beyond `Number.MAX_SAFE_INTEGER`                                                                         | Confirmed            |
| F5  | Medium                                           | Usability               | Validation and business errors are one free-text string that a form cannot map to its fields                                                                  | Confirmed            |
| F6  | Medium                                           | Usability               | Client mistakes (body too large, bad URL encoding, bad charset) return `500 INTERNAL_ERROR`                                                                   | Confirmed            |
| F7  | Medium                                           | Usability               | Point of Sale gaps: no cart preview, the credit-limit warning arrives after the sale is saved, receipt data is incomplete, and fixing a wrong sale is awkward | Confirmed            |
| F8  | Medium                                           | Usability (performance) | Every write clones and rewrites the whole database; I measured 0.8 s per sale once the history reaches 100k sales                                             | Confirmed (measured) |
| F9  | Medium                                           | Usability (docs)        | The root README setup fails as written, and the README's sale example cannot be run                                                                           | Confirmed            |
| F10 | Medium                                           | Usability (consistency) | Inactive-record rules and list envelopes differ between modules                                                                                               | Confirmed            |

I found 10 real problems, not 15, and I did not pad the list.

_All ten are now fixed; see [section 7](#7-resolution)._

---

## 3. Findings in detail

### F1. The `.env.example` JWT secret passes the production check, so tokens can be forged

- **Severity:** High (Critical in any deployment that keeps the placeholder). **Type:** security. **Status:** Confirmed.
- **Where:**
  - `server/.env.example:8` holds a placeholder `JWT_SECRET` that is 51 characters long.
  - `server/src/config/env.js:124` only checks `jwtSecret.length < 32`.
  - `server/README.md:14` (the Local setup block) tells developers to `cp .env.example .env`.
  - Production mode adds checks for `CORS_ORIGIN` and `SHOP_PASSWORD_HASH` (`env.js:142-149`) but does not check that the secret is something other than the published placeholder.
- **How to reproduce:** this is the probe I ran, `probe/security.probe.test.js`, in a temporary copy.
  ```js
  const exampleSecret = /^JWT_SECRET=(.*)$/m.exec(
    fs.readFileSync(".env.example", "utf8"),
  )[1];
  loadConfig({
    nodeEnv: "production",
    isTest: false,
    jwtSecret: exampleSecret,
    corsOrigin: "https://shop.example",
    shopPasswordHash: "scrypt$...",
  });
  // -> accepted (length 51)
  const forged = jwt.sign({ sub: "attacker" }, exampleSecret, {
    algorithm: "HS256",
  });
  // GET /api/v1/auth/me with the forged token -> 200 {"data":{"username":"attacker"}}
  ```
  `requireAuth` accepts any `sub` value and does not require an `exp` claim. A forged token with no expiry also returned 200, so a forged token never expires.
- **Impact for the shopkeeper:** the placeholder is public in the repository. If whoever deploys the server copies `.env.example`, which is exactly what the README tells them to do, and only fills in the password hash, then anyone on the internet can read every sale, customer debt and supplier balance and can record fake payments, refunds and stock changes. The shopkeeper would see no failed logins. Changing the password does not help.
- **Smallest sensible fix:**
  1. In `loadConfig`, when `isProduction` is true, refuse any `JWT_SECRET` that contains `replace-with` or equals the example value. Better still, require at least 32 random bytes, for example 43 or more base64url characters, and print the command to generate one: `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`.
  2. Leave `JWT_SECRET=` empty in `.env.example`, the same way `SHOP_PASSWORD_HASH` is left empty.
  3. Optionally, pass `{ algorithms: ['HS256'], maxAge: config.jwtExpiresIn }` to `jwt.verify`, so a token without `exp` is also bounded.
- **Effort:** about 30 minutes, including a test.

### F2. No endpoints for products, suppliers, customers or levels, so no shop workflow can start

- **Severity:** High. **Type:** usability. **Status:** Confirmed.
- **Where:** `server/src/routes/index.js:59-72` mounts brands plus the transaction and report routers only. There is no route that creates or lists `product`, `supplier`, `customer`, `level`, `attribute` or `attribute_value`, although `docs/data-model.md` defines all of them. `server/scripts/seed/index.js:14` seeds brands only. The tests create suppliers, products and customers by writing directly into the store (for example `server/tests/sales.test.js`, `seedSupplier` and `seedProduct`), which the real API cannot do.
- **How to reproduce:** on a fresh clone, following `server/README.md` (`cp .env.example .env`, `hash-password`, `seed`, start):
  ```bash
  curl -s -o /dev/null -w '%{http_code}\n' localhost:3917/api/v1/suppliers -H "Authorization: Bearer $TOKEN"   # 404
  curl -s -o /dev/null -w '%{http_code}\n' localhost:3917/api/v1/products  -H "Authorization: Bearer $TOKEN"   # 404
  curl -s -o /dev/null -w '%{http_code}\n' localhost:3917/api/v1/customers -H "Authorization: Bearer $TOKEN"   # 404
  curl -s -o /dev/null -w '%{http_code}\n' localhost:3917/api/v1/levels    -H "Authorization: Bearer $TOKEN"   # 404
  ```
  Every later step then fails. `POST /deliveries` returns `400 Supplier "<id>" does not exist.` and `POST /sales` returns `400 Product "<id>" does not exist.`
- **Workflow walkthrough** (the B1 list):

  | Step                                                   | Result                                                                                           |
  | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
  | Add a supplier and products                            | **Blocked.** No endpoint exists.                                                                 |
  | Receive a delivery                                     | Endpoint is well designed but unreachable, because there is no supplier or product to reference. |
  | Walk-in sale and credit sale                           | Same: unreachable. Also no customer endpoint.                                                    |
  | Customer payment, return, correction, supplier payment | Endpoints exist and their rules are clear, but they depend on the records above.                 |
  | Reports                                                | Work, and return all zeros.                                                                      |

  For the Point of Sale screen there is no way to find a product by name or barcode, filter it, or page through products. `product.barcode` exists in the data model but nothing exposes it.

- **Impact:** the shopkeeper cannot use the system at all. Front-end developers cannot build the product picker, the customer picker or the delivery form, and cannot get realistic seed data to develop the Point of Sale screen against. This is almost certainly unfinished work assigned to teammates, but it is the one thing that blocks every workflow, so it should be scheduled first.
- **Smallest sensible fix:** build `suppliers`, `customers`, `levels` and `products` by copying the brands slice. For products, include `GET /products?q=&barcode=&type=&active=&low_stock=&page=&limit=`, an exact `GET /products/by-barcode/:barcode`, and the uniqueness rules in data-model Rule 4. Mount them after the existing `/customers` and `/suppliers` balance routers, as the comment at `routes/index.js:62-63` already anticipates. Add seeders for each.
- **Effort:** about 2 to 4 days in total for four slices with tests. Products is the largest because of the uniqueness rule.

### F3. Payments, deliveries, returns and adjustments have no idempotency: a double tap or retry records them twice

- **Severity:** High. **Type:** security and money integrity. **Status:** Confirmed.
- **Where:** only `POST /sales` requires and checks an `Idempotency-Key` (`server/src/routes/sale.routes.js:26-31`, `server/src/services/sale.service.js:145-160`). These have none:
  - `customerPayment.service.js:44-82`
  - `supplierPayment.service.js:44-83`
  - `delivery.service.js:89-168`
  - `saleReturn.service.js:53-128`
  - `stockAdjustment.service.js:48-86`
  - `supplierReturn.service.js:74-124`
- **How to reproduce:** probe `probe/money.probe.test.js`, which fires two identical requests at once, the same thing a double tap or an automatic retry does.

  | Request                                                                  | Both responses | Result                                                            |
  | ------------------------------------------------------------------------ | -------------- | ----------------------------------------------------------------- |
  | Customer owes 10000; `POST /customer-payments {amount: 4000}` sent twice | `201`, `201`   | Balance now 2000. It should be 6000.                              |
  | `POST /deliveries` (20 units at 3000) sent twice                         | `201`, `201`   | Stock up 40 instead of 20; supplier owed 120000 instead of 60000. |
  | `POST /sale-returns` (1 unit of a cash sale) sent twice                  | `201`, `201`   | `cash_refunded` total is 10000 for one returned book.             |
  | `POST /stock-adjustments {quantity: -1}` sent twice                      | `201`, `201`   | Two units written off.                                            |

  For comparison, sales are correct: ten concurrent requests with the same key gave `201` once and `200` nine times, and stored one sale.

- **Why the documented mitigation is not enough:** `docs/data-model.md` Rule 9 says the front end disables the button and, after a failure or timeout, asks the user to check the list before trying again. On mobile data the common failure is that the request succeeded but the response was lost. The shopkeeper sees "failed", taps again, and the record is duplicated. Checking the list first only works if the shopkeeper remembers to do it in a busy shop. The overpayment guard does not catch duplicates that together stay under the balance, as shown above. The server already has a proven pattern for sales; it just is not applied to the other money writes.
- **Impact for the shopkeeper:** customer debts are wrongly reduced, so money is lost. Supplier debts and stock are doubled. Cash refunds are paid twice. All of these are append-only records, so the only correction is another compensating record, which assumes someone notices.
- **Smallest sensible fix:** reuse the sale pattern. Accept an optional `Idempotency-Key` header (required from the front end) on these six POST routes. Store `idempotency_key` on the record. Inside the same transaction, look it up: return `200` with the original record if the payload matches, and `422` if it does not. A shared helper, `findByIdempotencyKey(draft, collection, key)`, keeps this to a few lines per service. Document it in `docs/data-model.md`.
- **Effort:** half a day to one day, including tests.

### F4. No upper bounds on quantities or money, so totals go beyond `Number.MAX_SAFE_INTEGER`

- **Severity:** Medium. **Type:** security and money integrity. **Status:** Confirmed.
- **Where:** every quantity and amount schema has `.int().min(...)` and no `.max(...)`:
  - `delivery.schema.js:9,15`
  - `sale.schema.js:44,54`
  - `customerPayment.schema.js:40`
  - `supplierPayment.schema.js:40`
  - `supplierReturn.schema.js:40,44`
  - `saleReturn.schema.js:41`
  - `stockAdjustment.schema.js:40`

  The services then multiply `quantity × unit_cost` and `quantity × unit_price` without checking the result, in `delivery.service.js:17`, `supplierBalance.service.js:35,51` and `report.service.js:318`.

- **How to reproduce:** probe `probe/money.probe.test.js`.
  ```text
  POST /deliveries  lines:[{quantity: 9780000000001, unit_cost: 3500}]          -> 201, total 34230000000003500 (not a safe integer)
  POST /deliveries  lines:[{quantity: 9007199254740991, unit_cost: 9007199254740991}] -> 201, total 8.112963841460666e+31
  GET /reports/stock-value  -> {"total_units":9016979254740992,"total_stock_value":8.12e+31}
  GET /suppliers/:id/balance -> balance_owed 8.11296384146067e+31
  ```
  Zod's `.int()` does reject a single value above the safe-integer limit, but not the products of two allowed values.
- **Impact for the shopkeeper:** the realistic trigger is a barcode scanner or a slip of the thumb that puts a 13-digit barcode into the quantity field. The delivery is accepted. Stock, the supplier's debt and the stock value become nonsense numbers that are no longer exact, so a later correction by subtraction does not give back the true figure. Because deliveries are append-only, the bad line stays in history and in every report. The same applies to a mistyped `unit_cost` on a supplier return, which can wipe out a supplier's debt.
- **Smallest sensible fix:** add business-sized limits in one shared place, for example `QUANTITY_MAX = 100_000` and `MONEY_MAX = 1_000_000_000` pesewas (GH₵10 million), and apply them to every quantity, `unit_cost`, `amount` and `amount_paid`. Add `.max(500)` to the `lines` arrays. Also add a guard, `Number.isSafeInteger(total)` or else a 400 error, wherever totals are computed on write.
- **Effort:** about 1 hour, plus tests.

### F5. Validation and business errors are one free-text string that a form cannot map to its fields

- **Severity:** Medium. **Type:** usability. **Status:** Confirmed.
- **Where:**
  - `server/src/middleware/validate.js:12-19,34-36` joins all Zod issues into one `message` string.
  - Services throw the same generic `VALIDATION_ERROR` for many different business cases. For example, `sale.service.js:168-235` uses it for product not found, product inactive, duplicate line, `amount_paid` greater than the total, and a credit sale without a customer.
  - Insufficient stock reports only the first failing line (`sale.service.js:188-194`).
- **How to reproduce:**
  ```text
  POST /customer-payments {"customer_id":"abc","amount":12.5,"extra":1}
  -> {"error":{"code":"VALIDATION_ERROR","message":"customer_id: customer_id must be a valid UUID; amount: amount must be a whole number of pesewas; Unrecognized key: \"extra\""}}
  POST /brands  (Content-Type: text/plain)
  -> {"error":{"code":"VALIDATION_ERROR","message":"Invalid input: expected object, received undefined"}}
  POST /sales  (unknown product)
  -> {"error":{"code":"VALIDATION_ERROR","message":"Product \"7d0f0f0e-...\" does not exist."}}
  ```
- **Impact:**
  - A front-end developer has to parse a semicolon-separated English string to put "must be a whole number" next to the Amount field. That breaks as soon as a message contains a semicolon or changes wording.
  - Because the code is the same for every business case, the client cannot react differently to "this product was just deactivated" (remove it from the cart) and "a customer is needed for credit" (open the customer picker).
  - Shown raw, the messages contain UUIDs, the word "pesewas" and Zod jargon. That is meaningless to a shopkeeper.
  - With several out-of-stock lines, the shopkeeper fixes one line, taps Pay, and gets the next error, one line at a time.
- **Smallest sensible fix:** keep `code` and `message` for compatibility, and add `details: [{ field: "lines.0.quantity", code: "too_small", message: "..." }]` built from `issue.path` and `issue.code` in `validate()`. Add specific business codes, for example `PRODUCT_NOT_FOUND`, `PRODUCT_INACTIVE`, `CUSTOMER_REQUIRED_FOR_CREDIT`, `INSUFFICIENT_STOCK` (with a `details` entry for each failing line, giving `available`) and `OVERPAYMENT` (with `balance_owed` as a number). Put human-friendly wording in the front end, keyed on `code`.
- **Effort:** about 3 to 5 hours.

### F6. Client mistakes (body too large, bad URL encoding, bad charset) return `500 INTERNAL_ERROR`

- **Severity:** Medium. **Type:** usability and operations. **Status:** Confirmed.
- **Where:** `server/src/middleware/errorHandler.js:19-49` only recognises `AppError` and JSON `SyntaxError`. Errors raised by body-parser and the router that carry `status` 4xx and `expose: true` fall through to the 500 branch and are logged at `error` level.
- **How to reproduce:**
  ```text
  POST /api/v1/brands  body of about 200 KB                      -> 500 {"code":"INTERNAL_ERROR","message":"An unexpected error occurred."}  (should be 413)
  GET  /api/v1/sales/%E0%A4%A                                -> 500 (should be 400)
  POST /api/v1/brands  Content-Type: application/json; charset=klingon -> 500 (should be 415)
  ```
- **Impact:** a sale with roughly 1,400 or more lines (the 100 KB limit) or a garbled link shows the shopkeeper "unexpected error". That reads as a server crash and invites retries. Every such request also writes an `error`-level log line, so a few junk requests from anonymous internet scanners can bury real failures. Unknown paths are rejected by `requireAuth` first, but body errors from authenticated clients and URL errors are not.
- **Smallest sensible fix:** before the 500 branch, add: `if (Number.isInteger(err.status) && err.status >= 400 && err.status < 500 && err.expose) return res.status(err.status).json({ error: { code: err.type === 'entity.too.large' ? 'PAYLOAD_TOO_LARGE' : 'BAD_REQUEST', message: err.message }})`, and log these at `warn`.
- **Effort:** about 30 minutes, including tests.

### F7. Point of Sale gaps: no cart preview, late credit-limit warning, incomplete receipt data, awkward sale correction

- **Severity:** Medium. **Type:** usability. **Status:** Confirmed (by code and by response shapes).
- **Where:** `server/src/services/sale.service.js:144-286`, `formatSaleResponse` at `:18-30`, and the warning block at `:255-279`.
- **Problems:**
  1. **No way to price or check a cart before paying.** There is no quote or preview endpoint, and no product read endpoint (see F2), so the client cannot show the authoritative total, out-of-stock lines or the credit warning until the sale is already saved.
  2. **The credit-limit warning arrives after the sale is saved.** `docs/data-model.md` Rule 6 says the shopkeeper should see the warning and confirm. The API returns `warnings` in the `201` for a sale that is already committed, so there is nothing left to confirm. To undo it, the shopkeeper has to record a return for every line.
  3. **The receipt data is incomplete.**
     - Lines carry `product_id` but no product name.
     - There is no customer name, no shop name or address, and no `balance_due` or `change` field. The client has to compute `total - amount_paid` itself.
     - Each line includes `unit_cost`, the shop's buying price. A front end that prints the payload directly on a customer receipt would reveal the shop's margin.
  4. **Fixing a wrong sale is awkward.** Sales cannot be edited or deleted, by design. The only tool is a `sale-return` for each line, which requires a `reason` (`saleReturn.schema.js:46-50`) and counts in `returns_total` in the sales report.

     | Mistake                                       | Can it be fixed?                              |
     | --------------------------------------------- | --------------------------------------------- |
     | Sold on credit but the customer actually paid | Yes: record a customer payment.               |
     | Marked paid but it was really credit          | No direct way: return everything and re-sell. |
     | Wrong customer on the sale                    | Same: return everything and re-sell.          |
- **Impact:** in a busy shop the cashier finds out about an over-limit customer or an out-of-stock line only after tapping Pay. Undoing a mistake takes several screens and leaves the day's report showing returns that never happened.
- **Smallest sensible fix:**
  - Add `POST /sales/preview`. It takes the same body as a sale, runs the same validation and pricing on a read snapshot, and returns `lines` (with names and `available` stock), `total`, `balance_due`, per-line problems and `warnings`, without writing anything. The front end calls it when the cart changes and before Pay, and shows the credit warning with a Confirm button.
  - Add `product_name` to the lines in the sale response, plus `customer_name` and `balance_due`. Return `unit_cost` only where it is needed (reports).
  - Add a `void` correction, either `POST /sales/:id/void` that writes a full-reversal return with `reason: "void"`, or a `reason_code` field, so reports can tell voids apart from real returns.
- **Effort:** about 1 day.

### F8. Every write clones and rewrites the whole database; 0.8 s per sale at 100k sales

- **Severity:** Medium. **Type:** usability and performance. **Status:** Confirmed (measured in the probe).
- **Where:**
  - `server/src/store/jsonStore.js:234` runs `structuredClone(state)` of the whole database on every transaction.
  - `:237` pretty-prints the whole file with `JSON.stringify(draft, null, 2)`.
  - `:212` clones a whole collection on every `read()`.
- **How to reproduce:** probe `probe/money.probe.test.js` ("write cost grows with file size") inserts 100,000 sales with 2 lines each, roughly two to three years of a busy back-to-school shop.

  | Measurement              | Value  |
  | ------------------------ | ------ |
  | File size                | 66 MB  |
  | One `POST /sales`        | 789 ms |
  | `GET /sales?limit=20`    | 387 ms |
  | `GET /reports/dashboard` | 567 ms |

  During that time the event loop is blocked, so every other request waits.

- **Impact:** in a rush, ten queued sales take about 8 seconds. Phones on mobile data time out and the cashier taps again. For sales the idempotency key saves the day; for payments and returns it creates duplicates (F3). Memory use is about two to three times the file size while a write is running.
- **Smallest sensible fix:**
  - Short term: write compact JSON with no indentation, which makes the file about 40% smaller and faster to write.
  - Copy-on-write only the collections a transaction touches, instead of `structuredClone` of the whole state.
  - Stop cloning whole collections for reads that only need one record.
  - Medium term: the storage decision is already an open item in `docs/data-model.md`. SQLite through the existing repository layer removes this whole class of problem.
- **Effort:** a few hours for the quick wins; 2 to 4 days for SQLite.

### F9. The root README setup fails as written, and the README's sale example cannot be run

- **Severity:** Medium. **Type:** usability (documentation). **Status:** Confirmed on a fresh clone.
- **Where:** `README.md:40-51` and `README.md:28`; `server/README.md:66-72`.
- **How to reproduce:**
  1. Fresh clone, then follow the root README: `cd server && npm install && npm start`. This exits with `JWT_SECRET must be set and at least 32 characters long.`, because the root README never mentions `.env`.
  2. Step 3, `cd client`, fails: there is no `client/` folder.
  3. The root README lists a "test checklist" in `docs/` that does not exist, and there is no `docs/api.md`. The API reference lives only in `server/README.md`.
  4. The `server/README.md` setup steps do work: `cp .env.example .env`, `hash-password`, `seed`, then start. I logged in successfully, and a hash containing `$` loads correctly through `--env-file`.
  5. The sale example in `server/README.md`, run literally, returns `400 lines.0.product_id must be a valid UUID`. With a real UUID it returns `400 Product ... does not exist`. A reader cannot get a product UUID through the API (F2).
  6. The `sales-summary` example works.
- **Impact:** a new teammate or a marker following the main README gets a crash on step 2 and a missing folder on step 3.
- **Smallest sensible fix:** in the root README, point to `server/README.md` for back-end setup, including the `.env` steps, and mark the client as "coming soon". Remove "test checklist" or add the file. Once F2 exists, change the sale example to fetch a product ID first.
- **Effort:** about 20 minutes.

### F10. Inactive-record rules and list envelopes differ between modules

- **Severity:** Medium. **Type:** usability (consistency). **Status:** Confirmed by reading the code and running `curl`.
- **Where and what:** I listed only the differences that would trip a user or a front-end developer.
  1. **Returning stock to an inactive supplier is blocked, but paying them is allowed.** See `supplierReturn.service.js:94` versus `supplierPayment.service.js:52-55`. A shop that stops working with a publisher and deactivates them can no longer send the unsold consignment stock back, which is exactly when it needs to. The debt can then only be cleared with cash.
  2. **Inactive customers cannot buy, even for cash.** `sale.service.js:232` rejects any sale naming an inactive customer, even a fully paid one, while payments from inactive customers are accepted. The error, `Customer "<uuid>" is inactive.`, does not say that leaving the customer blank would work.
  3. **List responses come in three different shapes.**

     | Endpoint                                                                      | Shape                                        |
     | ----------------------------------------------------------------------------- | -------------------------------------------- |
     | `/sales`, `/deliveries`, payments, returns, adjustments, `/reports/low-stock` | `{data, meta}` with pagination               |
     | `/brands`, `/customers/balances`, `/suppliers/balances`                       | `{data: [...]}` with no `meta` and no paging |
     | `/reports/top-products`                                                       | `{data: [...]}` with its own `limit`         |

     One generic "paged list" component will not work across them, and the balances lists will grow without limit.

  4. **Only sales take `Idempotency-Key`.** Covered in F3, but it is also a consistency trap: a front-end developer who learns the pattern on sales will reasonably assume it protects payments too.
- **Smallest sensible fix:**
  - Allow supplier returns for inactive suppliers, since debt reduction should always be possible.
  - Either allow cash sales to inactive customers or make the message say "remove the customer or reactivate them".
  - Give the balances lists and `/brands` the same `{data, meta}` paging.
  - Write these rules down in a short `docs/api.md` (see F9).
- **Effort:** about 2 hours.

---

## 4. Checked and found sound

Each item below was actually tested or traced in code. The "Evidence" column says how.

| Area                   | What I checked                                                                                                                                                                                                                                                                                                                                                                                                                 | Evidence                          |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------- |
| JWT verification       | `alg: none`, HS512 with the same secret, RS256, expired, missing `sub`, lowercase `bearer`: all `401`. The algorithm is pinned to `['HS256']` (`requireAuth.js:66`). The error message does not reveal why a token failed.                                                                                                                                                                                                     | Probe                             |
| Route protection       | See the full route table after this one. Case changes (`/API/V1/SALES`), trailing slash, `//`, percent-encoded letters (`%73ales`), dot segments, `%2F..%2F` and `HEAD` all give `401`. `OPTIONS` gives `204` (CORS preflight only, no data). Unknown paths under `/api/v1` give `401` before `404`, so routes cannot be enumerated without a token.                                                                           | Probe                             |
| Login                  | The same `401` message for a wrong username and a wrong password. A dummy scrypt run on an unknown username with the same parameters. `timingSafeEqual` with a length check. The password and the body are never logged. The login limiter counts failures only, at 10 per 15 minutes per IP, on top of the general limit of 300 per minute.                                                                                   | Code reading; timing not measured |
| Password hashing       | Note: scrypt N=2^14, r=8, p=1 is acceptable but below the current OWASP suggestion (N=2^17). For a single account behind a rate limit, this only matters if `.env` leaks. Not reported as a finding.                                                                                                                                                                                                                           | Code reading                      |
| `TRUST_PROXY`          | Defaults to `false`; the docs say set `1` behind one proxy. Caveat: if it is left `false` behind a hosting proxy, every user shares the proxy's IP, so 10 bad logins from anyone lock the shopkeeper out for 15 minutes. If it is set to `true`, `X-Forwarded-For` can be spoofed to dodge the limiter. The documentation is correct. A production startup warning would help.                                                 | Code reading                      |
| Input handling         | All bodies use `z.strictObject`. `__proto__` and `constructor` keys are rejected, with no prototype pollution. Repeated query parameters (arrays) are rejected. Express 5's simple query parser allows no nested objects. Notes are capped at 250 characters and brand names at 100. The regexes are simple, so there is no ReDoS. Future dates more than 5 minutes ahead are rejected.                                        | Probe and code reading            |
| Large carts            | A 1,300-line sale (87 KB) completes in about 40 ms. The 100 KB body limit is enforced, but the error is wrong (F6).                                                                                                                                                                                                                                                                                                            | Probe                             |
| Stock and bill numbers | 50 concurrent sales against 10 in stock: 10 succeed, stock ends at 0, 10 unique bill numbers. The same `Idempotency-Key` sent 10 times concurrently stores one sale. Stock cannot go negative through sales, supplier returns or adjustments; each check runs inside the same transaction as the write.                                                                                                                        | Probe                             |
| Money rules            | Prices and costs are always taken from the product on the server; the client cannot send prices or totals. Overpayment checks for customers and suppliers run inside the transaction. Returns cannot exceed the quantity sold minus earlier returns. The refund split never makes a balance negative. Reports use the `unit_cost` snapshot.                                                                                    | Code reading and probe            |
| JSON store             | Atomic temp-file-and-rename write (`write-file-atomic`, which also fsyncs). The in-memory state is swapped only after a successful write, so a failed write rolls back. A corrupt or empty file stops startup loudly and is never overwritten. A missing file is created. Graceful shutdown closes HTTP and then waits for the mutex. `DATA_FILE` comes only from the operator's environment; no request can influence a path. | Code reading and existing tests   |
| Backup script          | Deletes only names matching a strict `db-YYYY-MM-DDTHH-MM-SSZ.json` pattern inside its fixed `backups/` folder. Checks that the copy parses as JSON before keeping it. Copying while the server writes is safe because the writes are rename-based.                                                                                                                                                                            | Code reading                      |
| Errors and headers     | 500 responses hide the message and stack. Helmet sets CSP, HSTS and `nosniff`, and removes `X-Powered-By`. CORS uses an allowlist, credentials are not enabled, and a hostile origin or `null` gets no `Access-Control-Allow-Origin`.                                                                                                                                                                                          | Probe                             |
| Caching                | Authenticated responses have no `Cache-Control`. Because authentication is a Bearer header, shared caches will not store them. Adding `Cache-Control: no-store` to `/api/v1` responses is cheap hardening for shared phones. Not reported as a finding.                                                                                                                                                                        | Probe                             |
| Logging                | The request serializer logs only id, method, URL and IP, with no headers or bodies. `Authorization` is redacted as well. Failed logins and rejected tokens are logged at `warn` without secrets.                                                                                                                                                                                                                               | Code reading                      |
| Repository hygiene     | Scanned all 47 commits on all branches (`git log --all -p`): no `.env` file, no real scrypt hash, no JWT, no private key and no real `JWT_SECRET` value was ever committed. Only `.env.example` holds a placeholder. `.gitignore` covers `.env`, `data/`, `backups/` and `node_modules/`.                                                                                                                                      | Git history scan                  |
| CI and dependencies    | `permissions: contents: read`; actions pinned to 40-character SHAs; `persist-credentials: false`; no secrets used; the production `npm audit` gate runs; Dependabot updates npm and actions weekly. Runtime dependencies are mainstream and maintained.                                                                                                                                                                        | Config reading                    |

### Routes and their authentication

| Route                                                                                                                                        | Authentication       |
| -------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| `GET /api/v1/health`                                                                                                                         | Public               |
| `POST /api/v1/auth/login`                                                                                                                    | Public, rate-limited |
| `GET /auth/me`                                                                                                                               | Required             |
| `GET`, `POST /brands`; `GET`, `PATCH /brands/:id`                                                                                            | Required             |
| `GET`, `POST /deliveries`; `GET /deliveries/:delivery_id`                                                                                    | Required             |
| `GET`, `POST /sales`; `GET /sales/:sale_id`                                                                                                  | Required             |
| `GET`, `POST /customer-payments`, `/supplier-payments`, `/sale-returns`, `/supplier-returns`, `/stock-adjustments`, and `GET` of each `/:id` | Required             |
| `GET /customers/balances`, `/customers/:customer_id/balance`                                                                                 | Required             |
| `GET /suppliers/balances`, `/suppliers/:supplier_id/balance`                                                                                 | Required             |
| `GET /reports/sales-summary`, `top-products`, `stock-value`, `low-stock`, `debts`, `dashboard`                                               | Required             |

### Documentation checked against real behaviour (13 endpoints)

| Endpoint or behaviour                                                               | Matches the docs? |
| ----------------------------------------------------------------------------------- | ----------------- |
| `health`                                                                            | Yes               |
| `login` (401 message)                                                               | Yes               |
| `POST /sales` without a key (400)                                                   | Yes               |
| `GET /sales/:id` (404)                                                              | Yes               |
| `GET /sales?bill_no=`                                                               | Yes               |
| `sales-summary`: the README `curl`, missing `from` (400), range over 366 days (400) | Yes               |
| `top-products`                                                                      | Yes               |
| `low-stock` (`{data, meta}`)                                                        | Yes               |
| `stock-value`                                                                       | Yes               |
| `debts`                                                                             | Yes               |
| `dashboard`                                                                         | Yes               |
| `suppliers/balances`                                                                | Yes               |
| `customers/:id/balance` (404)                                                       | Yes               |
| `deliveries` and `supplier-payments` with an unknown supplier (400)                 | Yes               |
| The README `POST /sales` example                                                    | No (F9)           |

## 5. What I could not check, and why

- **Client items (A8, B5):** there is no `client/` folder, so I could not check token storage, XSS sinks, the return-to redirect, source maps, the 375 px layout, touch targets, offline behaviour or token expiry in the middle of a task. On token expiry, the API side is reasonable: an expired token gets `401 UNAUTHORIZED`, and a sale retried after logging in again with the same `Idempotency-Key` is safe.
- **Workflows after master data (B1):** deliveries, sales and returns could not be run end to end through the public API, because suppliers, products and customers cannot be created (F2). I exercised them in probes by inserting master data directly into a temporary store.
- **Branch protection and repository settings:** these need GitHub admin API access, which I did not use. CI is set up so it can be a required check, but whether it actually is required is unknown.
- **Real reverse-proxy behaviour:** I could not test which IP the rate limiter sees behind the actual hosting platform. I checked this by reading the code only.
- **Login timing:** I confirmed by reading the code that the same scrypt work runs for unknown users, but did not measure it statistically.
- **Power-loss durability:** `write-file-atomic` fsyncs the file but not the directory after rename. A power cut at that exact moment is theoretical here and was not tested.
- **Future risk, not reachable today:** supplier balances attribute supplier returns by the product's current `supplier_id` (`supplierBalance.service.js:43-51`), but deliveries by the delivery's `supplier_id`. If a future product `PATCH` (F2) allows changing a product's supplier, past returns would move to the new supplier's balance. Decide this rule when building products.
- **Wireframe PDFs:** I only checked them for which screens exist. I did not review them in detail for visual usability.

## 6. Suggested order to fix

1. **F1:** reject the placeholder or a low-entropy `JWT_SECRET` in production and blank it in `.env.example`. About 30 minutes; do it before any public deployment.
2. **F4:** add quantity and money limits and safe-integer guards. About 1 hour; cheap, and prevents permanent bad data.
3. **F6:** map 4xx framework errors properly in `errorHandler`. About 30 minutes.
4. **F3:** add `Idempotency-Key` to payments, deliveries, returns and adjustments. About half a day to a day; do it before the front end builds those forms.
5. **F2:** build the suppliers, customers, levels and products endpoints with search, barcode lookup and paging, plus seeders. A few days; unblocks every workflow and the front-end team.
6. **F5:** add structured `details` and specific error codes. A few hours; best done before the front-end forms are written.
7. **F7:** add sale preview, credit confirmation before saving, richer sale response and a void correction. About a day.
8. **F10:** align inactive-record rules and list envelopes, and write `docs/api.md`. About 2 hours.
9. **F9:** fix the root README setup steps and the examples. About 20 minutes; can go together with F10.
10. **F8:** store quick wins (compact JSON, copy-on-write); plan SQLite as the storage decision. Hours now, days later.
11. **Housekeeping:** run `npm audit fix` for the dev-only `cross-spawn` and `minimatch` advisories; consider `Cache-Control: no-store` on `/api/v1`; consider raising scrypt N to 2^17.

---

## 7. Resolution

Every fix landed on `dev` with tests, and CI passed on Node 22.13.0 and the current LTS. The test suite grew from 106 tests in 14 files to 195 tests in 20 files.

| ID  | Fixed in  | What changed                                                                                                                                                                                                                                                                                                                                                                           | Still open                                                                                                                     |
| --- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| F1  | `6a78f9b` | Production refuses a `JWT_SECRET` that is a published value or looks like a placeholder, on top of the 32-character minimum. `.env.example` leaves it empty and shows how to generate one. Tokens are also checked against `JWT_EXPIRES_IN` (`maxAge`).                                                                                                                                | None                                                                                                                           |
| F2  | `c60387f` | Endpoints for suppliers, customers, levels, attributes and products, with search, paging, barcode lookup, the Rule 4 uniqueness check, and seeders.                                                                                                                                                                                                                                    | None                                                                                                                           |
| F3  | `6a78f9b` | Every money and stock write requires an `Idempotency-Key`. A replay returns `200`; reusing a key with a different payload returns `422`.                                                                                                                                                                                                                                               | None                                                                                                                           |
| F4  | `6a78f9b` | Shared limits: quantity 100,000, money GH₵10,000,000, 500 lines, and safe-integer totals.                                                                                                                                                                                                                                                                                              | None                                                                                                                           |
| F5  | `595bbd6` | Errors carry `details[]` with `field`, `location`, a stable `code` and data, and list every problem in one response.                                                                                                                                                                                                                                                                   | None                                                                                                                           |
| F6  | `6a78f9b` | A body that is too large returns `413`, a bad charset `415`, and a broken URL encoding `400 BAD_REQUEST`, instead of `500`.                                                                                                                                                                                                                                                            | None                                                                                                                           |
| F7  | `c2d1cc1` | `POST /sales/preview`; the credit limit is checked before saving (`confirm_credit_limit`); responses carry names and `balance_due` and never `unit_cost`; a receipt endpoint; `POST /sales/:id/void`, reported apart from returns.                                                                                                                                                     | No front end uses it yet                                                                                                       |
| F8  | `01ff61f` | Structural sharing in the store: compact JSON, only changed collections are written again. At 100k sales, one sale takes 180 ms (was 600–790 ms) and the sales list 37 ms (was 340–390 ms). Added `npm run bench`.                                                                                                                                                                     | Every change still writes the whole file (about 120 ms at 55 MB). The fix is SQLite, which is still the open storage decision. |
| F9  | `87e672a` | The root README setup and a "Your first sale" walkthrough were run as written on a fresh copy. `hash-password` asks at a hidden prompt.                                                                                                                                                                                                                                                | `client/` setup, once it exists                                                                                                |
| F10 | `99e57df` | Every list is `{ data, meta }`, and the balances lists name the debtor. One rule for inactive records: no new business, but settling or reversing is always allowed. The rules are in the Conventions section of `server/README.md` (instead of a separate `docs/api.md`). It also fixes a balance computation found on the way that took 10.5 s at 500 customers and now takes 55 ms. | None                                                                                                                           |

**Housekeeping from section 6:** done in the commit after `3023685`.

- `npm audit` reports 0 vulnerabilities. The dev-only `cross-spawn` and `minimatch` advisories were fixed with `npm audit fix --before=2026-12-22`, so no dependency is newer than a week. All changes are in ESLint tooling.
- Every `/api/v1` response sends `Cache-Control: no-store`.
- scrypt uses N = 2^17 (the OWASP minimum). Older hashes still log in, with a startup warning. The dummy check for unknown usernames uses the configured hash's cost (measured: 286 ms for a wrong password, 287 ms for an unknown user). Without that, the old fixed dummy would have answered in 37 ms and given away whether a username exists. A malformed or unreasonable `SHOP_PASSWORD_HASH` now stops the server at startup.
