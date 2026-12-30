import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { Pool } from "pg";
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
  connection = db;
  return db;
}

export type Query = (
  sql: string,
  ...args: (string | number | Buffer | null)[]
) => Promise<Record<string, unknown>[]>;
let pool: Pool | undefined;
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
  const client = await pool.connect();
  try {
    await client.query(
      write ? "BEGIN" : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
    );
    await client.query("SET LOCAL search_path TO jg_kasse");
    // Serialize changes to keep role checks, year locks and writes atomic across instances.
    if (write) await client.query("SELECT pg_advisory_xact_lock(174529830)");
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
