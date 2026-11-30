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
npm run dev
```

## Useful commands

```bash
npm run start
npm run test
npm run lint
npm run format
```

## Environment variables

- `PORT`: the port that the Express app listens on. Default value is `3000`.

## Notes

- Use `node --watch` during active development so the server restarts automatically when files change.
- Keep the environment file local and do not commit `.env` values.
