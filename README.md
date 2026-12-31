# Bookshop-POS

A web-based point-of-sale and inventory system for small book shops that sell school textbooks and stationery on consignment. Built as the CSM399 capstone project (Group 63).

## Problem

Small book shops track stock, supplier debts and daily sales in paper notebooks. Textbook prices differ by class level, books are taken on loan from several publishers, and every sale or return changes what is owed to each publisher. Doing this by hand leads to miscounted stock, unclear debts and no view of what is actually profitable.

## Features

- Inventory management with low-stock alerts
- Separate debt balance per supplier, reduced by sales and returns
- Checkout: add several items to a cart, total the cost, reduce stock automatically
- Digital receipts for each sale
- Sales reports with profit and loss charts over a chosen period
- Stationery support (brands and sizes as separate products)

## Tech stack

- **Front end:** React, HTML, CSS, JavaScript
- **Back end:** Node.js, Express, SQLite (`better-sqlite3`)

## Project structure

```
server/   Node/Express API and SQLite data store (working, see server/README.md)
docs/     Data model, OpenAPI contract (openapi.json), wireframes, developer logs
client/   React front end (see client/README.md)
```

## Getting started

You need [Node.js](https://nodejs.org) 22.14.0 or newer (the current LTS works) and Git. The commands below are for a terminal: macOS or Linux, or Git Bash on Windows.

```bash
git clone https://github.com/judesedem/Bookshop-POS.git
cd Bookshop-POS/server
npm install
cp .env.example .env
```

Open `server/.env` in your editor and fill in the two secrets:

1. `JWT_SECRET`: run the command below and paste its output after `JWT_SECRET=`.

   ```bash
   node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
   ```

2. `SHOP_PASSWORD_HASH`: run the command below, choose the shopkeeper password at the hidden prompt, and paste the printed hash after `SHOP_PASSWORD_HASH=`. Log in later with `SHOP_USERNAME` (default `shopkeeper`) and that password.

   ```bash
   npm run hash-password
   ```

Then load the sample data and start the API:

```bash
npm run seed
npm run dev
```

The API runs at `http://localhost:3000`. Check it with:

```bash
curl http://localhost:3000/api/v1/health
```

Next steps and a walkthrough of a first sale are in [`server/README.md`](server/README.md). The full API contract, for building the front end against, is [`docs/openapi.json`](docs/openapi.json) (OpenAPI 3.1).

To open the app, start the front end in a second terminal and log in at `http://localhost:5173`:

```bash
cd client
npm install
npm run dev
```

More in [`client/README.md`](client/README.md).

## Team

| Role                       | Member                                               |
| -------------------------- | ---------------------------------------------------- |
| Project Manager            | Jude Sedem Fiadzawoo                                 |
| Front-End                  | Davis Cadwell Adjei, Ofori Daniel, Kyere Caleb Owusu |
| Back-End                   | Victoria Anye Aluete, Appiah-Agyei Derrick           |
| UI/UX                      | Peprah Isaac Korankye                                |
| QA                         | Kwarteng Bernard Yaw                                 |
| Documentation and Research | Oswell Boakye Acheampong                             |

## Contributing

1. Branch from `dev`. Name your branch `feature/your-task`.
2. Commit small, clear changes.
3. Open a pull request into `dev` and ask for a review.
4. Never push directly to `main`.

## Zod version

This project uses Zod 4. Do not write Zod 3 code.

- Custom error messages use `error`, not `message`, `invalid_type_error` or `required_error`.
- Read validation errors from `result.error.issues`. `.errors` no longer exists, and `.format()` and `.flatten()` are deprecated.
- Use `z.email()` and `z.uuid()`, not `z.string().email()`. Use `z.strictObject()`, not `.strict()`.
