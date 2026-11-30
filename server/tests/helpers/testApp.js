// Purpose: Provide a shared test helper that spins up an isolated Express app with a temp JSON store.
// Every resource test suite can call createTestApp() instead of repeating temp-folder boilerplate.

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../../src/app.js';
import { createJsonStore } from '../../src/store/index.js';

/**
 * Create an isolated Express app backed by a temporary JSON data file.
 *
 * @returns {Promise<{
 *   app: import('express').Express,
 *   store: ReturnType<typeof createJsonStore>,
 *   dataFile: string,
 *   cleanup: () => Promise<void>,
 * }>} Ready-to-test app, initialized store, temp file path, and cleanup function.
 */
export async function createTestApp() {
  // Why: Each test gets its own OS temp folder so tests never interfere with each other
  // and never touch the real server/data/db.json file.
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'bookshop-pos-test-'));
  const dataFile = path.join(tempDir, 'db.json');
  const store = createJsonStore({ filePath: dataFile });
  await store.init();

  const app = createApp({ store });

  /**
   * Remove the temporary folder and data file created for this test.
   *
   * @returns {Promise<void>}
   */
  async function cleanup() {
    await fs.rm(tempDir, { recursive: true, force: true });
  }

  return { app, store, dataFile, cleanup };
}
