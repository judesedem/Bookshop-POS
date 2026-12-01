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

- `npm run dev` — Start the server with `node --watch` using `.env` and pipe logs through `pino-pretty` for readable local output (restarts automatically on file changes).
- `npm start` — Start the server using `.env` if it exists and print raw JSON logs for production (safe without a `.env` file).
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
- `RATE_LIMIT_MAX`: maximum `/api/v1` requests per minute per IP. Default value is `300`.
- `LOGIN_RATE_LIMIT_MAX`: maximum `POST /api/v1/auth/login` attempts per 15 minutes per IP. Default value is `10`.
- `TRUST_PROXY`: Express `trust proxy` setting (`false` by default; set to `1` behind a hosting reverse proxy so per-IP rate limiting sees real client IPs).

## Security notes

### What is protected

- **Authentication:** Every route under `/api/v1` (except `GET /health` and `POST /auth/login`) requires a valid HS256 Bearer JWT verified by `requireAuth`.
- **Password storage:** Passwords are hashed with `node:crypto` `scrypt` + random salts and checked with `timingSafeEqual` (including a dummy check on unknown usernames so timing and error messages match).
- **Rate limiting:** All `/api/v1` routes share a per-IP limit (`300/min` default), with `GET /api/v1/health` exempt so uptime probes do not burn the quota. `POST /api/v1/auth/login` has a stricter per-IP limit (`10/15min` default) that counts failed attempts only (`skipSuccessfulRequests: true`), both returning `429 RATE_LIMITED`.
- **Safe logging & headers:** `helmet` sets security headers, `cors` enforces an origin allowlist, `pino` redacts `Authorization` headers, and failed logins / rejected tokens are logged at `warn` level without secrets.
- **Production startup checks:** When `NODE_ENV=production`, the server refuses to start unless `JWT_SECRET` (32+ chars), `CORS_ORIGIN`, and `SHOP_PASSWORD_HASH` are all explicitly set.

### Known limits

- **Client-side token storage:** The JWT is kept on the client, so protecting the front end against XSS and keeping `JWT_EXPIRES_IN` short are important.
- **Logout does not revoke tokens:** There is no server-side token blocklist; logging out simply deletes the token in the front end, so a stolen token remains valid until it expires.
- **JSON data file backups:** Storage is a single local JSON file (`data/db.json`); back it up regularly because there is no built-in replication or point-in-time recovery.
- **HTTPS required in deployment:** Always deploy behind HTTPS so passwords and Bearer tokens are never sent in plain text over the network.

## Notes

- Use `node --watch` during active development so the server restarts automatically when files change.
- Keep `.env` local and never commit secrets or `data/`.
