import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { Pool } from "pg";
const partnerSchema = `CREATE TABLE IF NOT EXISTS event_partners(
 event INTEGER PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
 partner TEXT NOT NULL, partner_income BIGINT NOT NULL CHECK(partner_income>=0),
 partner_cost BIGINT NOT NULL CHECK(partner_cost>=0), paid BIGINT NOT NULL DEFAULT 0)`;
const notesSchema = `CREATE TABLE IF NOT EXISTS event_notes(
 id TEXT PRIMARY KEY, event INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
 author_id INTEGER REFERENCES users(id) ON DELETE SET NULL, author TEXT NOT NULL,
 body TEXT NOT NULL, created BIGINT NOT NULL, done INTEGER NOT NULL DEFAULT 0);
 CREATE INDEX IF NOT EXISTS event_notes_by_event ON event_notes(event,created)`;
const tillSchema = `CREATE TABLE IF NOT EXISTS event_tills(
 event INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
 slot INTEGER NOT NULL CHECK(slot BETWEEN 1 AND 5),
 name TEXT NOT NULL, opening BIGINT NOT NULL CHECK(opening>=0),
 closing BIGINT CHECK(closing>=0), opening_counts TEXT, closing_counts TEXT, PRIMARY KEY(event,slot))`;
let connection: DatabaseSync;
function database() {
  if (connection) return connection;
  const dir = process.env.KASSE_DIR || ".kasse";
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(dir + "/data.sqlite");
  db.exec(`PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT UNIQUE COLLATE NOCASE,role TEXT,salt TEXT,hash BLOB);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,uid INTEGER REFERENCES users ON DELETE CASCADE,expires INTEGER);
CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT,day TEXT);
CREATE TABLE IF NOT EXISTS entries(id INTEGER PRIMARY KEY AUTOINCREMENT,event INTEGER REFERENCES events,title TEXT,day TEXT,category TEXT,amount INTEGER,status TEXT,person TEXT,method TEXT,mime TEXT,attachment BLOB);
CREATE TABLE IF NOT EXISTS cash_counts(year INTEGER PRIMARY KEY,counts TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS audits(year INTEGER PRIMARY KEY,opening INTEGER,cash INTEGER,bank INTEGER,closed INTEGER);`);
  db.exec(tillSchema);
  db.exec(notesSchema);
  db.exec(partnerSchema);
  if (
    !db
      .prepare("PRAGMA table_info(entries)")
      .all()
      .some((c) => c.name === "uploader")
  )
    db.exec("ALTER TABLE entries ADD COLUMN uploader TEXT");
  const columns = db.prepare("PRAGMA table_info(event_tills)").all();
  for (const key of ["opening_counts", "closing_counts"]) {
    if (!columns.some((c) => c.name === key))
      db.exec("ALTER TABLE event_tills ADD COLUMN " + key + " TEXT");
  }
  connection = db;
  return db;
}

export type Query = (
  sql: string,
  ...args: (string | number | Buffer | null)[]
) => Promise<Record<string, unknown>[]>;
let pool: Pool | undefined;
let initialized: Promise<void> | undefined;
async function ensureSchema(pool: Pool) {
  const client = await pool.connect();
  try {
    // Most instances start with an up-to-date schema. Avoid an exclusive lock on that path.
    if (
      (
        await client.query(
          "SELECT 1 FROM information_schema.columns WHERE table_schema='jg_kasse' AND table_name='event_tills' AND column_name='opening_counts' AND to_regclass('jg_kasse.event_partners') IS NOT NULL AND to_regclass('jg_kasse.event_notes') IS NOT NULL AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='jg_kasse' AND table_name='entries' AND column_name='uploader')",
        )
      ).rowCount
    )
      return;
    await client.query("BEGIN");
    await client.query("SET LOCAL search_path TO jg_kasse");
    await client.query("SELECT pg_advisory_xact_lock(174529830)");
    if (
      !(await client.query("SELECT to_regclass('jg_kasse.event_tills') AS tbl"))
        .rows[0].tbl
    )
      await client.query(tillSchema);
    else if (
      !(
        await client.query(
          "SELECT 1 FROM information_schema.columns WHERE table_schema='jg_kasse' AND table_name='event_tills' AND column_name='opening_counts'",
        )
      ).rowCount
    )
      await client.query(
        "ALTER TABLE event_tills ADD COLUMN IF NOT EXISTS opening_counts TEXT, ADD COLUMN IF NOT EXISTS closing_counts TEXT",
      );
    await client.query(notesSchema);
    await client.query(partnerSchema);
    await client.query(
      "ALTER TABLE entries ADD COLUMN IF NOT EXISTS uploader TEXT",
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
export async function withDatabase<T>(
  write: boolean,
  handle: (query: Query) => Promise<T>,
) {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    if (process.env.VERCEL)
      throw Object.assign(new Error("DATABASE_URL missing"), {
        code: "NO_DATABASE",
      });
    const db = database();
    db.exec(write ? "BEGIN IMMEDIATE" : "BEGIN");
    try {
      const result = await handle(async (sql, ...args) =>
        db.prepare(sql).all(...args),
      );
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  if (!pool) {
    pool = new Pool({
      connectionString,
      max: 4,
      connectionTimeoutMillis: 10000,
      idleTimeoutMillis: 10000,
    });
    pool.on("error", () =>
      console.error("Kasse: PostgreSQL-Verbindung unterbrochen"),
    );
  }
  initialized ??= ensureSchema(pool).catch((error) => {
    initialized = undefined;
    throw error;
  });
  await initialized;
  const client = await pool.connect();
  try {
    // Send transaction setup in one round trip. All statements here are static.
    await client.query(
      write
        ? "BEGIN; SET LOCAL search_path TO jg_kasse; SELECT pg_advisory_xact_lock(174529830)"
        : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SET LOCAL search_path TO jg_kasse",
    );
    const result = await handle(async (sql, ...args) => {
      let i = 0;
      const { rows, fields } = await client.query(
        sql.replace(/\?/g, () => "$" + ++i),
        args,
      );
      // PostgreSQL returns bigint (including SUM) and numeric as strings.
      for (const field of fields ?? [])
        if ([20, 1700].includes(field.dataTypeID)) {
          for (const row of rows)
            if (row[field.name] !== null) {
              const value = Number(row[field.name]);
              if (!Number.isSafeInteger(value))
                throw new Error("Invalid amount");
              row[field.name] = value;
            }
        }
      return rows;
    });
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
