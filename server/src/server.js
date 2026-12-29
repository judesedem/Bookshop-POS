// Purpose: Entry point that validates config, initializes the data store, starts HTTP, and handles shutdown.
// Run via "npm run dev" (with .env) or "npm start" (using .env if it exists).

import { createApp } from './app.js';
import { loadConfig } from './config/env.js';
import { store } from './store/index.js';
import { logger } from './utils/logger.js';

const DEFAULT_PORT = 3000;

/**
 * Parse and validate the TCP port number from an environment variable string.
 *
 * @param {string | undefined} rawPort - Value from process.env.PORT.
 * @returns {number} Valid port number between 1 and 65535.
 */
export function parsePort(rawPort) {
  if (rawPort === undefined || rawPort === '') {
    return DEFAULT_PORT;
  }

  const port = Number(rawPort);

  // Why: Fail fast on misconfigured PORT values (like "abc" or 99999) with a clear message
  // instead of letting Node bind to an unexpected port or crash with a cryptic error.
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid PORT value "${rawPort}". Expected an integer between 1 and 65535.`);
  }

  return port;
}

/**
 * Stop the HTTP server from accepting new connections and wait for active ones to finish.
 *
 * @param {import('node:http').Server} server - Running HTTP server instance.
 * @returns {Promise<void>}
 */
function closeHttpServer(server) {
  return new Promise((resolve, reject) => {
    server.close((err) => {
      if (err) {
        reject(err);
        return;
      }
      resolve();
    });
  });
}

/**
 * Attach SIGTERM and SIGINT handlers so shutdown never cuts off an active data write.
 *
 * @param {import('node:http').Server} server - Running HTTP server instance.
 * @returns {void}
 */
function registerShutdownHandlers(server) {
  let isShuttingDown = false;

  /**
   * Gracefully close the HTTP server, wait for any running transaction, and exit.
   *
   * @param {string} signal - OS signal that triggered shutdown (SIGTERM or SIGINT).
   * @returns {Promise<void>}
   */
  async function shutdown(signal) {
    // Why: Ignore repeated Ctrl+C / SIGTERM signals while shutdown is already running.
    if (isShuttingDown) {
      return;
    }
    isShuttingDown = true;

    logger.info({ signal }, 'Shutdown signal received; stopping server');

    try {
      // Why: Close the HTTP server first so no new requests can start new transactions,
      // then wait for any already-running store transaction to finish and close the database.
      await closeHttpServer(server);
      await store.close();
      logger.info('Server shut down cleanly');
      process.exit(0);
    } catch (err) {
      logger.error({ err }, 'Error during graceful shutdown');
      process.exit(1);
    }
  }

  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });

  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
}

/**
 * Validate config, initialize the data store, create the Express app, and start listening.
 *
 * @returns {Promise<import('node:http').Server>} Running HTTP server instance.
 */
export async function startServer() {
  const port = parsePort(process.env.PORT);

  // Why: Validate JWT_SECRET and CORS settings before opening the port so a misconfigured
  // server fails immediately on startup instead of failing on the first request.
  const config = loadConfig();

  // Why: Load and validate the JSON data file BEFORE opening the HTTP port so the server
  // fails loudly on a corrupted file and never serves requests before data is ready.
  await store.init();

  if (config.passwordHashNeedsRehash) {
    // Why: Never log the hash itself; say only what to do.
    logger.warn(
      'SHOP_PASSWORD_HASH uses an older, weaker scrypt cost. Run "npm run hash-password" and replace it in .env.',
    );
  }

  const app = createApp({ config });
  const server = app.listen(port, () => {
    logger.info({ port, data_file: store.getFilePath() }, 'Bookshop POS server listening');
  });

  registerShutdownHandlers(server);
  return server;
}

startServer().catch((err) => {
  logger.error({ err }, 'Failed to start Bookshop POS server');
  process.exit(1);
});
