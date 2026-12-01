<!--
Purpose: Show the team how to install dependencies, configure the environment, and run the backend locally.
-->

# Bookshop POS Server

This folder contains the Node.js and Express backend for the Bookshop POS project.

## Local setup

```bash
cd server
npm install
cp .env.example .env
npm run hash-password -- "your-password"   # paste the output into SHOP_PASSWORD_HASH in .env
npm run seed
npm run dev
```

## Scripts

- `npm run dev` — Start the server with `node --watch` using `.env` (restarts automatically on file changes).
- `npm start` — Start the server using `.env` if it exists (safe without a `.env` file).
- `npm test` — Run all Vitest unit and integration tests.
- `npm run lint` — Check code with ESLint.
- `npm run format` — Format files with Prettier.
- `npm run format:check` — Verify formatting without changing files (used in CI).
- `npm run seed` — Populate sample data (refuses if data already exists unless you pass `npm run seed -- --force`).
- `npm run hash-password -- "<password>"` — Print a `scrypt` password hash for `SHOP_PASSWORD_HASH`.

## Pre-commit hook

Running `npm install` inside `server/` automatically installs the Husky pre-commit hook (`server/.husky/pre-commit`). Whenever you run `git commit` from the repository root, `lint-staged` automatically runs Prettier (`--write`) and ESLint (`--fix`) on your staged files inside `server/`.

## API

All `/api/v1` endpoints except `GET /api/v1/health` and `POST /api/v1/auth/login` require `Authorization: Bearer <token>`.

### Deliveries (stock in from suppliers)

- `POST /api/v1/deliveries` — Record a delivery from one active supplier with one or more lines (`product_id`, positive integer `quantity`, integer `unit_cost` in pesewas). Atomically increases stock, replaces `product.latest_cost`, and returns `201` with lines and server-computed `total`.
- `GET /api/v1/deliveries` — List deliveries newest first, with optional `?supplier_id=`, `?from=`, `?to=` (ISO dates), and `?page=` / `?limit=` (default `20`, max `100`).
- `GET /api/v1/deliveries/:delivery_id` — Fetch one delivery with its lines and total (`404` if missing).
- Deliveries are append-only (no `PUT`, `PATCH`, or `DELETE`); corrections are handled later via supplier returns and stock adjustments.

## Environment variables

- `PORT`: the port that the Express app listens on. Default value is `3000`.
- `DATA_FILE`: path to the JSON data file. Default value is `data/db.json` (git-ignored).
- `JWT_SECRET`: signing secret for JWT tokens (required in non-test runs, at least 32 characters).
- `JWT_EXPIRES_IN`: JWT token lifetime. Default value is `8h`.
- `SHOP_USERNAME`: username for the single shopkeeper account.
- `SHOP_PASSWORD_HASH`: `scrypt` password hash generated via `npm run hash-password`.
- `CORS_ORIGIN`: comma-separated list of allowed front-end origins. Default value is `http://localhost:5173`.

## Notes

- Use `node --watch` during active development so the server restarts automatically when files change.
- Keep `.env` local and never commit secrets or `data/`.
