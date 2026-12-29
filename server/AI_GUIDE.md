<!--
Purpose: Shared guide for teammates and AI assistants working on the Bookshop POS backend.
Read this entire file before writing or editing any code in server/.
-->

# Bookshop POS Server — AI & Team Guide

## 1. Read This First

- You are helping a junior developer build part of a school capstone project. Keep code simple, readable, and consistent with what already exists.
- Before writing any code, read this whole file, `docs/data-model.md`, and the complete **brands** template slice:
  - `src/schemas/brand.schema.js`
  - `src/repositories/brand.repository.js`
  - `src/services/brand.service.js`
  - `src/controllers/brand.controller.js`
  - `src/routes/brand.routes.js`
  - `tests/brands.test.js`

## 2. Project Structure & Layer Order

Requests flow strictly in one direction:

`routes -> controllers -> services -> repositories -> store`

- `src/errors/` — `AppError(status, code, message, details?)` for expected HTTP errors, and `fieldErrors.js` helpers (`fieldError`, `fieldConflict`, `assertReference`, `referenceProblem`, `detail`, `errorWithDetails`) that attach per-field `details`.
- `src/utils/` — Shared helpers: `generateId()` (`id.js`), `logger` (`logger.js`), UTC date helpers (`dates.js`), and `paginate()` (`pagination.js`). **Always reuse `utils/dates.js` and `utils/pagination.js` — never write local copies.**
- `src/middleware/` — `validate()` (Zod 4), `notFound`, and central `errorHandler`.
- `src/schemas/` — Zod 4 schemas for body, query, and route params (reuse `date.schema.js` for date fields).
- `src/repositories/` — Data access only (`store.read` and `draft` mutations). No business rules, no `AppError`.
- `src/services/` — Business rules, transactions, uniqueness checks, `generateId()`, and `AppError`.
- `src/controllers/` — Thin HTTP handlers: read `req.validated.*`, call the service, send `{ data }`.
- `src/routes/` — Express routers attaching `validate()` middleware; `index.js` mounts all `/api/v1` routers.
- `src/openapi/` — The API contract: `responses.js` (Zod schemas for every response body), `operations.js` (one entry per route, reusing the request schemas) and `document.js` (builds `docs/openapi.json`). `tests/helpers/contract.js` checks every response in the test suite against it.
- `src/store/` — The data store (`init`, `read`, `transaction`, `waitForIdle`, `close`). `createStore()` in `index.js` picks SQLite (`sqliteStore.js`, the default) or the older JSON file (`jsonStore.js`) from the `DATA_FILE` extension; both share `state.js` and behave the same. Repositories never know which one runs.
- `tests/` — Vitest + Supertest tests (`tests/helpers/testApp.js` provides `createTestApp()`).
- `scripts/seed/` — Modular sample data scripts run by `npm run seed`.

## 3. API Conventions

- Base path: `/api/v1` (example: `/api/v1/brands`).
- JSON field names: `snake_case` matching `docs/data-model.md` (do not invent fields).
- Primary keys: `<table>_id` (for example `brand_id`, `supplier_id`).
- Success response: `{ "data": ... }` (`200` for GET/PATCH, `201` for POST). **Every list endpoint is paged** and returns `paginate()`'s `{ data, meta }` from `src/utils/pagination.js`; its query schema spreads `paginationQueryShape` (and `q: searchQuerySchema`, `active: createBooleanQuerySchema('active')` for pick lists). Never return a bare array. Only single-summary reports return `{ "data": { ... } }`.
- **Inactive rule:** an inactive record is closed to **new business** (sales, deliveries, new or changed product links) but must never block **settling or reversing** existing business (payments, returns, voids, stock adjustments, balance lookups). Use `assertReference(..., { requireActive: false })` for the second kind. The table in `server/README.md` ("Conventions") is the reference; update it when you add an endpoint.
- To compute many balances from one snapshot (lists, reports), build `createCustomerBalanceCalculator(snapshot)` or `createSupplierBalanceCalculator(snapshot)` once and call it per record. Calling `compute*BalanceFromData` in a loop rescans every sale or delivery line per record.
- Error response: `{ "error": { "code": "...", "message": "...", "details"?: [{ "field", "location", "code", "message", ...data }] } }` via `AppError` and `errorHandler`. Any error about a specific field must carry a detail with a stable UPPER_SNAKE `code` (see the table in `server/README.md`); use the `src/errors/fieldErrors.js` helpers instead of a bare `new AppError(400, ...)`. When several lines can be wrong, collect every problem and throw once.
- Allowed status codes: `200`, `201`, `400`, `401`, `404`, `409`, `413` (`PAYLOAD_TOO_LARGE`), `415` (`UNSUPPORTED_MEDIA_TYPE`), `422` (`UNPROCESSABLE_ENTITY`), `429`, `500`. `413`, `415` and framework `400 BAD_REQUEST` (for example a broken URL encoding) are produced only by `errorHandler`; services keep using `AppError`.
- Use `PATCH /:id` for partial updates. **No `DELETE` routes** — deactivate records with `active: false`.
- Dates are ISO strings in UTC. Client-supplied record timestamps (`sold_at`, `delivered_at`, `paid_at`, `returned_at`, `adjusted_at`) more than 5 minutes in the future are rejected with `400 VALIDATION_ERROR` (via `pastOrPresentIsoDateSchema` in `src/schemas/date.schema.js`); omitted dates default to now.
- Authentication is applied once in `src/routes/index.js`: every new route mounted under `/api/v1` is protected automatically (no need to add `requireAuth` per route).

## 4. Store Rules (Most Important)

- Every check-and-write (like checking duplicate names before saving) MUST happen **inside** `store.transaction((draft) => { ... })` using `draft`.
- Also check that referenced records exist (for example a `brand_id`, `level_id` or `supplier_id`) inside the same transaction, using the `draft`. Return `400 VALIDATION_ERROR` if the reference does not exist, using `assertReference()` (or `referenceProblem()` inside a line loop) so the error carries a `NOT_FOUND` or `INACTIVE` detail.
- For a simple collection keyed by one ID, build the repository with `createCollectionRepository()` (`src/repositories/collection.repository.js`) instead of copying the brand repository. Use `createTextSchema()`, `phoneSchema`, `paginationQueryShape` and `searchQuerySchema` from `src/schemas/common.schema.js`, and `compareNames()` / `matchesNameOrPhone()` from `src/services/masterData.js`, so every list cleans, compares, sorts and searches text the same way.
- **Never** read with `store.read()` and then write in a separate step (two requests could race).
- Stored records are **frozen**. Inside a transaction, add records with `push`, and change one by **replacing** it (`records[index] = { ...records[index], quantity: 5 }`); writing to a property of a stored record throws a `TypeError` and rolls the transaction back. Arrays from `store.read()` are fresh copies you may sort or filter, but their records are frozen too. Only touch the collections you need: an untouched collection is not copied or serialized again, which keeps writes fast as data grows.
- **New collection?** Add it to `COLLECTION_NAMES` in `src/store/state.js` **and** its primary key to `RECORD_KEYS` in `src/store/sqliteStore.js`, then bump `SCHEMA_VERSION` and add the upgrade step to `migrate()` there (create the new table). Every record must carry its key fields: the SQLite store refuses a record with no key or a duplicate key.
- **Never** call `store.transaction()` inside another `store.transaction()` — `async-mutex` is not re-entrant and will deadlock.
- Return only plain JSON data from transactions (no class instances, functions, or `undefined` fields).
- Money is always **integer pesewas** (GH₵12.50 = `1250`), never floats.
- Every quantity, money amount and `lines` array in a write schema must use the shared limits in `src/schemas/limits.schema.js` (`MAX_QUANTITY`, `MAX_MONEY_PESEWAS`, `MAX_LINES`), and any total a service computes on write must pass `isSafeTotal()` from `src/utils/money.js` before it is saved.
- IDs are always created on the server with `generateId()` from `src/utils/id.js`.
- Every `POST` that changes money or stock must validate `idempotencyHeaderSchema` (`src/schemas/idempotency.schema.js`) on `headers`, store `idempotency_key` on the record, and check it with `findByIdempotencyKeyInDraft()` as the **first** step inside the transaction, using the helpers in `src/services/idempotency.js` (replay returns `200`, a mismatched payload returns `422`).

## 5. Copy the Template (New Resource Steps)

Follow these exact steps (also listed at the top of `src/services/brand.service.js`):

1. Check `docs/data-model.md` for the exact collection name and `snake_case` columns.
2. Create `src/schemas/<resource>.schema.js` with Zod 4 schemas.
3. Create `src/repositories/<resource>.repository.js` with data access only.
4. Create `src/services/<resource>.service.js` with business rules inside `store.transaction()`.
5. Create `src/controllers/<resource>.controller.js` reading only `req.validated.*`.
6. Create `src/routes/<resource>.routes.js` with `validate()` middleware and no `DELETE` route.
7. Mount the new router in `src/routes/index.js` under `/<resources>`.
8. Add the response schemas to `src/openapi/responses.js` and one entry per route to `src/openapi/operations.js` (copy the brand entries), then run `npm run openapi` and commit `docs/openapi.json`. `tests/openapi.test.js` fails until every route is listed, and every test fails if a response does not match.
9. Copy `tests/brands.test.js` to `tests/<resources>.test.js` using `createTestApp()` and pass `.set(authHeader)` on every request.
10. Create `scripts/seed/<resource>.seed.js` (copy `brands.seed.js`) and add one line for it in `scripts/seed/index.js`.

## 6. Zod 4 Notes

This project uses **Zod 4** (do not write Zod 3 syntax). See `src/schemas/brand.schema.js` for working examples:

- Use `z.strictObject({ ... })` so unknown fields are rejected with `400`.
- Use `z.uuid({ error: '...' })` and `z.email({ error: '...' })`.
- Custom messages always use `{ error: '...' }` (never `message`, `required_error`, or `invalid_type_error`).
- `validate()` reads `result.error.issues` and stores parsed values **only** on `req.validated.body`, `req.validated.query`, `req.validated.params` and `req.validated.headers`. When a route checks more than one part, use one `validateRequest({ params, headers, query, body })` instead of chaining `validate()` calls, so every problem is reported in one response.
- Query booleans (like `?active=true|false`) use:
  `z.enum(['true', 'false'], { error: 'active must be true or false' }).transform((v) => v === 'true').optional()`.

## 7. Comments

- Write in simple English for junior teammates.
- Explain **WHY** a rule or step exists, not WHAT the JavaScript syntax does.
- Add a 2–3 line `// Purpose:` comment at the top of every file.
- Add JSDoc comments (`@param`, `@returns`) on every function.

## 8. Stay in Your Lane

- Build **only** the resource(s) assigned to your task.
- Do not refactor existing code or add features that were not asked for.
- Do **not** modify shared files: `src/config/`, `src/store/`, `src/middleware/`, `src/errors/`, `src/app.js`, `src/server.js`, `package.json`, `src/routes/index.js` (except adding your one `router.use(...)` mount line), or `scripts/seed/index.js` (except adding your one seed line).
- Do not edit `docs/data-model.md`. If it is unclear or looks wrong, ask Jude.
- **Never** add or upgrade npm packages without asking Jude first.
- Anything that changes **stock or money** (`sales`, `deliveries`, `payments`, `returns`, `stock_adjustments`) is owned by Jude — do not build it; ask Jude.

## 9. Dev Log

Append an entry to `docs/dev-log/<your-name>.md` after every task using this template:

```markdown
## YYYY-MM-DD — <Short task title>

- **Files created or changed:** list every file
- **Decisions and why:** key choices in simple English
- **How to test:** exact commands or curl calls
```

## 10. Git Workflow

- Branch from `dev` and name it `feature/<your-name>-<task>`.
- Keep pull requests small and focused on one task.
- Never commit `.env`, `data/`, or `backups/`.
- GitHub Actions in `.github/workflows/ci.yml` are pinned to 40-char commit SHAs and kept up to date by `.github/dependabot.yml` (do not unpin them).
- Describe what the PR does and how you tested it.
- Wait for Jude's review before merging.

## 11. Definition of Done

- Tests written for every endpoint, status code, and business rule (using `createTestApp()` and sending `authHeader` on protected requests).
- **You personally run** `npm test`, `npm run lint`, and `npm run format:check` inside `server/` and see all three pass (do not trust an AI summary — run them yourself).
- `docs/openapi.json` regenerated with `npm run openapi` if any endpoint, request or response changed.
- Dev log updated in `docs/dev-log/<your-name>.md`.
- Open a pull request into `dev` (never push directly to `main` or `dev`).
- Run `npm run format` as your very last command after your final edit, then run `npm run format:check` again. AI assistants often leave files unformatted.

## 12. When Stuck

- Stop and ask Jude before guessing or changing shared infrastructure.
- Share the **exact error message** and the command you ran.
