# Developer Log

## 2026-11-12 — Stage 1: Project setup

Files created:

- server/package.json
- server/.env.example
- server/.gitignore
- server/.eslintrc.cjs
- server/prettier.config.js
- server/README.md

Files changed:

- None

What it does:

- Sets up the backend project structure for the Bookshop POS server.
- Adds the required scripts for development, testing, linting, and formatting.
- Prepares environment handling and ignores local runtime files.
- Documents how to install and run the backend.

How to test it:

- Open a terminal in the project root.
- Run `cd server`
- Run `npm install`
- Run `cp .env.example .env`
- Run `npm run lint`
- Run `npm run dev`

Assumptions:

- Node.js LTS is installed on the machine.
- The backend is being developed within the Bookshop-POS repository.
- The project will be extended in later stages with the Express app, data store, and domain routes.

## 2026-11-12 — ESLint 9 flat config migration

Files created:

- server/eslint.config.js

Files changed:

- server/package.json

Files removed:

- server/.eslintrc.cjs

What it does:

- Migrates the project from ESLint 8 classic config to ESLint 9 flat config.
- Uses the recommended JavaScript rules from `@eslint/js`.
- Adds Node and ES2022 globals via `globals`.
- Prevents Prettier and ESLint from fighting by enabling `eslint-config-prettier`.

How to test it:

- Run `cd server`
- Run `npm install`
- Run `npm run lint`

Assumptions:

- The backend remains in a JavaScript ES module project.
- The repository does not yet have source files that require rules beyond the default recommended set.

## 2026-11-12 — Package and lint adjustments

Files created:

- None

Files changed:

- server/package.json
- server/eslint.config.js

Files removed:

- None

What it does:

- Updates the start script to use `--env-file-if-exists=.env`, while keeping the dev script unchanged.
- Adds the Node engine requirement matching the installed environment.
- Adds a format check script for Prettier validation.
- Ignores coverage output folder from ESLint checks.
- Keeps the package configuration aligned with the current local runtime.

How to test it:

- Run `cd server`
- Run `node -p "process.version"`
- Run `npm outdated`
- Run `npm run lint`
- Run `npm run format:check`

Assumptions:

- The project is intended to run on the Node version currently installed in this environment.
- Dependencies are intentionally left unchanged until the team decides whether to upgrade them.

## 2026-11-12 — Dependency upgrade and lint verification

Files created:

- None

Files changed:

- server/package.json
- server/eslint.config.js
- docs/dev-log/jude.md

Files removed:

- None

What it does:

- Updates the package engine requirement to the requested minimum of Node 22.13.0.
- Upgrades the targeted dependencies to their latest versions, while keeping pino on 9 and pino-http on 10.
- Keeps ESLint and Prettier working together through the flat config plus `eslint-config-prettier`.
- Prepares the project for verification with formatting and lint checks.

How to test it:

- Run `cd server`
- Run `npm install`
- Run `npm run format`
- Run `npm run lint`
- Run `npm run format:check`

Assumptions:

- The local environment is using Node 22.x, which satisfies the project engine range.
- The package manager may print engine warnings for `write-file-atomic` if the runtime falls below its stricter minimum.

## 2026-11-19 — Stage 2: App core

Files created:

- server/src/errors/AppError.js
- server/src/utils/logger.js
- server/src/middleware/validate.js
- server/src/middleware/notFound.js
- server/src/middleware/errorHandler.js
- server/src/controllers/health.controller.js
- server/src/routes/health.routes.js
- server/src/routes/index.js
- server/src/app.js
- server/src/server.js
- server/tests/app.test.js

Files changed:

- docs/dev-log/jude.md

Files removed:

- None

What it does:

- Builds the Express 5 application factory (`createApp`) with `helmet`, `cors`, `pino-http` logging, JSON body parsing, a `/api/v1` router, a 404 handler, and one central error handler.
- Adds the `GET /api/v1/health` endpoint following the `routes -> controllers` convention and `{ "data": ... }` response envelope.
- Adds `src/server.js` to validate `PORT` from the environment (defaulting to `3000`) and start listening.
- Adds the `AppError` class (`status`, `code`, `message`) and a Zod 4 validation middleware (`validate`) that reads `result.error.issues` and returns a 400 in `{ "error": { "code", "message" } }` format.
- Adds automated Vitest + Supertest checks covering health, 404s, malformed JSON, Zod 4 validation, and central error handling.

How to test it:

- Run `cd server`
- Run `npm test`
- Run `npm run lint`
- Run `npm run format:check`
- Start the server with `npm start` (or `cp .env.example .env && npm run dev`)
- Check health with `curl http://localhost:3000/api/v1/health`
- Check 404 handling with `curl http://localhost:3000/api/v1/unknown`

Assumptions:

- `docs/db schema` is the active data model reference (no separate `docs/data-model.md` exists yet).
- Domain layers (`services/`, `repositories/`, `schemas/`, and the JSON data store) will be added in later stages.

## 2026-11-30 — Stage 3: JSON data store and Part A fixes

Files created:

- server/src/store/jsonStore.js
- server/src/store/index.js
- server/src/utils/id.js
- server/tests/store.test.js

Files changed:

- server/src/middleware/validate.js
- server/tests/app.test.js
- server/.env.example
- server/src/server.js
- server/README.md (formatted with Prettier)
- docs/dev-log/jude.md

Files renamed:

- docs/db schema -> docs/data-model.md

What it does:

- Keeps validated request data in one consistent place (`req.validated.body`, `req.validated.query`, `req.validated.params`) instead of also writing back to `req.body`, so controllers never have to guess where validated input lives.
- Formats `server/README.md` so `npm run format:check` passes across the whole `server/` folder, and renames `docs/db schema` to `docs/data-model.md` with `git mv`.
- Adds a single-file JSON data store (`src/store/`) backed by `DATA_FILE` (default `data/db.json`, auto-creating `data/` which remains git-ignored). It holds all 17 collections plus `counters: { bill_no: 0 }`, fills in missing collections from older files, and fails loudly without overwriting if the file is corrupted.
- Serves `read(collectionName)` from memory as a deep copy (`structuredClone`) so callers cannot accidentally mutate live state, and throws on unknown collection names.
- Runs all writes through `transaction(fn)` using `async-mutex` (one write at a time) and `write-file-atomic` (safe temp-file-then-rename writes). Changes happen on a deep-copied draft and only replace in-memory state after the disk write succeeds, so thrown errors or failed writes leave both memory and disk untouched.
- Adds `src/utils/id.js` (`generateId()` using `crypto.randomUUID()`) for server-side UUIDs.
- Updates `src/server.js` to run `await store.init()` before listening and handle `SIGTERM`/`SIGINT` gracefully by closing the HTTP server and waiting for any running transaction to finish before exiting.

How to test it:

- Run `cd server`
- Run `npm test`
- Run `npm run lint`
- Run `npm run format:check`
- Start the server with `npm start` (or `npm run dev` with `.env`) and confirm `data/db.json` is created automatically, then press `Ctrl+C` to observe graceful shutdown.

Assumptions:

- Money values remain integer pesewas and IDs are server-generated UUIDs.
- Repositories and domain services in later stages will read via `store.read(...)` and make multi-collection updates inside a single `store.transaction(...)`.

## 2026-11-30 — Stage 4: Brands template feature

Files created:

- server/src/schemas/brand.schema.js
- server/src/repositories/brand.repository.js
- server/src/services/brand.service.js
- server/src/controllers/brand.controller.js
- server/src/routes/brand.routes.js
- server/tests/brands.test.js

Files changed:

- server/src/app.js
- server/src/routes/index.js
- docs/dev-log/jude.md

Files removed:

- None

What it does:

- Implements the full layered `/api/v1/brands` feature (`POST /brands`, `GET /brands`, `GET /brands/:id`, `PATCH /brands/:id`) as the copyable template for every future resource.
- Uses `docs/data-model.md` fields (`brand_id`, `name`, `active`) with Zod 4 validation (`z.strictObject`, `z.uuid`, `error`, `?active=true|false` boolean transform) and no DELETE endpoint.
- Keeps data access (`brand.repository.js`), business rules (`brand.service.js`), and HTTP handling (`brand.controller.js`) cleanly separated, with case-insensitive uniqueness checks running inside `store.transaction()`.
- Adds a step-by-step "How to copy this template for a new resource" guide at the top of `src/services/brand.service.js`.
- Updates `createApp({ store })` and `createApiRouter({ store })` to accept an optional store instance so Supertest suites can use isolated temporary data files.
- Adds Supertest integration tests in `tests/brands.test.js` covering create, validation errors, case-insensitive 409 conflicts, list/filter, get by ID, 404s, patch name/active/conflicts/empty body, and disk persistence across store reloads.

How to test it:

- Run `cd server`
- Run `npm test`
- Run `npm run lint`
- Run `npm run format:check`
- Start the server with `npm start` and exercise `/api/v1/brands` with `curl`.

Assumptions:

- Brands are never deleted; setting `active: false` via `PATCH` hides a brand instead.
- Teammates will copy this exact 5-file + test pattern for `levels`, `suppliers`, `customers`, and other resources.

## 2026-11-30 — Stage 5: Automation and shared helpers

Files created:

- server/tests/helpers/testApp.js
- server/.husky/pre-commit
- .github/workflows/ci.yml
- server/scripts/seed/brands.seed.js
- server/scripts/seed/index.js

Files changed:

- server/tests/brands.test.js
- server/package.json
- server/package-lock.json
- server/README.md
- docs/dev-log/jude.md

Files removed:

- None

What it does:

- Adds a shared `createTestApp()` helper in `server/tests/helpers/testApp.js` so every resource test suite gets an isolated temp-file store and Express app in one line, and refactors `server/tests/brands.test.js` to use it.
- Adds Husky (`^9.1.7`) and `lint-staged` (`^17.6.3`) as dev dependencies with `server/.husky/pre-commit` so every `git commit` from the repo root automatically runs Prettier (`--write`) and ESLint (`--fix`) on staged files in `server/`. The `prepare` script (`cd .. && husky server/.husky || true`) installs the hook automatically when teammates run `cd server && npm install` after cloning, and exits cleanly without failing when `.git` is absent (such as in CI or non-git builds).
- Adds `.github/workflows/ci.yml` at the repository root to run `npm ci`, `npm run lint`, `npm run format:check`, `npm test`, and `npm audit --omit=dev --audit-level=high` inside `server/` on PRs and pushes to `main` and `dev`, across Node 22.13.0 and current LTS.
- Adds modular sample data seeding via `npm run seed` (`scripts/seed/index.js` + `scripts/seed/brands.seed.js`) using the real brand service, refusing when the data file already has data unless `--force` is passed.
- Updates `server/README.md` with the Scripts list, `DATA_FILE` env var, and pre-commit hook explanation.

How to test it:

- Run `cd server`
- Run `npm test`
- Run `npm run lint`
- Run `npm run format:check`
- Run `npm run seed` once (adds sample brands), then run `npm run seed` a second time (refuses because data already exists).
- After cloning the repo, a teammate runs `cd server && npm install`, which triggers the `prepare` script and sets Git's `core.hooksPath` to `server/.husky/_` automatically.

Assumptions:

- `server/.husky/pre-commit` is committed with executable permissions (`chmod +x`), while Husky's generated `server/.husky/_/` folder remains git-ignored.
- Teammates will add future resource seeders by copying `scripts/seed/brands.seed.js` and registering them in `SEEDERS` inside `scripts/seed/index.js`.

## 2026-11-30 — Stage 6: Latest-cost data model update and shared AI guide

Files created:

- server/AI_GUIDE.md

Files changed:

- docs/data-model.md
- docs/dev-log/jude.md

Files removed:

- None

What it does:

- Updates `docs/data-model.md` from average cost (v3) to latest cost (v4): renames `product.average_cost` to `product.latest_cost`, removes the average-cost blending formula, documents that deliveries replace `latest_cost` and sales copy `latest_cost` into `sale_item.unit_cost`, updates stock value to `quantity × latest_cost`, adds a note that sale profit is approximate when supplier prices change, and keeps the supplier debt rule unchanged.
- Adds `server/AI_GUIDE.md` (under 200 lines) as the shared playbook for junior teammates and AI assistants, grounded directly in `src/`, `tests/`, `scripts/seed/`, and the `brands` template slice.

How to test it:

- Review `git diff docs/data-model.md` and confirm no references to average cost remain.
- Read `server/AI_GUIDE.md` and verify all 11 sections match the real codebase.
- Run `cd server && npm run format:check` and confirm it passes.

Assumptions:

- No runtime code or packages were changed in this stage.
- Future implementation of deliveries, sales, and stock value calculations will follow the v4 latest-cost rules in `docs/data-model.md`.

## 2026-11-30 — Stage 6 follow-up: Refine server/AI_GUIDE.md

Files created:

- None

Files changed:

- server/AI_GUIDE.md
- docs/dev-log/jude.md

What it does:

- Clarifies `server/AI_GUIDE.md` with UTC ISO date format, in-transaction foreign-key reference checks (`400 VALIDATION_ERROR`), step 9 for resource seed scripts, tighter lane rules (allowing the one line in `scripts/seed/index.js`, protecting `docs/data-model.md`, and forbidding unsolicited refactoring), a dedicated Git Workflow section, and a final `npm run format` + `npm run format:check` step in Definition of Done.

How to test it:

- Run `cd server && npm run format && npm run format:check` and confirm `server/AI_GUIDE.md` stays under 200 lines.

## 2026-11-30 — Stage 7: Shopkeeper authentication and CORS allowlist

Files created:

- server/src/config/env.js
- server/src/utils/password.js
- server/scripts/hash-password.js
- server/src/middleware/requireAuth.js
- server/src/schemas/auth.schema.js
- server/src/services/auth.service.js
- server/src/controllers/auth.controller.js
- server/src/routes/auth.routes.js
- server/tests/auth.test.js

Files changed:

- server/package.json
- server/package-lock.json
- server/.env.example
- server/src/utils/logger.js
- server/src/routes/index.js
- server/src/app.js
- server/src/server.js
- server/tests/helpers/testApp.js
- server/tests/brands.test.js
- server/tests/app.test.js
- server/AI_GUIDE.md
- server/README.md
- docs/dev-log/jude.md

Files removed:

- None

What it does:

- Adds single-shopkeeper authentication using `jsonwebtoken` (HS256 only) and Node's built-in `crypto.scrypt` with random salts and `timingSafeEqual` verification, plus `npm run hash-password` (`scripts/hash-password.js`) to generate `SHOP_PASSWORD_HASH`.
- Adds `POST /api/v1/auth/login` (rate-limited with `express-rate-limit` to 10 attempts per 15 minutes per IP, returning `429 RATE_LIMITED` in our standard error shape, and running scrypt even on unknown usernames so timing and the `401 UNAUTHORIZED` message match) and `GET /api/v1/auth/me`.
- Mounts `requireAuth` once in `src/routes/index.js` so every route under `/api/v1` except `GET /health` and `POST /auth/login` is protected automatically.
- Replaces open `cors()` with an allowlist built from `CORS_ORIGIN` (default `http://localhost:5173`), redacts `req.headers.authorization` in Pino logs, and refuses to start outside test mode if `JWT_SECRET` is missing or shorter than 32 characters.
- Extends `createTestApp()` to return `authHeader`, updates `tests/brands.test.js` and `tests/app.test.js`, adds `tests/auth.test.js`, and updates `server/AI_GUIDE.md`, `server/README.md`, and `server/.env.example`.

How to test it:

- Run `cd server`
- Run `npm test`
- Run `npm run lint`
- Run `npm run format:check`
- Generate a password hash with `npm run hash-password -- "your-password"` and set `JWT_SECRET`, `SHOP_USERNAME`, and `SHOP_PASSWORD_HASH` in `.env`, then test `POST /api/v1/auth/login` and `GET /api/v1/auth/me`.

## 2026-12-01 — Stage 8: Deliveries (stock in from suppliers)

- **Files created or changed:** `server/src/schemas/delivery.schema.js`, `server/src/repositories/delivery.repository.js`, `server/src/services/delivery.service.js`, `server/src/controllers/delivery.controller.js`, `server/src/routes/delivery.routes.js`, `server/src/routes/index.js`, `server/tests/deliveries.test.js`, `server/README.md`, `docs/data-model.md`, `docs/dev-log/jude.md`
- **Decisions and why:**
  - Kept deliveries strictly append-only (`POST /api/v1/deliveries`, `GET /api/v1/deliveries`, `GET /api/v1/deliveries/:delivery_id`, no `PUT`/`PATCH`/`DELETE`) so stock and cost history stay auditable; corrections happen later through supplier returns and stock adjustments.
  - Ran all supplier checks, product checks (exists, active, belongs to the delivery's supplier per Rule 3), duplicate line checks, stock increases, `latest_cost` replacements, and inserts inside ONE `store.transaction()` so any failure rolls back completely.
  - Computed delivery `total` on the server in integer pesewas and used `z.strictObject` so client-supplied totals or unknown fields are rejected with `400`.
  - Returned paginated list responses as `{ data: [...], meta: { page, limit, total, total_pages } }` sorted newest-first, with `limit` defaulting to `20` and capped at `100`.
  - Added "A new product starts with `quantity = 0` and `latest_cost = 0`." to `docs/data-model.md`.

## 2026-12-01 — Stage 7b: Security hardening of auth and API layer

Files created:

- server/src/middleware/rateLimit.js

Files changed:

- server/src/config/env.js
- server/src/controllers/auth.controller.js
- server/src/middleware/requireAuth.js
- server/src/routes/auth.routes.js
- server/src/routes/index.js
- server/src/app.js
- server/tests/helpers/testApp.js
- server/tests/auth.test.js
- server/.env.example
- server/README.md
- docs/dev-log/jude.md

Files removed:

- None

What it does:

- Logs every failed login and every rejected token at `warn` level with Pino (`request_id`, `ip`, and a short `reason`), never logging passwords or tokens.
- Adds a general `/api/v1` rate limiter (default 300 requests/minute per IP) alongside the stricter login limiter (default 10 attempts/15 minutes per IP), both configurable via `RATE_LIMIT_MAX` and `LOGIN_RATE_LIMIT_MAX` and returning `429 RATE_LIMITED` in our standard error shape.
- Adds `TRUST_PROXY` (default `false`) applied via `app.set('trust proxy', ...)` so per-IP rate limiting works accurately behind hosting reverse proxies.
- Enforces strict startup validation when `NODE_ENV=production`: refuses to start unless `JWT_SECRET` (32+ chars), `CORS_ORIGIN`, and `SHOP_PASSWORD_HASH` are all explicitly set.
- Adds a "Security notes" section to `server/README.md` covering what is protected and known limits, updates `server/.env.example`, and adds tests for warn-level auth logging without secrets, general 429 rate limiting, and production startup checks.

How to test it:

- Run `cd server`
- Run `npm test`
- Run `npm run lint`
- Run `npm run format:check`

## 2026-12-01 — Logging cleanup and login rate-limit refinement

- **Files created or changed:** `server/package.json`, `server/package-lock.json`, `server/src/app.js`, `server/src/middleware/rateLimit.js`, `server/tests/auth.test.js`, `server/README.md`, `docs/dev-log/jude.md`
- **Decisions and why:**
  - Added `pino-pretty` as a devDependency only and piped `npm run dev` through it so local logs are readable while `npm start` keeps printing raw JSON for production.
  - Added compact `pino-http` serializers (`req: { id, method, url, ip }`, `res: { statusCode }`, keeping `responseTime` and `Authorization` redaction) and logged healthy `GET /api/v1/health` checks at `debug` level so routine uptime pings do not flood info logs (failed health checks still log normally).
  - Exempted `GET /api/v1/health` from the general `/api/v1` rate limiter for hosting uptime probes, and set `skipSuccessfulRequests: true` on the login limiter so only failed login attempts count toward the 10-attempt lockout.
- **How to test:** Run `cd server && npm test && npm run lint && npm run format:check`.

## 2026-12-01 — Stage 9: Supplier payments, supplier returns, and supplier balances

- **Files created or changed:** `server/src/schemas/supplierPayment.schema.js`, `server/src/schemas/supplierReturn.schema.js`, `server/src/schemas/supplierBalance.schema.js`, `server/src/repositories/supplierBalance.repository.js`, `server/src/repositories/supplierPayment.repository.js`, `server/src/repositories/supplierReturn.repository.js`, `server/src/services/supplierBalance.service.js`, `server/src/services/supplierPayment.service.js`, `server/src/services/supplierReturn.service.js`, `server/src/controllers/supplierPayment.controller.js`, `server/src/controllers/supplierReturn.controller.js`, `server/src/controllers/supplierBalance.controller.js`, `server/src/routes/supplierPayment.routes.js`, `server/src/routes/supplierReturn.routes.js`, `server/src/routes/supplierBalance.routes.js`, `server/src/routes/index.js`, `server/tests/supplierMoney.test.js`, `server/README.md`, `docs/dev-log/jude.md`
- **Decisions and why:**
  - Followed `docs/data-model.md` as the source of truth: kept `supplier_return` single-product (`return_id`, `product_id`, `quantity`, `unit_cost`, `reason`, `returned_at`) with supplier derived from `product.supplier_id`, kept `payment_id` and `return_id` as PKs and route params, and made `reason` optional (trimmed, max 250 chars).
  - Placed supplier balance calculation (`total_delivered - total_paid - total_returned`) in one reusable function `computeSupplierBalanceFromData()` inside `supplierBalance.service.js`, used both on `store.read` snapshots (for balance endpoints and future reports) and on `draft` inside `supplierPayment.service.js`'s transaction to prevent concurrent overpayments.
  - Registered `GET /api/v1/suppliers/balances` before `GET /api/v1/suppliers/:supplier_id/balance` so `/balances` is never treated as a supplier ID.
  - Kept payments and returns strictly append-only (no `PUT`, `PATCH`, or `DELETE`) and left `product.latest_cost` untouched on supplier returns.
- **How to test:** Run `cd server && npm test && npm run lint && npm run format:check`.

## 2026-12-01 — Stage 10: Sales (point of sale core)

- **Files created or changed:** `server/src/schemas/sale.schema.js`, `server/src/repositories/sale.repository.js`, `server/src/services/sale.service.js`, `server/src/controllers/sale.controller.js`, `server/src/routes/sale.routes.js`, `server/src/routes/index.js`, `server/tests/sales.test.js`, `server/README.md`, `docs/data-model.md`, `docs/dev-log/jude.md`
- **Decisions and why:**
  - Validated `Idempotency-Key` (UUID) in `sale.schema.js` via `validate(saleIdempotencyHeaderSchema, 'headers')` so controllers read only `req.validated.*`, and stored `idempotency_key` on the `sale` record (documented in `docs/data-model.md`).
  - Checked idempotency, product stock, customer status, `counters.bill_no` increment (`B-000001`), stock deduction, and inserts inside ONE `store.transaction()` so failed sales never waste a bill number, concurrent last-unit sales cannot oversell, and concurrent retries with the same `Idempotency-Key` create exactly one sale (`201` first, `200` on matching replay with sorted lines, `422` on payload mismatch).
  - Copied `product.selling_price` into `sale_item.unit_price` and `product.latest_cost` into `sale_item.unit_cost` at sale time so later price or cost changes never alter past receipts or profit calculations.
  - Made `amount_paid` optional (defaulting to full `total` for walk-in cash sales), rejected `amount_paid > total` (`400`), and required an active `customer_id` whenever `amount_paid < total` (credit sale). Left `payment_method` out because `docs/data-model.md` does not include it yet.
- **How to test:** Run `cd server && npm test && npm run lint && npm run format:check`.

## 2026-12-01 — Stage 11: Customer payments, balances, and credit-limit warning

- **Files created or changed:** `server/src/schemas/customerPayment.schema.js`, `server/src/schemas/customerBalance.schema.js`, `server/src/repositories/customerBalance.repository.js`, `server/src/repositories/customerPayment.repository.js`, `server/src/services/customerBalance.service.js`, `server/src/services/customerPayment.service.js`, `server/src/controllers/customerPayment.controller.js`, `server/src/controllers/customerBalance.controller.js`, `server/src/routes/customerPayment.routes.js`, `server/src/routes/customerBalance.routes.js`, `server/src/services/sale.service.js`, `server/src/controllers/sale.controller.js`, `server/src/routes/index.js`, `server/tests/customerCredit.test.js`, `server/README.md`, `docs/dev-log/jude.md`
- **Decisions and why:**
  - Placed customer balance calculation in one reusable pure function `computeCustomerBalanceFromData()` (`customerBalance.service.js`) with a single `totalCreditReturns = 0` hook ready for Stage 12 customer returns, shared by balance endpoints, customer payments, and the sale credit-limit warning.
  - Allowed customer payments for any existing customer (active or inactive) up to `balance_owed` inside ONE `store.transaction()` so inactive debtors can still settle balances and concurrent overpayments cannot race (`409 CONFLICT` with balance in message).
  - Included every customer (active or inactive) with a non-zero balance in `GET /api/v1/customers/balances` with an `active` boolean, and registered `/balances` before `/:customer_id/balance` so it is never swallowed as an ID.
  - Added a non-blocking `warnings: [{ code: 'CREDIT_LIMIT_EXCEEDED', message, credit_limit, balance_owed }]` response field to `POST /api/v1/sales` when a credit sale pushes a customer with a `credit_limit` over their limit, omitting `warnings` when none apply and on `200` idempotent replays.
- **How to test:** Run `cd server && npm test && npm run lint && npm run format:check`.

## 2026-12-01 — Stage 12: Credit-limit 0 fix, sale returns, and stock adjustments

- **Files created or changed:** `server/src/schemas/saleReturn.schema.js`, `server/src/repositories/saleReturn.repository.js`, `server/src/services/saleReturn.service.js`, `server/src/controllers/saleReturn.controller.js`, `server/src/routes/saleReturn.routes.js`, `server/src/schemas/stockAdjustment.schema.js`, `server/src/repositories/stockAdjustment.repository.js`, `server/src/services/stockAdjustment.service.js`, `server/src/controllers/stockAdjustment.controller.js`, `server/src/routes/stockAdjustment.routes.js`, `server/src/repositories/customerBalance.repository.js`, `server/src/services/customerBalance.service.js`, `server/src/services/customerPayment.service.js`, `server/src/services/sale.service.js`, `server/src/routes/index.js`, `server/tests/returnsAdjustments.test.js`, `server/README.md`, `docs/data-model.md`, `docs/dev-log/jude.md`
- **Decisions and why:**
  - Verified explicit `null`/`undefined` checks for `credit_limit` in `sale.service.js` and `customerBalance.service.js` so `credit_limit === 0` warns on any credit balance > 0 while `null`/`undefined` never warns.
  - Added `refund_total`, `credit_applied`, and `cash_refunded` to `sale_return` (approved and documented in `docs/data-model.md`) so the refund split is permanently recorded at return time and plugged `credit_applied` into the single `totalCreditReturns` hook in `computeCustomerBalanceFromData()`.
  - Enforced cumulative return limits, restocking without touching `latest_cost`, and original `sale_item.unit_price` refunds inside ONE `store.transaction()`.
  - Implemented `stock_adjustment` with signed non-zero integer `quantity`, strict reason enum (`"damaged" | "lost" | "stocktake"`), non-negative stock guard (`409`), and server-snapshotted `unit_cost = product.latest_cost`.
- **How to test:** Run `cd server && npm test && npm run lint && npm run format:check`.

## 2026-12-01 — Stage 13: Read-only reports and dashboard

- **Files created or changed:** `server/src/utils/dates.js`, `server/src/schemas/report.schema.js`, `server/src/repositories/report.repository.js`, `server/src/services/report.service.js`, `server/src/controllers/report.controller.js`, `server/src/routes/report.routes.js`, `server/src/routes/index.js`, `server/tests/reports.test.js`, `server/README.md`, `docs/dev-log/jude.md`
- **Decisions and why:**
  - Added a shared UTC date helper (`src/utils/dates.js`) for inclusive UTC day/month boundaries and gap-free period bucketing (Ghana is UTC+0, so UTC days match local days).
  - Kept all 6 report endpoints strictly read-only (`GET` only, single synchronous `reportRepository.readSnapshot()` per request) and built single-pass Map lookups for `sale_item` rows so cost scales linearly.
  - Reused `computeSupplierBalanceFromData()` and `computeCustomerBalanceFromData()` inside `computeDebts()` (summing only positive balances across active and inactive accounts) and composed `computeDashboard()` directly from the other pure report functions.
  - Kept every monetary figure in integer pesewas with no floats, and exported all pure report calculation functions for direct unit testing alongside Supertest HTTP tests.
- **How to test:** Run `cd server && npm test && npm run lint && npm run format:check`.

## 2026-12-02 — Stage 14: Backend hardening and cleanup

- **Files created or changed:** `.github/dependabot.yml`, `.github/workflows/ci.yml`, `.github/pull_request_template.md`, `server/.gitignore`, `server/package.json`, `server/scripts/backup.js`, `server/src/utils/dates.js`, `server/src/utils/pagination.js`, `server/src/schemas/date.schema.js`, `server/src/schemas/delivery.schema.js`, `server/src/schemas/sale.schema.js`, `server/src/schemas/supplierPayment.schema.js`, `server/src/schemas/customerPayment.schema.js`, `server/src/schemas/supplierReturn.schema.js`, `server/src/schemas/saleReturn.schema.js`, `server/src/schemas/stockAdjustment.schema.js`, `server/src/schemas/report.schema.js`, `server/src/services/delivery.service.js`, `server/src/services/sale.service.js`, `server/src/services/supplierPayment.service.js`, `server/src/services/supplierReturn.service.js`, `server/src/services/customerPayment.service.js`, `server/src/services/saleReturn.service.js`, `server/src/services/stockAdjustment.service.js`, `server/src/services/report.service.js`, `server/tests/dates.test.js`, `server/tests/pagination.test.js`, `server/tests/backup.test.js`, `server/tests/futureDates.test.js`, `server/AI_GUIDE.md`, `server/README.md`, `docs/dev-log/jude.md`
- **Decisions and why:**
  - Consolidated all duplicate date parsing and normalization helpers into `src/utils/dates.js` (`toUtcTimestamp`, `normalizeToUtcIso`, `isNotTooFarInFuture`) and all manual pagination math into `src/utils/pagination.js` (`paginate()`).
  - Refactored `listDeliveries`, `listSales`, `listSupplierReturns`, and `computeLowStock` to filter, sort, and slice raw records before assembling response objects or line totals so unreturned pages do no extra work.
  - Added a shared Zod helper (`pastOrPresentIsoDateSchema` in `src/schemas/date.schema.js`) applied across all 7 timestamped write endpoints to reject timestamps more than 5 minutes in the future with `400 VALIDATION_ERROR` while allowing slight clock skew and past dates.
  - Hardened `.github/workflows/ci.yml` (`permissions: contents: read`, `concurrency` with `cancel-in-progress: true`, `timeout-minutes: 10`, `persist-credentials: false`, and live-verified 40-char commit SHAs for `actions/checkout` and `actions/setup-node`), added `.github/dependabot.yml` for weekly grouped updates, and added `.github/pull_request_template.md`.
  - Added `server/scripts/backup.js` (`npm run backup`) to copy `DATA_FILE` to colon-free UTC filenames in `server/backups/`, validate JSON before succeeding, prune to the newest 14 backups, and keep `backups/` git-ignored.
- **How to test:** Run `cd server && npm test && npm run lint && npm run format && npm run format:check`.

## 2026-12-29 — Review fixes F1, F4 and F6

- **Files created or changed:** `server/.env.example`, `server/README.md`, `server/AI_GUIDE.md`, `server/src/config/env.js`, `server/src/middleware/requireAuth.js`, `server/src/middleware/errorHandler.js`, `server/src/routes/index.js`, `server/src/schemas/limits.schema.js` (new), `server/src/utils/money.js` (new), `server/src/schemas/delivery.schema.js`, `server/src/schemas/sale.schema.js`, `server/src/schemas/customerPayment.schema.js`, `server/src/schemas/supplierPayment.schema.js`, `server/src/schemas/saleReturn.schema.js`, `server/src/schemas/supplierReturn.schema.js`, `server/src/schemas/stockAdjustment.schema.js`, `server/src/services/delivery.service.js`, `server/src/services/sale.service.js`, `server/tests/auth.test.js`, `server/tests/app.test.js`, `server/tests/limits.test.js` (new), `docs/dev-log/jude.md`
- **Decisions and why:**
  - F1: `.env.example` no longer ships a usable `JWT_SECRET`; the old placeholder was 51 characters, passed the length check, and let anyone forge tokens. Production now refuses the old placeholder, the test fallback secret and anything that reads like a placeholder, and the error message prints the command that generates a random secret. Development still accepts an old `.env` so local setups keep working. `requireAuth` also passes `maxAge: JWT_EXPIRES_IN`, so a token without an `exp` claim cannot live forever.
  - F4: One shared set of limits (`MAX_QUANTITY` 100000, `MAX_MONEY_PESEWAS` GH₵10,000,000, `MAX_LINES` 500) on every quantity, money field and lines array, so a barcode scanned into a quantity field is rejected. Deliveries and sales also check that their computed totals (and a delivery's resulting stock value) stay exact integers.
  - F6: `errorHandler` now maps framework 4xx errors to `413 PAYLOAD_TOO_LARGE`, `415 UNSUPPORTED_MEDIA_TYPE` or `400 BAD_REQUEST` with fixed messages instead of a misleading `500` and an error-level log line.
- **How to test:** `cd server && npm test && npm run lint && npm run format:check`. New cases: `tests/limits.test.js`, the last three cases in `tests/auth.test.js`, and the last four cases in `tests/app.test.js`.

## 2026-12-29 — Review fix F3: Idempotency-Key on every money and stock write

- **Files created or changed:** `server/src/schemas/idempotency.schema.js` (new), `server/src/services/idempotency.js` (new), `server/src/schemas/sale.schema.js`, `server/src/routes/{customerPayment,supplierPayment,delivery,saleReturn,supplierReturn,stockAdjustment}.routes.js`, the matching six controllers, services and repositories, `server/tests/idempotency.test.js` (new), `server/tests/{customerCredit,deliveries,futureDates,limits,reports,returnsAdjustments,supplierMoney}.test.js`, `server/README.md`, `server/AI_GUIDE.md`, `docs/data-model.md`, `docs/dev-log/jude.md`
- **Decisions and why:**
  - Made `Idempotency-Key` required (not optional) on customer payments, supplier payments, deliveries, sale returns, supplier returns and stock adjustments, the same as sales. On mobile data a request often succeeds while its response is lost; without a key the retry recorded the payment, delivery or refund twice. Required keys mean no client can forget them, and no front end exists yet that this breaks.
  - The key check runs first inside the transaction, before any business rule. Otherwise a retried payment that cleared the whole balance would fail the overpayment check with `409` instead of telling the client it was already saved.
  - Replays return `200` with the original record; reusing a key with different details returns `422`. An omitted date on a retry counts as the same request; delivery lines match regardless of order.
  - Keys are scoped to each collection (one key per endpoint), stored as `idempotency_key`, and shown in the response, matching sales.
- **How to test:** `cd server && npm test && npm run lint && npm run format:check`. New cases are in `tests/idempotency.test.js`; existing POST tests now send `Idempotency-Key`.

## 2026-12-29 — Review fix F2: master-data endpoints and seed data

- **Files created or changed:** `server/src/{schemas,repositories,services,controllers,routes}/` for `supplier`, `customer`, `level`, `attribute` and `product` (new), `server/src/repositories/collection.repository.js`, `server/src/schemas/common.schema.js`, `server/src/services/masterData.js`, `server/src/utils/text.js` (new), `server/src/routes/index.js`, `server/scripts/seed/masterData.seed.js` (new), `server/scripts/seed/index.js`, `server/tests/masterData.test.js` (new), `server/README.md`, `server/AI_GUIDE.md`, `docs/data-model.md`, `docs/dev-log/jude.md`
- **Decisions and why:**
  - Added suppliers, customers, levels, attributes (with values) and products, following the brands template: `POST`, `GET` list, `GET /:id`, `PATCH`, and no `DELETE` (hide with `active: false`). Without them no supplier, product or customer could be created through the API, so every shop workflow was blocked.
  - Products expose the Point of Sale search (`q`, filters, paging) and an exact `GET /products/by-barcode/:barcode` for scanners. Responses include level, brand and attribute names so the till needs no extra calls.
  - Product `quantity` and `latest_cost` are never accepted: stock only moves through deliveries, sales, returns and adjustments, so every unit has a record. `type` and `supplier_id` are fixed after creation, because supplier debt for supplier returns is derived through `product.supplier_id`.
  - Rule 4 uniqueness counts inactive products and compares names ignoring case, accents and spacing. Pasted invisible characters are stripped, so "Bic" and "Bic\u200b" cannot both exist.
  - Customer names are not unique (two "Kofi"s are normal); phone search matches on digits.
  - Added `active` to levels, attributes and attribute values, matching every other pick list.
  - `npm run seed` now creates realistic sample data through the real services, including one opening-stock delivery per supplier, and `--force` re-runs never double anything.
- **How to test:** `cd server && npm test && npm run lint && npm run format:check`. The last test in `tests/masterData.test.js` runs a whole shop day through the API only.

## 2026-12-29 — Review fix F5: field-mappable error details

- **Files created or changed:** `server/src/errors/AppError.js`, `server/src/errors/fieldErrors.js` (new), `server/src/middleware/errorHandler.js`, `server/src/middleware/validate.js`, every route file that checked more than one part of the request, the sale, delivery, payment, return, adjustment, product, supplier, level, brand and attribute services, `server/src/services/idempotency.js`, `server/tests/errorDetails.test.js` (new), `server/README.md`, `server/AI_GUIDE.md`, `docs/dev-log/jude.md`
- **Decisions and why:**
  - Kept `error.code` and `error.message` exactly as before and added `error.details: [{ field, location, code, message, ...data }]`. Existing clients and tests keep working, and a form can now put each problem next to its input without parsing an English string.
  - Detail codes are stable UPPER_SNAKE values (Zod issue codes upper-cased, plus business codes such as `INSUFFICIENT_STOCK` with `available`, `EXCEEDS_BALANCE` with `balance_owed`, `REQUIRED_FOR_CREDIT`). The front end owns the shopkeeper-facing wording, keyed on the code, so wording can change without breaking clients.
  - Kept the top-level code broad (`VALIDATION_ERROR`, `CONFLICT`) instead of inventing one top-level code per case, which would have been a breaking change for every client; the specific reason lives in `details[].code`.
  - Sales and deliveries now report every bad line in one response, so the shopkeeper fixes the whole cart at once instead of one error per tap.
  - `validateRequest()` checks headers, URL, query and body in one pass, so a missing `Idempotency-Key` no longer hides the body errors.
  - A body sent without `Content-Type: application/json` now says so, instead of the Zod text "expected object, received undefined".
- **How to test:** `cd server && npm test && npm run lint && npm run format:check`. New cases are in `tests/errorDetails.test.js`.

## 2026-12-29 — Review fix F7: Point of Sale gaps

- **Files created or changed:** `server/src/services/sale.service.js`, `server/src/services/saleVoid.service.js` (new), `server/src/controllers/sale.controller.js`, `server/src/routes/sale.routes.js`, `server/src/routes/index.js`, `server/src/schemas/sale.schema.js`, `server/src/services/saleReturn.service.js`, `server/src/services/report.service.js`, `server/src/store/jsonStore.js` (new `sale_void` collection), `server/src/config/env.js`, `server/.env.example`, `server/tests/pointOfSale.test.js` (new), `server/tests/{sales,customerCredit,returnsAdjustments,reports}.test.js`, `server/README.md`, `docs/data-model.md`, `docs/dev-log/jude.md`
- **Decisions and why:**
  - `POST /sales/preview` prices and checks a cart with the same code path as `POST /sales`, on a read snapshot, and writes nothing. It returns `200` with every problem, so the till can show out-of-stock lines and the credit warning before Pay.
  - **Behaviour change:** an over-limit credit sale is now refused (`409 CREDIT_LIMIT_EXCEEDED`) until the request carries `confirm_credit_limit: true`. Before, the sale was already saved when the warning arrived, so Rule 6's "the shopkeeper can confirm" was impossible. Changed now, while no front end depends on the old behaviour.
  - Sale responses add `product_name`, `customer_name`, `balance_due`, `voided` and `voided_at`, and no longer include `unit_cost` (the buying price), so a printed payload cannot reveal the margin. Reports still read `unit_cost` from the stored line. The product name is copied onto the stored line at sale time, so a later rename does not change old receipts.
  - `GET /sales/:sale_id/receipt` returns print-ready data, with the shop header from `SHOP_NAME`, `SHOP_ADDRESS` and `SHOP_PHONE` and the customer's current balance.
  - `POST /sales/:sale_id/void` undoes a mistaken sale in one write: a `sale_return` with `kind: "void"` for each unit not already returned, the normal refund split, and a `sale_void` record. Reports show `voids_total` apart from `returns_total`, so the day's report no longer shows returns that never happened. Correcting a wrong customer or payment type is now: void, then ring it up again.
- **How to test:** `cd server && npm test && npm run lint && npm run format:check`. New cases are in `tests/pointOfSale.test.js`.

## 2026-12-29 — Review fix F8: write and read cost of the JSON store

- **Files created or changed:** `server/src/store/jsonStore.js`, `server/src/services/{sale,customerPayment,supplierPayment,delivery,saleReturn,supplierReturn,stockAdjustment}.service.js`, `server/scripts/benchmark.js` (new), `server/package.json` (`npm run bench`), `server/tests/store.test.js`, `server/tests/{customerCredit,supplierMoney,reports,returnsAdjustments,sales}.test.js`, `server/AI_GUIDE.md`, `server/README.md`, `docs/data-model.md`, `docs/dev-log/jude.md`
- **Decisions and why:**
  - The store keeps records **frozen and shared** (structural sharing, as in Immer or Redux). A transaction gets a draft whose collections are shallow-copied only when first touched, so a sale no longer deep-clones the whole database. Records a transaction adds are copied and frozen on commit, so a kept reference cannot change stored data. Rollback still works: nothing is swapped in until the file is written.
  - `read()` returns a new array of frozen records instead of a deep copy of the whole collection.
  - The file is written as **compact JSON** (about 25% smaller), and the store caches each collection's JSON text: unchanged collections reuse it, and a pure append (sales, payments, returns) only serializes the new records.
  - **Rule change for code:** a stored record must be replaced, never edited in place; editing throws a `TypeError` and rolls back. Every repository already worked this way; five test helpers that edited records directly were updated.
  - The seven list endpoints parsed each date twice per comparison inside `sort`; they now parse it once per record.
  - Measured at 100,000 two-line sales (`npm run bench`): one sale 600–790 ms → 180 ms, `GET /sales` 340–390 ms → 37 ms, dashboard 450–570 ms → 153 ms. The cost is about 55 MB more memory at rest for the cached text; both versions run in a 384 MB heap.
  - What remains is writing the whole file on each change (about 120 ms at 55 MB). SQLite behind the existing repositories is the fix for that, and stays the open storage decision.
- **How to test:** `cd server && npm test && npm run lint && npm run format:check && npm run bench`.

## 2026-12-29 — Review fix F9: setup and examples that work as written

- **Files changed:** `README.md`, `server/README.md`, `server/.env.example`, `server/scripts/hash-password.js`, `docs/dev-log/jude.md`
- **Decisions and why:**
  - The root README now has the real setup: Node 22.13.0+, `cp .env.example .env`, the two secrets, `seed`, `dev` and a health check, then points to `server/README.md`. Before, `npm start` crashed on the missing `JWT_SECRET` and step 3 went to a `client/` folder that does not exist; it is now listed as not started. The "test checklist" that never existed is removed.
  - The server README's sale example used a placeholder product UUID and could not succeed. It is replaced by a "Your first sale" walkthrough (log in, scan a seeded barcode, preview, sell, receipt) that needs only `curl` and `node` and prints the server's error code if a step fails. It was run as written on a fresh copy with a throwaway `.env` and data file.
  - `npm run hash-password` now asks for the password twice at a hidden prompt (at least 8 characters), so it is not saved in shell history or visible in the process list. Piped input works for scripts; an argument still works, with a warning.
  - The error-code table gains `CREDIT_LIMIT_EXCEEDED`, `ALREADY_VOIDED` and `NOTHING_TO_VOID` from F7.
- **How to test:** follow the root README on a fresh clone, then run the walkthrough block in `server/README.md` with your password.

## 2026-12-29 — Review fix F10: one list shape and one inactive-record rule

- **Files created or changed:** `server/src/services/{brand,level,attribute,customerBalance,supplierBalance,report,supplierReturn,stockAdjustment,sale}.service.js`, `server/src/controllers/{brand,level,attribute,customerBalance,supplierBalance,report}.controller.js`, `server/src/schemas/{brand,level,attribute,customerBalance,supplierBalance,report}.schema.js`, `server/src/routes/{customerBalance,supplierBalance}.routes.js`, `server/tests/consistency.test.js` (new), `server/tests/{customerCredit,supplierMoney,reports,returnsAdjustments}.test.js`, `server/README.md`, `server/AI_GUIDE.md`, `docs/data-model.md`, `docs/dev-log/jude.md`
- **Decisions and why:**
  - **Every list is `{ data, meta }`** with `page` and `limit`. Brands, levels, attributes, both balances lists and top products returned bare arrays; they now page, and brands, levels and attributes also gained `?q=` search and name sorting like suppliers and customers. Top products keeps `limit` default 10, so page 1 is still the top 10. A test walks all 17 list endpoints.
  - The balances lists now include `name` and `phone`, so a debts screen can show who owes without a lookup per row, and accept `?q=` and `?active=`.
  - **Performance bug found while doing this:** each customer's balance re-totalled every sale line, so the balances list, the debts report and the dashboard took about 10.5 s with 500 customers and 100,000 sales. Balances are now computed by a calculator that indexes the data once: 55 ms, 39 ms and 200 ms. One customer's balance (used inside every credit sale) narrows to their own records first: 29 ms → 19 ms. Same change for suppliers.
  - **One inactive rule:** inactive means no new business (sales, deliveries, new product links), but settling or reversing existing business is always allowed. Supplier returns to an inactive supplier and stock adjustments on an inactive product were refused; both are now allowed. A sale to an inactive customer is still refused, now with the customer's name and the two ways forward (reactivate, or leave the customer empty). The full table is in `server/README.md` → Conventions.
  - The review suggested a separate `docs/api.md`; the conventions went into `server/README.md` instead so the API reference stays in one place.
- **How to test:** `cd server && npm test && npm run lint && npm run format:check`. New cases are in `tests/consistency.test.js`.

## 2026-12-29 — Review housekeeping: password cost, caching, dev advisories

- **Files changed:** `server/src/utils/password.js`, `server/src/services/auth.service.js`, `server/src/config/env.js`, `server/src/server.js`, `server/src/app.js`, `server/package-lock.json`, `server/tests/password.test.js` (new), `server/README.md`, `docs/reviews/security-usability-review.md`, `docs/dev-log/jude.md`
- **Decisions and why:**
  - **scrypt N = 2^17, r = 8, p = 1** (OWASP Password Storage Cheat Sheet minimum): about 0.3 s per login. Node's default 32 MB scrypt memory limit is too small for it, so `maxmem` is set from the parameters; without that every login would fail.
  - The dummy hash for unknown usernames was fixed at N = 2^14. With the higher cost it would have answered 8× faster and revealed whether a username exists, so it now copies the configured hash's cost (measured 286 vs 287 ms).
  - Older hashes keep working (the cost is read from the hash) and the server warns at startup. A hash that cannot be parsed, or asks for an unreasonable cost (N above 2^20), now stops the server with a clear message instead of every login failing as "wrong password".
  - `Cache-Control: no-store` on every `/api/v1` response, set before the rate limiter so `401`, `404` and `429` carry it too.
  - `npm audit fix` cleared the dev-only `cross-spawn` and `minimatch` advisories. Run without limits, it pulled `minimatch@11.0.30`, published the day before. I redid it with `--before=2026-12-22` so every new dependency is at least a week old (a minimum-release-age guard against compromised fresh releases). All changes are ESLint tooling; nothing shipped changed.
- **How to test:** `cd server && npm test && npm run lint && npm audit`. If your `.env` hash was made before this change, the server logs a warning: run `npm run hash-password` and replace `SHOP_PASSWORD_HASH`.

## 2026-12-29 — Fast password hashing in tests (CI timeout fix)

- **Files changed:** `server/src/utils/password.js`, `server/tests/helpers/testApp.js`, `server/tests/password.test.js`, `docs/dev-log/jude.md`
- **What broke:** on the release PR (#22), two auth tests timed out on Node `lts/*` (v26). They log in 10–12 times in a row, and at the new production cost (about 0.3 s per login) that passed locally but went over Vitest's 5 s limit on the slower CI runner.
- **Decisions and why:**
  - Tests now hash the shopkeeper password at N = 2^14 through a `params` option on `hashPassword()`. The dummy hash follows the stored hash's cost, so the unknown-user path stays equally cheap. This is the usual approach: Django and Rails also switch to fast hashers in tests.
  - Production is unchanged. Only the test helper passes the option; the server and `npm run hash-password` always use `SCRYPT_PARAMS`, and `tests/password.test.js` still checks the production cost.
  - The override is checked against the same bounds as stored hashes (now one shared `areValidScryptParams()`), so it can never make a hash that login would refuse.
  - I did not raise the test timeout: that would hide the cost instead of removing it.
- **How to test:** `cd server && npm test`. The auth suite takes about 1.4 s.

## 2026-12-29 — OpenAPI 3.1 contract for the front end

- **Files changed:** `server/src/openapi/` (new: `responses.js`, `operations.js`, `document.js`), `server/scripts/generate-openapi.js` (new), `docs/openapi.json` (new, generated), `server/tests/helpers/contract.js`, `server/tests/setup/contract.js`, `server/tests/openapi.test.js`, `server/vitest.config.js` (all new), `server/tests/helpers/testApp.js`, `server/tests/masterData.test.js`, `server/src/schemas/{customer,supplier}Balance.schema.js`, `server/package.json`, `server/package-lock.json`, `server/README.md`, `server/AI_GUIDE.md`, `README.md`, `docs/dev-log/jude.md`
- **Why:** PR #20 (the front end) called four endpoints that do not exist and never sent the token or `Idempotency-Key`. Without an exact contract, the client and the server had drifted apart. `docs/openapi.json` is now that contract.
- **Decisions and why:**
  - **Generated from the code, not written by hand.** Request schemas are the same Zod schemas the routes validate with (Zod 4's built-in `z.toJSONSchema`), so the request side cannot drift. A hand-written spec is out of date by the next change.
  - **Response schemas are checked, not trusted.** `responses.js` uses strict objects. Every response the test suite receives (over 1,100 in one run) is validated against the generated document with Ajv (JSON Schema 2020-12, the version OpenAPI 3.1 uses). Field names, types, null and status codes all count, and so does an undocumented status. Writing the schemas this way found that no test covered `GET /customers/{id}`; one is added.
  - **Proved the checks fire:** renaming `name` in the `Brand` schema failed all 8 brand tests, and an extra `GET /reports/secret-export` route failed the coverage test.
  - **Route coverage:** `tests/openapi.test.js` lists the routes Express really serves and compares them both ways with the document. Express 5 keeps mount paths only as matcher functions, so each mount is identified by which documented prefix its matcher accepts. A security test calls all 64 operations without a token: exactly `getHealth` and `login` are public, and every other one answers 401.
  - **Committed file, checked in tests.** `npm run openapi` writes `docs/openapi.json`; a test fails if the committed copy is stale, so CI enforces it without a workflow change.
  - The regex Zod writes next to `format: uuid` and `date-time` is dropped: the format already says it (192 KB instead of 234 KB).
  - New dev-only dependencies, installed with `--before=2026-12-22` (one week minimum age): `ajv` 8.20.0 (8.21.0 was 3 days old), `ajv-formats` 3.0.1, `@seriousme/openapi-schema-validator` 2.12.0. `npm audit`: 0 vulnerabilities.
  - Removed `customerBalanceItemSchema` and `supplierBalanceItemSchema`: nothing used them (left over from F10), and `responses.js` now defines those shapes.
  - Checked with outside tools: `@redocly/cli lint` (recommended rules) passes with one warning, no `info.license`, because the repo has no license yet. `openapi-typescript` 7.13 generates types for every operation, ready for the client.
- **How to test:** `cd server && npm test && npm run lint && npm run format:check && npm run openapi:check`.

## 2026-12-29 — SQLite storage

- **Files changed:** `server/src/store/` (new `state.js` and `sqliteStore.js`; `index.js` rewritten; `jsonStore.js` now imports the shared helpers and has `close()`), `server/scripts/migrate-to-sqlite.js` (new), `server/scripts/backup.js`, `server/scripts/benchmark.js`, `server/src/server.js`, `server/tests/sqliteStore.test.js` and `server/tests/migrateToSqlite.test.js` (new), `server/tests/backup.test.js`, `server/tests/helpers/testApp.js`, `server/tests/{brands,levels}.test.js`, `server/package.json`, `server/package-lock.json`, `server/.env.example`, `.github/workflows/ci.yml`, `docs/decisions/0001-sqlite-storage.md` (new), `docs/data-model.md`, `server/README.md`, `server/AI_GUIDE.md`, `README.md`, `docs/dev-log/jude.md`
- **Why:** the JSON store rewrote the whole file on every write, so each sale got slower as the shop's history grew (170 ms at 100,000 sales). The full reasoning, the options and the numbers are in `docs/decisions/0001-sqlite-storage.md`.
- **Decisions and why:**
  - **Same store API, so nothing above it changed.** No repository, service, route or API response changed, and the OpenAPI document is unchanged. SQLite keeps one row per record and writes only the rows a transaction changed.
  - **The database checks what it can:** unique indexes on bill numbers, barcodes, one void per sale and every `Idempotency-Key`; `STRICT` tables; `json_valid`. Each store transaction is one SQLite transaction, and memory is updated only after `COMMIT`, so a failed write leaves disk and memory as they were (tested).
  - **Durability:** WAL mode with `synchronous=FULL`, the SQLite setting for "a committed sale survives a power cut".
  - **Both stores stay tested.** The whole suite runs on SQLite, and CI runs it a second time with `TEST_STORE=json`. A `.json` `DATA_FILE` still selects the JSON store, so going back is one setting.
  - **Safe upgrade:** the server refuses to start next to an unmigrated `data/db.json` rather than open an empty database that would look like lost data. `npm run migrate-to-sqlite` builds the database under a temporary name, compares every record with the JSON file, and only then puts it in place. It never changes the JSON file and never overwrites a database. A test runs a working shop on JSON, migrates it, and checks that seven endpoints answer identically, that an old `Idempotency-Key` still replays and that bill numbers continue.
  - **Backups while running:** `VACUUM INTO` plus `PRAGMA integrity_check`. Copying the file itself can miss writes still in the WAL file.
  - `better-sqlite3` 13.2.0 (bundles SQLite 3.54.1), installed with `--before=2026-12-22`. `npm audit`: 0 vulnerabilities. Node's built-in `node:sqlite` is still experimental in Node 22.
  - **Measured** (`npm run bench`, 100,000 sales): sale 170 → 46 ms; sales list 33 → 42 ms and dashboard 170 → 191 ms (reads, unchanged within noise); server start 346 → 481 ms; 55 → 113 MB on disk.
  - **Still open:** confirm the storage choice with the lecturer (data model, "Open items").
- **How to test:** `cd server && npm test && TEST_STORE=json npm test && npm run lint && npm run format:check && npm run openapi:check && npm run bench`.
- **Upgrading an existing install:** see "Moving from the JSON file to SQLite" in `server/README.md`.

## 2026-12-29 — Minimum Node.js is now 22.14.0

- **Files changed:** `server/src/store/sqliteStore.js`, `server/tests/sqliteStore.test.js`, `server/package.json`, `server/package-lock.json`, `.github/workflows/ci.yml`, `server/README.md`, `README.md`, `docs/decisions/0001-sqlite-storage.md`, `docs/dev-log/jude.md`
- **What broke:** CI on Node 22.13.0 crashed every test worker with a segmentation fault after the SQLite commit. Reproduced locally: `better-sqlite3` 13.2.0 loads on Node 22.13.0 but crashes the process at `new Database()`, although its `engines` field says `>=22`. Node 22.14.0, 22.15.0 and 22.18.0 work.
- **Decisions and why:**
  - Raised the minimum from 22.13.0 to 22.14.0 (February 2025, same LTS line) and kept `better-sqlite3` 13, the maintained major version. `better-sqlite3` 12.11.1 does work on 22.13.0, but it would start the project on an outdated driver and an older SQLite, to support a Node patch release that has had security fixes since.
  - The SQLite store checks the Node version before opening the database, and refuses with a clear message instead of crashing (tested on a real 22.13.0). `engine-strict` in `.npmrc` was tried and dropped: `lint-staged` (dev only) declares `>=22.22.1`, so it would block `npm ci` on every supported version below that.
  - CI now tests 22.14.0 and `lts/*`.
- **How to test:** `cd server && npm test`. On Node 22.13, starting the server prints the version message.

## 2026-12-29 — Live check of the SQLite upgrade

- **Files changed:** `docs/dev-log/jude.md`
- **What:** a full upgrade, run on a scratch copy of `server/` with the real server process, `npm run seed`, `npm run migrate-to-sqlite` and `npm run backup` (the real `data/` and `.env` were not used). 17 of 17 checks passed:
  - Old JSON shop: seeded, then two sales and a customer payment through the API; shuts down cleanly.
  - Upgrade without migrating: the server refuses to start, names `npm run migrate-to-sqlite`, and creates no database.
  - Migration: 47 records copied and checked; `db.json` unchanged byte for byte.
  - SQLite on the default `data/bookshop.db`: eight list and report views and an old receipt match the JSON server exactly; the old `Idempotency-Key` replays (200, same sale); the next bill is `B-000003`.
  - `npm run backup` while running; a sale after it; a restart keeps all four sales.
  - Restore drill, following the steps in `server/README.md` (delete `-wal`/`-shm`, copy the backup over): serves exactly the state at backup time.
- **Found on the way:** nothing in the server. My first script paid more than a sale's total, which the API correctly refused.

## 2026-12-29 — Dependabot targets dev, with a one-week cooldown

- **Files changed:** `.github/dependabot.yml`, `docs/dev-log/jude.md`
- **Why:** merging the release PR (#22) gave Dependabot its first run. It opened 7 update PRs (#23–#29) straight against `main`, which would put `main` ahead of `dev`.
- **Decisions and why:**
  - `target-branch: 'dev'` for both npm and GitHub Actions. Updates go through `dev` and reach `main` in a release PR, like all other work.
  - `cooldown: default-days: 7`, the same minimum release age used for manual installs (`npm install --before`).
  - `write-file-atomic` 8 and later are ignored: 8.0.0 requires Node.js `^22.22.2`, above our 22.14.0 minimum. CI passed on #29 only because npm does not enforce `engines`. Only the older JSON store uses it.
  - Review of the other six PRs, for when Dependabot reopens them against `dev`: all CI green, every release at least 8 days old. Helmet 9 sends the same 12 headers as Helmet 8. `pino-http` 11 needs `pino` 10, so they go in together. The Actions updates keep their commit-SHA pins.
  - Dependabot reads this file from the default branch, so the change takes effect only once it is on `main`.
- **How to test:** after the change reaches `main`, the repository's Insights → Dependency graph → Dependabot tab shows the next run and any config error.

## 2026-12-31 — pino 10, pino-http 11 and Helmet 9 in one update

- **Files changed:** `server/package.json`, `server/package-lock.json`, `docs/dev-log/jude.md`
- **Why one PR:** Dependabot opened these as #26, #27 and #28, against `main`. Merged one at a time, #26 or #27 each ships two copies of `pino`, because `pino-http` 11 requires `pino` 10. Together there is one copy, and the lock file shrinks. This replaces those three PRs.
- **Decisions and why:**
  - Installed with `npm install --before=2026-12-24`: every new release is at least three weeks old.
  - Helmet 9 sends the same 12 headers as Helmet 8 (compared directly).
  - Real request logs (a logged-in request and a failed login) have the same fields and messages before and after, with no token or password. `npm run dev`'s `pino-pretty` output still works.
- **How to test:** `cd server && npm test && TEST_STORE=json npm test && npm run lint && npm audit --omit=dev`.
