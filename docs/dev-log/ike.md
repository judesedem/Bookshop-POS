# Ike: Dev Log

## 2026-12-31: Follow-ups from the review of PR #33

What changed:

- Added "Void sale" to the receipt page (`POST /sales/{sale_id}/void`). The month's returns count on Sales no longer includes voided sales.
- Logging out clears the cart, after asking. If the last sale may already be saved, it warns first. An expired login still keeps the cart.
- Reworded the connection errors for the shopkeeper.
- Added ESLint (with the React hooks rules) and Prettier, and formatted the client.
- Client CI also lints, checks formatting, audits runtime packages and runs on Node 22.14.0.

How it was tested:

- `npm run lint`, `npm run format:check`, `npm test` and `npm run build` in `client/`.
- By hand in a browser against this branch's server with seeded data: voiding cash, credit and partly returned sales, a void whose answer was lost and then retried, a sale already voided elsewhere, logging out with an empty cart, a full cart and an unconfirmed sale, and an expired login.

## 2026-12-31: Front end on the `dev` API (review of PR #20)

What changed:

- Committed the client source (`client/`) in place of the built files, and ignored `client/dist/`.
- Added a login screen. Every request sends the token; a `401` returns to login and keeps the cart.
- Every money and stock write sends an `Idempotency-Key` that is reused on retries.
- Moved every screen to the endpoints in `docs/openapi.json`. The till checks the cart with `POST /sales/preview` during review.
- Added Client CI (tests and build).

How it was tested:

- `npm test` and `npm run build` in `client/`.
- By hand in a browser against this branch's server with seeded data: login, wrong password, expired session, products, opening stock, deliveries, adjustments, cash and credit sales, stock conflict, credit limit, lost connection and retry, returns, voided sale, customer and publisher payments, publisher returns, ledger, reports, settings, phone size and dark mode.

What the screens still need from the API is listed in `client/README.md` under "Not in the API yet".
