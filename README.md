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
- **Back end:** Node.js, Express, JSON file storage

## Project structure

```
client/   React front end
server/   Node/Express API and data
docs/     Data model, wireframes, test checklist
```

## Getting started

Prerequisite: [Node.js](https://nodejs.org) (LTS version).

```bash
# 1. Clone the repo
git clone <repo-url>
cd <repo-folder>

# 2. Start the back end
cd server
npm install
npm start

# 3. Start the front end (in a new terminal)
cd client
npm install
npm start
```

*Commands will be updated once the apps are set up.*

## Team

| Role | Member |
| --- | --- |
| Project Manager | Jude Sedem Fiadzawoo |
| Front-End | Davis Cadwell Adjei, Ofori Daniel, Kyere Caleb Owusu |
| Back-End | Victoria Anye Aluete, Appiah-Agyei Derrick |
| UI/UX | Peprah Isaac Korankye |
| QA | Kwarteng Bernard Yaw |
| Documentation and Research | Oswell Boakye Acheampong |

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