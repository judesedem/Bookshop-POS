# Bookshop POS Client

The React front end (Vite, React 19, React Router, plain CSS). It uses the API described in [`docs/openapi.json`](../docs/openapi.json).

## Run it

1. Set up and start the API first (see [`server/README.md`](../server/README.md)).
2. In a second terminal:

   ```bash
   cd client
   npm install
   npm run dev
   ```

3. Open `http://localhost:5173` and log in with the shopkeeper username and password from `server/.env`.

| Command           | What it does                                       |
| ----------------- | -------------------------------------------------- |
| `npm run dev`     | Development server on port 5173                    |
| `npm test`        | Unit tests (Node's built-in runner)                |
| `npm run lint`    | ESLint                                             |
| `npm run format`  | Format every file with Prettier                    |
| `npm run build`   | Production build in `client/dist/` (not committed) |
| `npm run preview` | Serve that build on port 4173 to check it          |

## How it is served

The client calls the relative path `/api/v1`, so the page and the API must share one address.

- **Development and preview:** Vite passes `/api` on to `http://localhost:3000`. Set `API_URL` to use another server.
- **Production:** serve `client/dist/` from a web server or host that passes `/api` on to the Express server and answers every other unknown path with `index.html`. The Express server does not serve the client itself.

## How it is organised

```
src/api/        client.js (fetch, token, Idempotency-Key), session.js, errors.js (wording),
                shop.js (joins API records into what each screen shows)
src/context/    login session, preferences, toasts; the cart
src/pages/      one file per screen
src/dialogs/    forms for products, stock, publishers and sales
src/components/ shared UI
src/styles/     design tokens and CSS (light and dark)
tests/          unit tests
```

## Rules to keep

- **Login:** every request sends `Authorization: Bearer <token>`. A `401` ends the session and shows the login screen; the cart is kept. Logging out clears the cart, and asks first when there is something in it or the last sale is not confirmed. The token lives in `sessionStorage`, so closing the tab logs out.
- **Money and stock writes:** use `api.postOnce(path, body, key)`. Dialogs get their key from `useSubmitKey(open)`, one per opening; the cart keeps its own key until it is sold or cleared. Never make a new key for a retry.
- **Errors:** wording is keyed on `details[].code` in `errors.js`.

## Worked out in the client

- **Publisher ledger:** built from deliveries, supplier returns and supplier payments, because there is no ledger endpoint.
- **Sales by category and publisher:** built from `/reports/top-products` and `/products`.

## Not in the API yet

- **Payment method** (cash, MoMo, card) is not stored on a sale, so the till does not ask for it.
- **Settings:** the receipt footer and default low-stock level are saved per device. The shop name, address and phone come from the server's `.env` through the receipt endpoint, so they appear after the first sale.
- **Notes** on deliveries and stock adjustments, and **sale search** by product or customer name.
