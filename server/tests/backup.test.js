// Purpose: Unit tests for scripts/backup.js filename generation, retention pruning, and JSON validation.
// Uses isolated temp directories so tests never touch server/data/db.json or server/backups/.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { buildBackupFilename, runBackup, selectBackupsToDelete } from '../scripts/backup.js';
import { createSqliteStore } from '../src/store/sqliteStore.js';

const tempDirs = [];

/**
 * Create a temporary directory and register it for cleanup after each test.
 *
 * @returns {string} Path to the created temp directory.
 */
function makeTempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bookshop-pos-backup-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('scripts/backup', () => {
  describe('buildBackupFilename', () => {
    it('formats a UTC date into a colon-free filename', () => {
      const date = new Date('2026-12-02T10:15:09.000Z');
      expect(buildBackupFilename(date)).toBe('db-2026-12-02T10-15-09Z.json');
    });

    it('throws on an invalid date', () => {
      expect(() => buildBackupFilename(new Date('invalid'))).toThrow();
    });
  });

  describe('selectBackupsToDelete', () => {
    it('returns an empty list when total matching backups do not exceed keepCount', () => {
      const files = ['db-2026-12-01T10-00-00Z.json', 'db-2026-12-02T10-00-00Z.json', 'notes.txt'];
      expect(selectBackupsToDelete(files, 14)).toEqual([]);
      expect(selectBackupsToDelete(files, 2)).toEqual([]);
    });

    it('selects only the oldest matching backups beyond keepCount and ignores unrelated files', () => {
      const files = [
        'README.md',
        'db-2026-11-04T08-00-00Z.json',
        'db-2026-11-01T08-00-00Z.json',
        'db-2026-11-03T08-00-00Z.json',
        'db-2026-11-02T08-00-00Z.json',
        'manual-copy.json',
      ];

      expect(selectBackupsToDelete(files, 2)).toEqual([
        'db-2026-11-01T08-00-00Z.json',
        'db-2026-11-02T08-00-00Z.json',
      ]);
    });
  });

  describe('runBackup', () => {
    it('copies valid JSON, verifies it, and prunes older backups beyond keepCount', () => {
      const dir = makeTempDir();
      const sourcePath = path.join(dir, 'db.json');
      const backupDir = path.join(dir, 'backups');

      fs.writeFileSync(sourcePath, JSON.stringify({ brand: [], product: [] }), 'utf8');
      fs.mkdirSync(backupDir, { recursive: true });

      // Seed 2 existing backups + 1 unrelated file
      fs.writeFileSync(path.join(backupDir, 'db-2026-11-01T00-00-00Z.json'), '{}', 'utf8');
      fs.writeFileSync(path.join(backupDir, 'db-2026-11-02T00-00-00Z.json'), '{}', 'utf8');
      fs.writeFileSync(path.join(backupDir, 'keep-me.txt'), 'unrelated', 'utf8');

      const result = runBackup({
        sourcePath,
        backupDir,
        keepCount: 2,
        now: new Date('2026-11-03T00-00-00Z'.replace(/-(\d{2})-(\d{2})Z$/, ':$1:$2Z')),
      });

      expect(path.basename(result.backupPath)).toBe('db-2026-11-03T00-00-00Z.json');
      expect(result.deletedFiles).toEqual(['db-2026-11-01T00-00-00Z.json']);
      expect(fs.existsSync(result.backupPath)).toBe(true);
      expect(fs.existsSync(path.join(backupDir, 'db-2026-11-01T00-00-00Z.json'))).toBe(false);
      expect(fs.existsSync(path.join(backupDir, 'db-2026-11-02T00-00-00Z.json'))).toBe(true);
      expect(fs.existsSync(path.join(backupDir, 'keep-me.txt'))).toBe(true);
    });

    it('rejects and removes a corrupt JSON copy', () => {
      const dir = makeTempDir();
      const sourcePath = path.join(dir, 'db.json');
      const backupDir = path.join(dir, 'backups');

      fs.writeFileSync(sourcePath, '{ not valid json', 'utf8');

      expect(() =>
        runBackup({
          sourcePath,
          backupDir,
          now: new Date('2026-12-02T10:15:00.000Z'),
        }),
      ).toThrow(/not valid JSON/i);

      expect(fs.readdirSync(backupDir)).toEqual([]);
    });

    it('backs up a SQLite database while it is open, and the copy holds every record', async () => {
      const dir = makeTempDir();
      const sourcePath = path.join(dir, 'bookshop.db');
      const backupDir = path.join(dir, 'backups');
      const store = createSqliteStore({ filePath: sourcePath });
      await store.init();
      await store.transaction((draft) => {
        draft.supplier.push({ supplier_id: 's1', name: 'Accra Books', phone: null, active: true });
        draft.counters.bill_no = 3;
      });

      // Why: The store stays open, as it would with the server running; the last write may still
      // be only in the WAL file, which a plain file copy would miss.
      const result = runBackup({
        sourcePath,
        backupDir,
        now: new Date('2026-12-02T10:15:00.000Z'),
      });
      await store.close();

      expect(path.basename(result.backupPath)).toBe('db-2026-12-02T10-15-00Z.db');
      const copy = new Database(result.backupPath, { readonly: true });
      expect(copy.pragma('integrity_check', { simple: true })).toBe('ok');
      expect(copy.prepare('SELECT key FROM supplier').all()).toEqual([{ key: 's1' }]);
      expect(copy.prepare('SELECT value FROM counters').get()).toEqual({ value: 3 });
      copy.close();
    });

    it('prunes SQLite backups with the same rule as JSON backups', () => {
      const names = ['db-2026-11-01T00-00-00Z.db', 'db-2026-11-02T00-00-00Z.db', 'other.db'];
      expect(selectBackupsToDelete(names, 1)).toEqual(['db-2026-11-01T00-00-00Z.db']);
    });
  });
});
