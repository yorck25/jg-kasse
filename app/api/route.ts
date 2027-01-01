import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  splitResult,
  cashTotal,
  denominations,
  type Counts,
  roles,
  states,
  type User,
} from "../model";
import { withDatabase, type Query } from "./database";
const eventTotals = `SELECT e.*,p.partner,p.partner_income,p.partner_cost,p.paid,
              sum(CASE WHEN b.amount>0 THEN b.amount ELSE 0 END)
                + coalesce((SELECT sum(t.closing-t.opening) FROM event_tills t WHERE t.event=e.id AND t.closing IS NOT NULL),0) income,
              sum(CASE WHEN b.amount<0 AND b.status IN ('Privat bezahlt','Erstattet','Direkt bezahlt') THEN -b.amount ELSE 0 END) cost
              FROM events e LEFT JOIN entries b ON e.id=b.event LEFT JOIN event_partners p ON p.event=e.id
              WHERE e.day LIKE ? GROUP BY e.id,p.partner,p.partner_income,p.partner_cost,p.paid ORDER BY e.day DESC`;
class InputError extends Error {}
function check(ok: unknown, msg = "Ungültige Eingabe."): asserts ok {
  if (!ok) throw new InputError(msg);
}
const random = () => randomBytes(32).toString("hex");
async function handle(
  req: NextRequest,
  form: FormData,
  bytes: Buffer | null,
  all: Query,
) {
  const one: (
    ...args: Parameters<Query>
  ) => Promise<Record<string, unknown> | undefined> = async (...args) =>
    (await all(...args))[0];
  const run = all;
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
  function tillCounts(key: string, amount: number | null) {
    const raw = field(key);
    if (!raw) return null;
    let counts: Counts;
    try {
      counts = JSON.parse(raw);
    } catch {
      throw new InputError("Ungültige Stückelung.");
    }
    check(
      counts &&
        typeof counts === "object" &&
        !Array.isArray(counts) &&
        Object.entries(counts).every(
          ([unit, n]) =>
            String(Number(unit)) === unit &&
            denominations.includes(Number(unit)) &&
            Number.isInteger(n) &&
            n >= 0 &&
            n <= 999999999,
        ),
      "Ungültige Stückelung.",
    );
    check(
      amount !== null && cashTotal(counts) === amount,
      "Stückelung und Kassenbetrag stimmen nicht überein.",
    );
    return JSON.stringify(counts);
  }
  const year = Number(req.nextUrl.searchParams.get("year"));
  check(Number.isInteger(year) && year >= 1900 && year <= 9999);
  const prefix = year + "-%";
  const token = req.cookies.get("jg")?.value || "";
  const user = token
    ? ((await one(
        "SELECT id,name,role FROM users JOIN sessions ON uid=id WHERE token=? AND expires>?",
        token,
        Date.now(),
      )) as User | undefined)
    : undefined;
  const admin = user?.role === roles[0],
    member = user?.role === roles[2];
  const action = field("action"),
    id = Number(field("id"));
  const setup =
    !user &&
    (!action || action === "setup") &&
    !(await one("SELECT id FROM users LIMIT 1"));
  if (setup && process.env.DATABASE_URL) throw new Error("Missing admin");
  const withState = req.headers.get("x-jg-state") === "1";
  async function saved(current = user) {
    if (!withState) return NextResponse.json({ ok: true });
    check(current);
    return ledger(current);
  }
  async function ledger(current: User) {
    const admin = current.role === roles[0],
      member = current.role === roles[2];
    const audit = await one("SELECT * FROM audits WHERE year=?", year);
    const visible = !member || audit?.closed;
    return NextResponse.json(
      {
        user: current,
        setup: false,
        years: (
          await all(
            member
              ? "SELECT year FROM audits WHERE closed=1"
              : "SELECT year FROM audits UNION SELECT CAST(substr(day,1,4) AS INTEGER) FROM events",
          )
        ).map((r) => r.year),
        users: admin ? await all("SELECT id,name,role FROM users") : [],
        counts: admin
          ? (JSON.parse(
              String(
                (await one("SELECT counts FROM cash_counts WHERE year=?", year))
                  ?.counts ?? "null",
              ),
            ) ?? undefined)
          : undefined,
        tills: member
          ? []
          : await all(
              "SELECT t.* FROM event_tills t JOIN events e ON e.id=t.event WHERE e.day LIKE ? ORDER BY t.event,t.slot",
              prefix,
            ),
        audit: visible ? audit : undefined,
        events: visible
          ? (await all(eventTotals, prefix)).map(
              ({ partner, partner_income, partner_cost, paid, ...event }) => {
                if (!partner) return { ...event, shared: false, remaining: 0 };
                const split = {
                  partner: String(partner),
                  partner_income: Number(partner_income),
                  partner_cost: Number(partner_cost),
                  paid: Number(paid),
                  ownIncome: Number(event.income),
                  ownCost: Number(event.cost),
                };
                const { transfer, remaining } = splitResult(split);
                return {
                  ...event,
                  shared: true,
                  split: member ? undefined : split,
                  remaining,
                  income: split.ownIncome + Math.max(0, -transfer),
                  cost: split.ownCost + Math.max(0, transfer),
                };
              },
            )
          : [],
        entries: member
          ? []
          : await all(
              "SELECT id,event,title,day,category,amount,status,person,method,mime,uploader,attachment IS NOT NULL AS file FROM entries WHERE day LIKE ? ORDER BY day DESC,id DESC",
              prefix,
            ),
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  }
  if (req.nextUrl.searchParams.has("notes")) {
    check(user && (admin || user.role === roles[1]), "Keine Berechtigung.");
    const event = Number(req.nextUrl.searchParams.get("notes"));
    check(Number.isSafeInteger(event) && event > 0);
    const info = await one(
      "SELECT e.id,a.closed FROM events e LEFT JOIN audits a ON a.year=? WHERE e.id=? AND e.day LIKE ?",
      year,
      event,
      prefix,
    );
    check(info, "Event nicht gefunden.");
    if (req.method === "POST") {
      check(!info.closed, "Das Jahr ist abgeschlossen.");
      if (action === "note") {
        const body = field("body");
        check(
          body.length > 0 && body.length <= 2000,
          "Bitte 1 bis 2.000 Zeichen eingeben.",
        );
        await run(
          "INSERT INTO event_notes(id,event,author_id,author,body,created) VALUES(?,?,?,?,?,?)",
          random(),
          event,
          user.id,
          user.name,
          body,
          Date.now(),
        );
      } else if (action === "resolve") {
        const done = required("done");
        check(done === "0" || done === "1");
        await run(
          "UPDATE event_notes SET done=? WHERE event=? AND id=?",
          Number(done),
          event,
          required("note"),
        );
      } else {
        check(action === "removeNote");
        const note = required("note");
        const entry = await one(
          "SELECT author_id FROM event_notes WHERE event=? AND id=?",
          event,
          note,
        );
        check(
          entry && (admin || entry.author_id === user.id),
          "Keine Berechtigung.",
        );
        await run(
          "DELETE FROM event_notes WHERE event=? AND id=?",
          event,
          note,
        );
      }
    }
    const notes = await all(
      "SELECT id,author_id,author,body,created,done FROM event_notes WHERE event=? ORDER BY done,created DESC,id",
      event,
    );
    return NextResponse.json(
      { notes, locked: !!info.closed },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  }
  if (!action) {
    check(req.method === "GET");
    if (!user) return NextResponse.json({ setup });
    const file = req.nextUrl.searchParams.get("file");
    if (file) {
      check(!member);
      const row = await one(
        "SELECT mime,attachment FROM entries WHERE id=?",
        file,
      );
      check(row?.attachment);
      return new Response(
        new Blob([Buffer.from(row.attachment as Uint8Array)]).stream(),
        {
          headers: {
            "Content-Type": String(row.mime),
            "Content-Disposition":
              'attachment; filename="Beleg.' +
              String(row.mime).split("/")[1] +
              '"',
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, no-store",
          },
        },
      );
    }
    if (req.nextUrl.searchParams.has("archive")) {
      check(admin || user.role === roles[1], "Keine Berechtigung.");
      const receipts =
        await all(`SELECT b.id,b.event,e.name AS folder,b.title,b.day,b.category,b.amount,b.status,b.person,b.method,b.mime,b.uploader, b.attachment IS NOT NULL AS file
      FROM entries b JOIN events e ON e.id=b.event
      WHERE b.attachment IS NOT NULL OR b.amount<0 ORDER BY b.day DESC,b.id DESC`);
      return NextResponse.json(
        { receipts },
        { headers: { "Cache-Control": "private, no-store" } },
      );
    }
    return ledger(user);
  }
  if (action === "logout") {
    await run("DELETE FROM sessions WHERE token=?", token);
    const response = NextResponse.json({ ok: true, setup: false });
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
        !(await one(
          "SELECT id FROM users WHERE lower(name)=lower(?) AND id<>?",
          name,
          id,
        )),
        "Name ist schon vergeben.",
      );
      if (id) {
        check(
          admin &&
            action === "user" &&
            (await one("SELECT id FROM users WHERE id=?", id)) &&
            (id !== user?.id || role === roles[0]),
        );
        await run("UPDATE users SET name=?,role=? WHERE id=?", name, role, id);
        await run("DELETE FROM sessions WHERE uid=? AND token<>?", id, token);
        if (!pass) return saved(id === user?.id ? { ...user, name } : user);
      }
      check(pass.length >= 10, "Mindestens 10 Zeichen erforderlich.");
      const salt = random(),
        hash = scryptSync(pass, salt, 64);
      if (id)
        await run("UPDATE users SET salt=?,hash=? WHERE id=?", salt, hash, id);
      else
        await run(
          "INSERT INTO users(name,role,salt,hash) VALUES(?,?,?,?)",
          name,
          role,
          salt,
          hash,
        );
      if (action === "user")
        return saved(id === user?.id ? { ...user, name } : user);
    }
    const account = await one(
      "SELECT * FROM users WHERE lower(name)=lower(?)",
      name,
    );
    const hash = scryptSync(pass, String(account?.salt), 64);
    check(
      account && timingSafeEqual(hash, account.hash as Uint8Array),
      "Name oder Passwort falsch.",
    );
    const key = random();
    await run(
      "DELETE FROM sessions WHERE expires<? OR token=?",
      Date.now(),
      token,
    );
    await run(
      "INSERT INTO sessions VALUES(?,?,?)",
      key,
      Number(account.id),
      Date.now() + 43200000,
    );
    const response = await saved({
      id: Number(account.id),
      name: String(account.name),
      role: String(account.role),
    });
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
    await run("DELETE FROM users WHERE id=?", id);
    return saved();
  }
  if (action === "reopen") {
    check(admin);
    await run("UPDATE audits SET closed=0 WHERE year=?", year);
    return saved();
  }
  const audit = await one("SELECT * FROM audits WHERE year=?", year);
  check(!audit?.closed, "Das Jahr ist abgeschlossen.");
  if (action === "tills") {
    check(admin, "Nur der Kassenwart kann Kassen einrichten.");
    check(
      await one("SELECT id FROM events WHERE id=? AND day LIKE ?", id, prefix),
    );
    const count = Number(required("count"));
    check(Number.isInteger(count) && count >= 0 && count <= 5);
    const previous = await all(
      "SELECT * FROM event_tills WHERE event=? ORDER BY slot",
      id,
    );
    check(
      JSON.stringify(previous) === field("previous"),
      "Die Kassen wurden inzwischen geändert. Bitte neu laden.",
    );
    if (count < previous.length)
      check(
        field("confirmRemoval") === "on",
        "Bitte das Entfernen der Kassen bestätigen.",
      );
    await run("DELETE FROM event_tills WHERE event=?", id);
    for (let i = 1; i <= count; i++) {
      const opening = money("opening" + i);
      const closing = field("closing" + i) ? money("closing" + i) : null;
      check(
        opening >= 0 && (closing === null || closing >= 0),
        "Kassenbestände dürfen nicht negativ sein.",
      );
      await run(
        "INSERT INTO event_tills(event,slot,name,opening,closing,opening_counts,closing_counts) VALUES(?,?,?,?,?,?,?)",
        id,
        i,
        required("name" + i),
        opening,
        closing,
        tillCounts("opening_counts" + i, opening),
        tillCounts("closing_counts" + i, closing),
      );
    }
    return saved();
  }
  if (action === "audit") {
    check(admin);
    const closed = Number(field("closed") === "on");
    check(
      !closed ||
        !(await one(
          "SELECT id FROM entries WHERE day LIKE ? AND status IN ('Erhalten','Privat bezahlt')",
          prefix,
        )),
      "Bitte zuerst alle offenen Rechnungen klären.",
    );
    check(
      !closed ||
        !(await one(
          "SELECT 1 FROM event_tills t JOIN events e ON e.id=t.event WHERE e.day LIKE ? AND t.closing IS NULL",
          prefix,
        )),
      "Bitte zuerst die Endbestände aller Eventkassen erfassen.",
    );
    let cash: number;
    if (field("keepCash") === "on") {
      check(
        audit &&
          !(await one("SELECT year FROM cash_counts WHERE year=?", year)),
      );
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
      await run(
        "INSERT INTO cash_counts(year,counts) VALUES(?,?) ON CONFLICT(year) DO UPDATE SET counts=excluded.counts",
        year,
        JSON.stringify(counts),
      );
    }
    await run(
      "INSERT INTO audits(year,opening,cash,bank,closed) VALUES(?,?,?,?,?) ON CONFLICT(year) DO UPDATE SET opening=excluded.opening,cash=excluded.cash,bank=excluded.bank,closed=excluded.closed",
      year,
      money("opening"),
      cash,
      money("bank"),
      closed,
    );
    return saved();
  }
  if (action === "deleteEvent" || action === "deleteEntry") {
    check(admin);
    if (action === "deleteEvent")
      check(
        !(await one("SELECT 1 FROM event_partners WHERE event=?", id)),
        "Bitte zuerst die Aufteilung des Events entfernen.",
      );
    if (action === "deleteEvent")
      check(
        !(await one("SELECT 1 FROM event_tills WHERE event=?", id)),
        "Bitte zuerst die Kassen des Events entfernen.",
      );
    if (action === "deleteEvent")
      check(
        !(await one("SELECT id FROM entries WHERE event=?", id)),
        "Das Event enthält noch Buchungen.",
      );
    await run(
      "DELETE FROM " +
        (action === "deleteEvent" ? "events" : "entries") +
        " WHERE id=? AND day LIKE ?",
      id,
      prefix,
    );
    return saved();
  }
  async function saveSplit(eventId: number) {
    check(admin, "Nur der Kassenwart darf die Aufteilung ändern.");
    const previous = await one(
      "SELECT partner,partner_income,partner_cost,paid FROM event_partners WHERE event=?",
      eventId,
    );
    if (previous) {
      check(
        field("previousSplit") ===
          JSON.stringify([
            previous.partner,
            previous.partner_income,
            previous.partner_cost,
            previous.paid,
          ]),
        "Die Abrechnung wurde inzwischen geändert. Bitte neu laden.",
      );
    } else check(!field("previousSplit"), "Bitte die Eventdaten neu laden.");
    if (field("mode") === "shared") {
      const income = money("partnerIncome"),
        cost = money("partnerCost"),
        paid = money("paid");
      const direction = required("direction");
      check(
        income >= 0 &&
          cost >= 0 &&
          paid >= 0 &&
          ["out", "in"].includes(direction),
        "Bitte positive Beträge oder null eingeben.",
      );
      await run(
        `INSERT INTO event_partners(event,partner,partner_income,partner_cost,paid) VALUES(?,?,?,?,?)
      ON CONFLICT(event) DO UPDATE SET partner=excluded.partner,partner_income=excluded.partner_income,partner_cost=excluded.partner_cost,paid=excluded.paid`,
        eventId,
        required("partner"),
        income,
        cost,
        direction === "out" ? paid : -paid,
      );
    } else {
      check(field("mode") === "solo");
      if (previous) {
        check(
          field("removePartner") === "on",
          "Bitte das Entfernen der Partnerdaten bestätigen.",
        );
        await run("DELETE FROM event_partners WHERE event=?", eventId);
      }
    }
  }
  if (action === "settle") {
    check(admin && id > 0);
    const row = (await all(eventTotals, prefix)).find((e) => e.id === id);
    check(row?.partner);
    const { transfer, remaining } = splitResult({
      ownIncome: Number(row.income),
      ownCost: Number(row.cost),
      partner: String(row.partner),
      partner_income: Number(row.partner_income),
      partner_cost: Number(row.partner_cost),
      paid: Number(row.paid),
    });
    check(
      remaining !== 0 &&
        remaining === Number(required("remaining")) &&
        field("partner") === row.partner &&
        Number(required("paid")) === row.paid,
      "Die Abrechnung hat sich geändert. Bitte neu laden.",
    );
    await run("UPDATE event_partners SET paid=? WHERE event=?", transfer, id);
    return saved();
  }
  if (action === "split") {
    check(admin && id > 0);
    check(
      await one("SELECT id FROM events WHERE id=? AND day LIKE ?", id, prefix),
    );
    await saveSplit(id);
    return saved();
  }
  const day = required("day");
  check(
    day.startsWith(year + "-") &&
      Number.isFinite(Date.parse(day)) &&
      new Date(day).toISOString().slice(0, 10) === day,
  );
  if (action === "event") {
    check(
      admin || (user.role === roles[1] && id === 0),
      "Nur der Kassenwart darf Events bearbeiten.",
    );
    const eventId =
      id ||
      Number(
        (
          await one(
            "INSERT INTO events(name,day) VALUES(?,?) RETURNING id",
            required("name"),
            day,
          )
        )?.id,
      );
    if (id) {
      check(
        await one(
          "SELECT id FROM events WHERE id=? AND day LIKE ?",
          id,
          prefix,
        ),
      );
      await run(
        "UPDATE events SET name=?,day=? WHERE id=?",
        required("name"),
        day,
        id,
      );
    }
    if (form.has("mode")) await saveSplit(eventId);
    return saved();
  }
  check(action === "entry");
  const event = Number(required("event")),
    status = required("status"),
    amount = money("amount");
  check(amount > 0 && states.includes(status));
  check(
    await one("SELECT id FROM events WHERE id=? AND day LIKE ?", event, prefix),
  );
  check(
    admin ||
      (user.role === roles[1] &&
        id === 0 &&
        [states[0], states[1]].includes(status) &&
        bytes),
    "Schäffer können nur neue Belege einreichen.",
  );
  const person = [states[1], states[2]].includes(status)
    ? admin
      ? required("person")
      : user.name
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
    check(
      await one("SELECT id FROM entries WHERE id=? AND day LIKE ?", id, prefix),
    );
    await run(
      "UPDATE entries SET event=?,title=?,day=?,category=?,amount=?,status=?,person=?,method=?,mime=coalesce(?,mime),attachment=coalesce(?,attachment),uploader=coalesce(?,uploader) WHERE id=?",
      ...values,
      mime,
      bytes,
      bytes ? user.name : null,
      id,
    );
  } else
    await run(
      "INSERT INTO entries(event,title,day,category,amount,status,person,method,mime,attachment,uploader) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
      ...values,
      mime,
      bytes,
      bytes ? user.name : null,
    );
  return saved();
}
function failure(error: unknown) {
  if (error instanceof InputError)
    return NextResponse.json({ error: error.message }, { status: 400 });
  const code =
    error && typeof error === "object" && "code" in error
      ? error.code
      : "UNKNOWN";
  console.error("Kasse: Datenbankfehler", code);
  return NextResponse.json(
    {
      error:
        code === "NO_DATABASE"
          ? "Datenbank nicht eingerichtet. DATABASE_URL fehlt."
          : "Datenbank nicht verfügbar. Bitte Konfiguration und Import prüfen.",
    },
    { status: 503 },
  );
}
export async function GET(req: NextRequest) {
  try {
    return await withDatabase(false, (query) =>
      handle(req, new FormData(), null, query),
    );
  } catch (error) {
    return failure(error);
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
    return await withDatabase(true, (query) => handle(req, form, bytes, query));
  } catch (error) {
    return failure(error);
  }
}
