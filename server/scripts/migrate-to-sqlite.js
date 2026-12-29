// Purpose: Copy every record from the JSON data file into a new SQLite database, then verify the copy.
// Usage (stop the server first): npm run migrate-to-sqlite
//        npm run migrate-to-sqlite -- --from data/db.json --to data/bookshop.db
// The JSON file is only read, never changed or deleted: keep it as a backup.

import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { fileURLToPath } from 'node:url';
import { DEFAULT_DATA_FILE, LEGACY_JSON_DATA_FILE } from '../src/store/index.js';
import { createJsonStore } from '../src/store/jsonStore.js';
import { createSqliteStore } from '../src/store/sqliteStore.js';
import { COLLECTION_NAMES } from '../src/store/state.js';

/**
 * Remove a database file and the WAL files SQLite keeps next to it.
 *
 * @param {string} filePath - Database path.
 * @returns {void}
 */
function removeDatabase(filePath) {
  for (const suffix of ['', '-wal', '-shm']) {
    fs.rmSync(`${filePath}${suffix}`, { force: true });
  }
}

/**
 * Copy a JSON data file into a new SQLite database and check that every record arrived intact.
 *
 * @param {{ from?: string, to?: string }} [options] - Source JSON file and target database.
 * @returns {Promise<{ from: string, to: string, counts: Record<string, number> }>} What was copied.
 */
export async function migrateJsonToSqlite(options = {}) {
  const from = path.resolve(options.from ?? LEGACY_JSON_DATA_FILE);
  const to = path.resolve(options.to ?? DEFAULT_DATA_FILE);

  if (!fs.existsSync(from)) {
    throw new Error(`No JSON data file at "${from}". Nothing to migrate.`);
  }
  if (fs.existsSync(to)) {
    throw new Error(
      `A database already exists at "${to}". Move it away first; this script never overwrites data.`,
    );
  }

  // Why: The JSON store's own loader checks the file's shape, so a damaged file stops here.
  const source = createJsonStore({ filePath: from });
  await source.init();
  const snapshot = Object.fromEntries(
    [...COLLECTION_NAMES, 'counters'].map((name) => [name, source.read(name)]),
  );

  // Why: Build under a temporary name and rename only after the check passes, so a failed or
  // interrupted run never leaves a half-filled database where the server would open it.
  const partial = `${to}.partial`;
  removeDatabase(partial);
  try {
    const target = createSqliteStore({ filePath: partial });
    await target.init();
    await target.transaction((draft) => {
      for (const name of COLLECTION_NAMES) {
        draft[name] = snapshot[name];
      }
      draft.counters = snapshot.counters;
    });
    await target.close();

    const check = createSqliteStore({ filePath: partial });
    await check.init();
    try {
      for (const name of [...COLLECTION_NAMES, 'counters']) {
        if (!isDeepStrictEqual(check.read(name), snapshot[name])) {
          throw new Error(`"${name}" in the new database does not match the JSON file.`);
        }
      }
    } finally {
      await check.close();
    }

    fs.renameSync(partial, to);
    for (const suffix of ['-wal', '-shm']) {
      if (fs.existsSync(`${partial}${suffix}`)) {
        fs.renameSync(`${partial}${suffix}`, `${to}${suffix}`);
      }
    }
  } catch (err) {
    removeDatabase(partial);
    throw err;
  }

  const counts = Object.fromEntries(COLLECTION_NAMES.map((name) => [name, snapshot[name].length]));
  return { from, to, counts };
}

/**
 * Read "--from <path>" and "--to <path>" from the command line.
 *
 * @param {string[]} argv - Arguments after the script name.
 * @returns {{ from?: string, to?: string }} Options.
 */
function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    if (flag === '--from' || flag === '--to') {
      const value = argv[index + 1];
      if (!value) {
        throw new Error(`${flag} needs a file path.`);
      }
      options[flag.slice(2)] = value;
      index += 1;
    } else {
      throw new Error(`Unknown option "${flag}". Use --from <json file> and --to <database>.`);
    }
  }
  return options;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const { from, to, counts } = await migrateJsonToSqlite(parseArgs(process.argv.slice(2)));
    const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
    console.log(`Copied ${total} records from ${from} to ${to}, and checked every one.`);
    for (const [name, count] of Object.entries(counts)) {
      if (count > 0) {
        console.log(`  ${name}: ${count}`);
      }
    }
    console.log(
      'The JSON file was not changed. Keep it as a backup. If .env sets DATA_FILE to the .json file, remove that line (or point it at the new database) before starting the server.',
    );
  } catch (err) {
    console.error(`Migration failed: ${err.message}`);
    process.exitCode = 1;
  }
}
