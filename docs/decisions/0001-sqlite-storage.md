# 0001. Store shop data in SQLite

- **Status:** Accepted, 2026-12-29. To confirm with the lecturer (see "Open items" in `docs/data-model.md`); going back to the JSON file is one setting.
- **Deciders:** Jude Sedem

## Context

All shop data lived in one JSON file, `server/data/db.json`. The JSON store keeps every record in memory, runs one transaction at a time, and writes atomically (temp file and rename). F8 of the security review made it share unchanged records and re-serialize only changed collections, but it still **rewrites the whole file on every write**. At 100,000 sales (about three years of a busy shop, 55 MB) one sale took 170 ms, almost all of it writing the file, and the cost grows with every sale recorded.

Other limits of a single JSON file:

- Nothing below the services enforces uniqueness: a bug could store two sales with one `Idempotency-Key` or bill number.
- A backup is a plain file copy, which is only safe while nothing writes.
- Nothing can read the data except the server.

## Options considered

1. **Keep the JSON file.** No work, but write time keeps growing with the data.
2. **SQLite as a record store behind the existing store API (chosen).** Same in-memory reads and transaction model; each transaction writes only the rows it changed. No repository or service changes.
3. **SQLite with SQL queries in every repository.** Lower memory use and no startup load, but rewrites every repository and most services and their tests at once, and the in-memory reads are not the bottleneck (the sales list takes 33–42 ms at 100,000 sales).
4. **Postgres.** Needs a database server on the shop machine or a network connection to one. Too much to run for one shop and one user.

## Decision

Option 2, with `better-sqlite3`, the most widely used SQLite driver for Node.js. Node's built-in `node:sqlite` was not used because it is still experimental in Node 22.

- `createStore()` picks the driver from the `DATA_FILE` extension: `.json` keeps the JSON store, anything else (default `data/bookshop.db`) uses SQLite. Both share `src/store/state.js` and pass the same test suite (242 tests; CI runs it on both).
- One table per collection: a `key` primary key (the record's ID from `docs/data-model.md`; line items use two IDs) and the record as JSON, checked with `json_valid`. Tables are `STRICT`.
- Unique indexes on `bill_no`, `barcode`, `sale_void.sale_id` and every `idempotency_key`, so the database refuses duplicates even if a service bug allows one.
- One SQLite transaction per store transaction. Memory is swapped only after `COMMIT`, so a failed write changes neither disk nor memory.
- `journal_mode=WAL` (backups can read while the server writes) and `synchronous=FULL` (a committed sale survives a power cut).
- `PRAGMA user_version` holds the schema version. A database from a newer server is refused.
- `npm run migrate-to-sqlite` copies `data/db.json`, verifies every record and never changes the JSON file. The server refuses to start next to an unmigrated `data/db.json`, so an upgrade never looks like lost data.
- `npm run backup` uses `VACUUM INTO` and checks the copy with `PRAGMA integrity_check`.

## Consequences

Measured with `npm run bench` at 100,000 sales (median of 5 runs):

|                                 | JSON file | SQLite |
| ------------------------------- | --------- | ------ |
| Record a sale                   | 170 ms    | 46 ms  |
| Sales list (20)                 | 33 ms     | 42 ms  |
| Dashboard                       | 170 ms    | 191 ms |
| Server start (load all records) | 346 ms    | 481 ms |
| Size on disk                    | 55 MB     | 113 MB |

- A sale is about 3.7 times faster, and write time no longer grows with the size of the data. Reads are unchanged within noise.
- The file is about twice as large (keys and the unique indexes), and start-up is a little slower. Both are acceptable for one shop.
- Memory use is unchanged: every record is still loaded at start. If that becomes a problem, option 3 can be done one repository at a time, since the tables already hold one record per row.
- A new collection needs an entry in `RECORD_KEYS` and a schema version bump (see `server/AI_GUIDE.md`, Store Rules).
- Restoring a backup must delete the old `-wal` and `-shm` files first (see `server/README.md`, Backup & restore).
- The minimum Node.js version rose from 22.13.0 to 22.14.0: `better-sqlite3` 13 crashes on 22.13. The store checks the version before opening the database.
- The database file can be opened with any SQLite tool for inspection. Only the server may write to it.
