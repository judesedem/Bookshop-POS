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

## Pre-commit hook

Running `npm install` inside `server/` automatically installs the Husky pre-commit hook (`server/.husky/pre-commit`). Whenever you run `git commit` from the repository root, `lint-staged` automatically runs Prettier (`--write`) and ESLint (`--fix`) on your staged files inside `server/`.

## Environment variables

- `PORT`: the port that the Express app listens on. Default value is `3000`.
- `DATA_FILE`: path to the JSON data file. Default value is `data/db.json` (git-ignored).

## Notes

- Use `node --watch` during active development so the server restarts automatically when files change.
- Keep the environment file local and do not commit `.env` values.
