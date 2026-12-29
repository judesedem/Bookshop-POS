// Purpose: Create a validated, timestamped backup of the data file (SQLite or JSON) in server/backups/.
// Keeps only the newest 14 backups in server/backups/ and never prints any shop data contents.
// A SQLite database is copied with VACUUM INTO, which is safe while the server is running.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { isJsonDataFile, store } from '../src/store/index.js';
import { SCHEMA_VERSION } from '../src/store/sqliteStore.js';

export const DEFAULT_KEEP_COUNT = 14;
export const BACKUP_FILE_PATTERN = /^db-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z\.(json|db)$/;

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_BACKUP_DIR = path.resolve(SCRIPT_DIR, '..', 'backups');

/**
 * Pad a positive integer to two digits with a leading zero.
 *
 * @param {number} value - Integer to format.
 * @returns {string} Two-digit string.
 */
function pad2(value) {
  return String(value).padStart(2, '0');
}

/**
 * Build a filesystem-safe UTC backup filename with no colons (e.g. db-2026-12-02T10-15-00Z.json).
 *
 * @param {Date} [date=new Date()] - Timestamp to encode in UTC.
 * @param {'json' | 'db'} [extension='json'] - "db" for a SQLite backup.
 * @returns {string} Backup filename.
 */
export function buildBackupFilename(date = new Date(), extension = 'json') {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    throw new Error('Invalid date provided for backup filename.');
  }

  const year = date.getUTCFullYear();
  const month = pad2(date.getUTCMonth() + 1);
  const day = pad2(date.getUTCDate());
  const hours = pad2(date.getUTCHours());
  const minutes = pad2(date.getUTCMinutes());
  const seconds = pad2(date.getUTCSeconds());

  return `db-${year}-${month}-${day}T${hours}-${minutes}-${seconds}Z.${extension}`;
}

/**
 * Copy a SQLite database to a new file and check the copy.
 *
 * Why: Copying the file bytes of a live database can miss writes still in its WAL file. VACUUM INTO
 * writes one consistent, compacted file while the server keeps running.
 *
 * @param {string} sourcePath - Live database.
 * @param {string} backupPath - New file; must not exist.
 * @returns {void}
 */
function backupSqlite(sourcePath, backupPath) {
  const source = new Database(sourcePath, { readonly: true, fileMustExist: true });
  try {
    source.prepare('VACUUM INTO ?').run(backupPath);
  } finally {
    source.close();
  }

  const copy = new Database(backupPath, { readonly: true, fileMustExist: true });
  try {
    const integrity = copy.pragma('integrity_check', { simple: true });
    if (integrity !== 'ok') {
      throw new Error(`the copy failed SQLite's integrity check (${integrity}).`);
    }
    const version = copy.pragma('user_version', { simple: true });
    if (version !== SCHEMA_VERSION) {
      throw new Error(`the copy has schema ${version}, expected ${SCHEMA_VERSION}.`);
    }
  } finally {
    copy.close();
  }
}

/**
 * Choose which old backup filenames should be deleted so at most keepCount newest backups remain.
 * Ignores any filename that does not match BACKUP_FILE_PATTERN.
 *
 * @param {string[]} filenames - Filenames currently in the backups directory.
 * @param {number} [keepCount=DEFAULT_KEEP_COUNT] - Number of newest backups to keep.
 * @returns {string[]} Oldest matching filenames that should be deleted.
 */
export function selectBackupsToDelete(filenames, keepCount = DEFAULT_KEEP_COUNT) {
  const safeKeepCount = Math.max(0, Math.floor(keepCount));

  // Why: Only touch files matching our exact backup naming pattern so we never delete unrelated files.
  // Because timestamps are fixed-width UTC ISO strings, lexicographical sort equals chronological sort.
  const matching = filenames.filter((name) => BACKUP_FILE_PATTERN.test(name)).sort();

  if (matching.length <= safeKeepCount) {
    return [];
  }

  return matching.slice(0, matching.length - safeKeepCount);
}

/**
 * Copy the active data file into backupDir, verify the copy parses as JSON, and prune old backups.
 *
 * @param {{
 *   sourcePath?: string,
 *   backupDir?: string,
 *   keepCount?: number,
 *   now?: Date,
 * }} [options={}] - Optional path and retention overrides (used in tests).
 * @returns {{ backupPath: string, deletedFiles: string[] }} Summary of created and pruned files.
 */
export function runBackup(options = {}) {
  const sourcePath = options.sourcePath ? path.resolve(options.sourcePath) : store.getFilePath();
  const backupDir = options.backupDir ? path.resolve(options.backupDir) : DEFAULT_BACKUP_DIR;
  const keepCount = options.keepCount ?? DEFAULT_KEEP_COUNT;
  const now = options.now ?? new Date();

  if (!fs.existsSync(sourcePath)) {
    throw new Error(`Data file not found at ${sourcePath}`);
  }

  fs.mkdirSync(backupDir, { recursive: true });

  const isJson = isJsonDataFile(sourcePath);
  const backupFilename = buildBackupFilename(now, isJson ? 'json' : 'db');
  const backupPath = path.join(backupDir, backupFilename);

  // Why: Check the backup before reporting success so a truncated or corrupt backup is never kept.
  try {
    if (isJson) {
      fs.copyFileSync(sourcePath, backupPath);
      try {
        JSON.parse(fs.readFileSync(backupPath, 'utf8'));
      } catch (parseError) {
        throw new Error('copied file is not valid JSON.', { cause: parseError });
      }
    } else {
      backupSqlite(sourcePath, backupPath);
    }
  } catch (err) {
    if (fs.existsSync(backupPath)) {
      fs.unlinkSync(backupPath);
    }
    throw new Error(`Backup verification failed: ${err.message}`, { cause: err });
  }

  const existingEntries = fs.readdirSync(backupDir);
  const deletedFiles = selectBackupsToDelete(existingEntries, keepCount);

  for (const fileName of deletedFiles) {
    fs.unlinkSync(path.join(backupDir, fileName));
  }

  return { backupPath, deletedFiles };
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  try {
    const { backupPath, deletedFiles } = runBackup();
    const prunedSuffix =
      deletedFiles.length > 0 ? ` (pruned ${deletedFiles.length} old backup(s))` : '';
    console.log(`Backup created: ${backupPath}${prunedSuffix}`);
  } catch (err) {
    console.error(`Backup failed: ${err.message}`);
    process.exitCode = 1;
  }
}
