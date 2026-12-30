import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  cashTotal,
  denominations,
  type Counts,
  roles,
  states,
  type User,
} from "../model";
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
function check(ok: unknown, msg = "Ungültige Eingabe."): asserts ok {
  if (!ok) throw new Error(msg);
}
const random = () => randomBytes(32).toString("hex");
function handle(req: NextRequest, form: FormData, bytes: Buffer | null) {
  const db = database();
  const one = (sql: string, ...args: SQLInputValue[]) =>
    db.prepare(sql).get(...args);
  const all = (sql: string, ...args: SQLInputValue[]) =>
    db.prepare(sql).all(...args);
  const run = (sql: string, ...args: SQLInputValue[]) =>
    db.prepare(sql).run(...args);
  const field = (key: string) => String(form.get(key) ?? "").trim();
  function required(key: string) {
    const v = field(key);
    check(v && v.length <= 150);
    return v;
  }
  function money(key: string) {
    const value = required(key).replace(",", ".");
    check(
      /^-?\d{1,9}(\.\d{1,2})?$/.test(value),
      "Bitte einen gültigen Eurobetrag angeben.",
    );
    return Math.round(Number(value) * 100);
  }
  const year = Number(req.nextUrl.searchParams.get("year"));
  check(Number.isInteger(year) && year >= 1900 && year <= 9999);
  const prefix = year + "-%";
  const token = req.cookies.get("jg")?.value || "";
  const user = one(
    "SELECT id,name,role FROM users JOIN sessions ON uid=id WHERE token=? AND expires>?",
    token,
    Date.now(),
  ) as User | undefined;
  const setup = !one("SELECT id FROM users LIMIT 1");
  const admin = user?.role === roles[0],
    member = user?.role === roles[2];
  const action = field("action"),
    id = Number(field("id"));
  const audit = one("SELECT * FROM audits WHERE year=?", year);
  const response = NextResponse.json({ ok: true });
  if (!action) {
    check(req.method === "GET");
    if (!user) return NextResponse.json({ setup });
    const file = req.nextUrl.searchParams.get("file");
    if (file) {
      check(!member);
      const row = one("SELECT mime,attachment FROM entries WHERE id=?", file);
      check(row?.attachment);
      return new Response(Buffer.from(row.attachment as Uint8Array), {
        headers: {
          "Content-Type": String(row.mime),
          "Content-Disposition":
            'attachment; filename="Beleg.' +
            String(row.mime).split("/")[1] +
            '"',
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "private, no-store",
        },
      });
    }
    const visible = !member || audit?.closed;
    return NextResponse.json(
      {
        user,
        setup,
        years: all(
          member
            ? "SELECT year FROM audits WHERE closed=1"
            : "SELECT year FROM audits UNION SELECT CAST(substr(day,1,4) AS INTEGER) FROM events",
        ).map((r) => r.year),
        users: admin ? all("SELECT id,name,role FROM users") : [],
        counts: admin
          ? (JSON.parse(
              String(
                one("SELECT counts FROM cash_counts WHERE year=?", year)
                  ?.counts ?? "null",
              ),
            ) ?? undefined)
          : undefined,
        audit: visible ? audit : undefined,
        events: visible
          ? all(
              `SELECT e.*,sum(CASE WHEN b.amount>0 THEN b.amount ELSE 0 END) income,sum(CASE WHEN b.amount<0 AND b.status IN ('Erstattet','Direkt bezahlt') THEN -b.amount ELSE 0 END) cost FROM events e LEFT JOIN entries b ON e.id=b.event WHERE e.day LIKE ? GROUP BY e.id ORDER BY e.day DESC`,
              prefix,
            )
          : [],
        entries: member
          ? []
          : all(
              "SELECT id,event,title,day,category,amount,status,person,method,mime,attachment IS NOT NULL AS file FROM entries WHERE day LIKE ? ORDER BY day DESC,id DESC",
              prefix,
            ),
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  }
  if (action === "logout") {
    run("DELETE FROM sessions WHERE token=?", token);
    response.cookies.delete("jg");
    return response;
  }
  if (["login", "setup", "user"].includes(action)) {
    const name = required("name"),
      pass = String(form.get("password") || "");
    check(pass.length <= 256);
    if (action !== "login") {
      check(action === "setup" ? setup : admin);
      const role = action === "setup" ? roles[0] : required("role");
      check(roles.includes(role));
      check(
        !one("SELECT id FROM users WHERE name=? AND id<>?", name, id),
        "Name ist schon vergeben.",
      );
      if (id) {
        check(
          admin &&
            action === "user" &&
            one("SELECT id FROM users WHERE id=?", id) &&
            (id !== user?.id || role === roles[0]),
        );
        run("UPDATE users SET name=?,role=? WHERE id=?", name, role, id);
        run("DELETE FROM sessions WHERE uid=? AND token<>?", id, token);
        if (!pass) return response;
      }
      check(pass.length >= 10, "Mindestens 10 Zeichen erforderlich.");
      const salt = random(),
        hash = scryptSync(pass, salt, 64);
      if (id) run("UPDATE users SET salt=?,hash=? WHERE id=?", salt, hash, id);
      else
        run(
          "INSERT INTO users(name,role,salt,hash) VALUES(?,?,?,?)",
          name,
          role,
          salt,
          hash,
        );
      if (action === "user") return response;
    }
    const account = one("SELECT * FROM users WHERE name=?", name);
    const hash = scryptSync(pass, String(account?.salt), 64);
    check(
      account && timingSafeEqual(hash, account.hash as Uint8Array),
      "Name oder Passwort falsch.",
    );
    const key = random();
    run("DELETE FROM sessions WHERE expires<? OR token=?", Date.now(), token);
    run(
      "INSERT INTO sessions VALUES(?,?,?)",
      key,
      account.id,
      Date.now() + 43200000,
    );
    response.cookies.set("jg", key, {
      httpOnly: true,
      sameSite: "strict",
      secure: req.nextUrl.protocol === "https:",
      maxAge: 43200,
      path: "/",
    });
    return response;
  }
  check(user && !member, "Keine Berechtigung.");
  if (action === "deleteUser") {
    check(admin && id !== user.id);
    run("DELETE FROM users WHERE id=?", id);
    return response;
  }
  if (action === "reopen") {
    check(admin);
    run("UPDATE audits SET closed=0 WHERE year=?", year);
    return response;
  }
  check(!audit?.closed, "Das Jahr ist abgeschlossen.");
  if (action === "audit") {
    check(admin);
    const closed = Number(field("closed") === "on");
    check(
      !closed ||
        !one(
          "SELECT id FROM entries WHERE day LIKE ? AND status IN ('Erhalten','Privat bezahlt')",
          prefix,
        ),
      "Bitte zuerst alle offenen Rechnungen klären.",
    );
    let cash: number;
    if (field("keepCash") === "on") {
      check(audit && !one("SELECT year FROM cash_counts WHERE year=?", year));
      cash = Number(audit.cash);
    } else {
      const counts: Counts = {};
      for (const value of denominations) {
        const key = "count_" + value;
        const input = field(key) || "0";
        check(
          form.has(key) && /^\d{1,9}$/.test(input),
          "Bitte nur ganze, nicht negative Stückzahlen eintragen.",
        );
        counts[value] = Number(input);
      }
      cash = cashTotal(counts);
      check(cash <= 99999999999, "Bargeldbestand zu hoch.");
      run(
        "INSERT OR REPLACE INTO cash_counts(year,counts) VALUES(?,?)",
        year,
        JSON.stringify(counts),
      );
    }
    run(
      "INSERT OR REPLACE INTO audits VALUES(?,?,?,?,?)",
      year,
      money("opening"),
      cash,
      money("bank"),
      closed,
    );
    return response;
  }
  if (action === "deleteEvent" || action === "deleteEntry") {
    check(admin);
    if (action === "deleteEvent")
      check(
        !one("SELECT id FROM entries WHERE event=?", id),
        "Das Event enthält noch Buchungen.",
      );
    run(
      "DELETE FROM " +
        (action === "deleteEvent" ? "events" : "entries") +
        " WHERE id=? AND day LIKE ?",
      id,
      prefix,
    );
    return response;
  }
  const day = required("day");
  check(
    day.startsWith(year + "-") &&
      Number.isFinite(Date.parse(day)) &&
      new Date(day).toISOString().slice(0, 10) === day,
  );
  if (action === "event") {
    check(admin);
    if (id)
      run(
        "UPDATE events SET name=?,day=? WHERE id=? AND day LIKE ?",
        required("name"),
        day,
        id,
        prefix,
      );
    else run("INSERT INTO events(name,day) VALUES(?,?)", required("name"), day);
    return response;
  }
  check(action === "entry");
  const event = Number(required("event")),
    status = required("status"),
    amount = money("amount");
  check(amount > 0 && states.includes(status));
  check(one("SELECT id FROM events WHERE id=? AND day LIKE ?", event, prefix));
  check(
    admin || (!id && status === states[0] && bytes),
    "Schäffer können nur neue Belege einreichen.",
  );
  const person = [states[1], states[2]].includes(status)
    ? required("person")
    : "";
  const method = [states[0], states[1]].includes(status)
    ? ""
    : required("method");
  check(["", "Bar", "Konto"].includes(method));
  const values = [
    event,
    required("title"),
    day,
    required("category"),
    status === states[4] ? amount : -amount,
    status,
    person,
    method,
  ];
  const mime = bytes ? (form.get("file") as File).type : null;
  check(
    !bytes ||
      [
        "image/jpeg",
        "image/png",
        "image/webp",
        "image/heic",
        "application/pdf",
      ].includes(String(mime)),
    "Bitte Foto oder PDF auswählen.",
  );
  if (id) {
    check(one("SELECT id FROM entries WHERE id=? AND day LIKE ?", id, prefix));
    run(
      "UPDATE entries SET event=?,title=?,day=?,category=?,amount=?,status=?,person=?,method=?,mime=coalesce(?,mime),attachment=coalesce(?,attachment) WHERE id=?",
      ...values,
      mime,
      bytes,
      id,
    );
  } else
    run(
      "INSERT INTO entries(event,title,day,category,amount,status,person,method,mime,attachment) VALUES(?,?,?,?,?,?,?,?,?,?)",
      ...values,
      mime,
      bytes,
    );
  return response;
}
export function GET(req: NextRequest) {
  try {
    return handle(req, new FormData(), null);
  } catch {
    return NextResponse.json(
      { error: "Daten nicht verfügbar." },
      { status: 400 },
    );
  }
}
export async function POST(req: NextRequest) {
  if (
    req.headers.get("x-jg") !== "1" ||
    Number(req.headers.get("content-length")) > 11500000
  )
    return NextResponse.json(
      { error: "Anfrage abgelehnt. Maximal 10 MB." },
      { status: 400 },
    );
  try {
    const form = await req.formData(),
      file = form.get("file");
    check(
      !(file instanceof File) || file.size <= 10485760,
      "Maximal 10 MB pro Beleg.",
    );
    const bytes =
      file instanceof File && file.size
        ? Buffer.from(await file.arrayBuffer())
        : null;
    const db = database();
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = handle(req, form, bytes);
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error &&
          error.constructor === Error &&
          !("code" in error)
            ? error.message
            : "Speichern fehlgeschlagen.",
      },
      { status: 400 },
    );
  }
}
