# Victoria — Dev Log

## Scope completed
- `/api/v1/levels` (CRUD, no DELETE) — 9 integration tests
- `/api/v1/attributes` + `/api/v1/attributes/:id/values` — 3 integration tests
- `/api/v1/products` + `/api/v1/products/low-stock` — 2 integration tests
- Seed scripts: `scripts/seed/levels.seed.js`, `attributes.seed.js`, `products.seed.js`
- Seed runner (`scripts/seed/index.js`) wired for brands → levels → attributes → products

## Bugs fixed
1. `src/middleware/validate.js` only supported `validate(schema, 'body' | 'query' | 'params')`,
   but the attributes/products routers called `validate({ body, params, query })`. Extended
   `validate()` to accept either a single Zod schema or a target→schema map, so brands/levels
   kept working and the new routers no longer returned 500 INTERNAL_ERROR on every request.
2. `src/repositories/level.repository.js` used plural `draft.levels` while `jsonStore.js`
   `COLLECTION_NAMES` is singular (`level`) — switched to `store.read('level')` / `draft.level`.
3. Aligned `level_id` param key across `level.schema.js`, `level.routes.js`,
   `level.controller.js` so `req.validated.params.level_id` resolves.
4. Seeders must return `{ resource, added, skipped }`. Restructured `seedLevels`,
   `seedAttributes`, `seedProducts` to `await store.transaction(...)` then `return` at
   function-body level (previously one had an illegal top-level `return` and two returned
   `undefined`).
5. Products seed referenced `supplier_id` but the seed runner had no supplier seeder —
   added supplier creation inside the `seedProducts` transaction so products seed on a fresh DB.

## Verification
- `npm test` → 17 test files / 120 tests passing
- `npm run lint` → 0 errors
- `npm run format:check` → all matched files use Prettier code style
- Seed idempotency: first run seeds 5 brands / 4 levels / 1 attribute / 2 products;
  second run adds 0 and skips all existing records