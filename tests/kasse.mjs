import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { once } from "node:events";
const server = spawn(
  process.execPath,
  [
    "node_modules/next/dist/bin/next",
    "start",
    "-H",
    "127.0.0.1",
    "-p",
    "36487",
  ],
  {
    env: {
      ...process.env,
      DATABASE_URL: "",
      VERCEL: "",
      KASSE_DIR: mkdtempSync(tmpdir() + "/jg-test-"),
    },
    stdio: ["ignore", "pipe", "inherit"],
  },
);
try {
  for await (const chunk of server.stdout) {
    console.log(String(chunk));
    if (/ready/i.test(String(chunk))) break;
  }
  assert.equal(server.exitCode, null);
  const url = "http://127.0.0.1:36487/api?year=2026";
  const cookies = {};
  async function post(who, action, params = {}, expected = 200) {
    const body = new FormData();
    for (const [k, v] of Object.entries({ action, ...params })) body.set(k, v);
    const r = await fetch(url, {
      method: "POST",
      headers: { cookie: cookies[who] || "", "x-jg": "1", "x-jg-state": "1" },
      body,
    });
    const data = await r.json();
    assert.equal(r.status, expected, data.error);
    if (expected === 200 && action !== "logout") {
      assert.equal(data.user.name, who === "a" ? "Admin" : who);
      assert.equal(data.user.hash, undefined);
      if (who === "Mitglied") assert.deepEqual(data.entries, []);
      if (action === "event")
        assert.ok(data.events.some((e) => e.name === params.name));
    }
    if (r.headers.has("set-cookie"))
      cookies[who] = r.headers.get("set-cookie").split(";")[0];
  }
  const get = async (who) =>
    (await fetch(url, { headers: { cookie: cookies[who] } })).json();
  const password = crypto.randomUUID();
  await post("a", "setup", { name: "Admin", password });
  for (const role of ["Schäffer", "Mitglied"]) {
    await post("a", "user", { name: role, role, password });
    await post(role, "login", { name: role, password });
  }
  const day = "2026-03-01";
  await post("a", "event", { day, name: "Zeltlager" });
  await post("Schäffer", "event", { day: "2026-01-01", name: "Test" });
  await post("Schäffer", "event", { id: 2, day, name: "Änderung" }, 400);
  await post("Schäffer", "deleteEvent", { id: 2 }, 400);
  await post("Mitglied", "event", { day, name: "Test" }, 400);
  async function notes(who, event, fields, expected = 200) {
    const res = await fetch(url + "&notes=" + event, {
      method: fields ? "POST" : "GET",
      headers: { cookie: cookies[who], "x-jg": "1" },
      body: fields ? new URLSearchParams(fields) : undefined,
    });
    const data = await res.json();
    assert.equal(res.status, expected, data.error);
    return data.notes;
  }
  const note = {
    action: "note",
    body: "DGH-Rechnung fehlt noch",
    author: "Falsch",
  };
  await notes("Mitglied", 1, undefined, 400);
  await notes("Mitglied", 1, note, 400);
  await notes("a", 1, { action: "note", body: "   " }, 400);
  const [hint] = await notes("Schäffer", 1, note);
  assert.equal(hint.author, "Schäffer");
  assert.equal((await notes("a", 1))[0].body, note.body);
  assert.deepEqual(await notes("a", 2), []);
  const [other] = await notes("a", 2, note);
  await notes("Schäffer", 2, { action: "removeNote", note: other.id }, 400);
  assert.deepEqual(
    await notes("a", 2, { action: "removeNote", note: other.id }),
    [],
  );
  assert.equal(
    (await notes("a", 1, { action: "resolve", note: hint.id, done: "1" }))[0]
      .done,
    1,
  );
  const entry = {
    day,
    event: 1,
    title: "Wasser",
    category: "Getränke",
    amount: "7.25",
    status: "Erhalten",
  };
  await post("Schäffer", "entry", {
    ...entry,
    file: new File(["test"], "test.pdf", { type: "application/pdf" }),
  });
  await post(
    "Schäffer",
    "entry",
    { ...entry, id: 1, status: "Erstattet", person: "Moritz", method: "Bar" },
    400,
  );
  const own = {
    ...entry,
    status: "Privat bezahlt",
    person: "Moritz",
    file: new File(["test"], "test.pdf", { type: "application/pdf" }),
  };
  await post(
    "Schäffer",
    "entry",
    { ...own, status: "Erstattet", method: "Bar" },
    400,
  );
  await post("Schäffer", "entry", own);
  assert.equal((await get("a")).events[0].cost, 725);
  const expense = (await get("a")).entries.find((e) => e.id === 2);
  assert.equal(expense.uploader, "Schäffer");
  assert.equal(expense.person, "Schäffer");
  assert.equal(expense.status, "Privat bezahlt");
  await post("a", "entry", {
    ...own,
    id: 1,
    person: "Test",
    uploader: "Falsch",
  });
  assert.equal(
    (await get("a")).entries.find((e) => e.id === 1).uploader,
    "Admin",
  );
  await post("a", "deleteEntry", { id: 1 });
  assert.equal((await get("a")).events[0].cost, 725);
  const counts = Object.fromEntries(
    [
      1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000,
    ].map((value) => ["count_" + value, ""]),
  );
  const audit = {
    ...counts,
    count_10: 123,
    count_500: 2,
    bank: 80.45,
    opening: 100,
    closed: "on",
  };
  await post("a", "audit", { ...audit, closed: "", count_10: -1 }, 400);
  await post("a", "audit", { ...audit, closed: "", count_10: 1.5 }, 400);
  await post("Schäffer", "audit", { ...audit, closed: "" }, 400);
  await post("a", "audit", audit, 400);
  await post("a", "entry", {
    ...entry,
    id: 2,
    status: "Erstattet",
    person: "Schäffer",
    method: "Bar",
  });
  assert.equal((await get("a")).events[0].cost, 725);
  await post("a", "entry", {
    ...entry,
    title: "Eintritt",
    amount: 10,
    status: "Eingenommen",
    method: "Bar",
  });
  assert.deepEqual((await get("Mitglied")).events, []);
  const tills = {
    id: 1,
    count: 2,
    name1: "Blau",
    opening1: 100,
    opening_counts1: JSON.stringify({ 5000: 2 }),
    name2: "Grau",
    opening2: "50.25",
    previous: "[]",
  };
  await post("Schäffer", "tills", tills, 400);
  await post("a", "tills", { ...tills, count: 6 }, 400);
  await post("a", "tills", { ...tills, opening_counts1: '{"5000":3}' }, 400);
  await post("a", "tills", { ...tills, opening_counts1: '{"10000":1.5}' }, 400);
  await post("a", "tills", { ...tills, closing_counts1: "{}" }, 400);
  await post("a", "tills", tills);
  assert.equal((await get("a")).events[0].income, 1000);
  await post("a", "audit", audit, 400);
  const previous = async () => JSON.stringify((await get("a")).tills);
  const closed = {
    ...tills,
    closing1: 240,
    closing_counts1: JSON.stringify({ 10000: 2, 2000: 2 }),
    closing2: "75.35",
    previous: await previous(),
  };
  await post("a", "tills", closed);
  const savedTills = (await get("a")).tills;
  assert.deepEqual(JSON.parse(savedTills[0].opening_counts), { 5000: 2 });
  assert.deepEqual(JSON.parse(savedTills[0].closing_counts), {
    10000: 2,
    2000: 2,
  });
  assert.equal(savedTills[1].opening_counts, null);
  await post("a", "tills", closed, 400);
  assert.equal((await get("a")).events[0].income, 17510);
  await post("a", "tills", {
    ...closed,
    closing1: 250,
    closing_counts1: "",
    previous: await previous(),
  });
  assert.equal((await get("a")).events[0].income, 18510);
  assert.equal((await get("a")).events[1].income, 0);
  const partner = "Bierberger Mädchen";
  const shared = {
    id: 1,
    day,
    name: "Zeltlager",
    mode: "shared",
    partner,
    partnerIncome: 50,
    partnerCost: 20,
    paid: 0,
    direction: "out",
  };
  await post("Schäffer", "event", { ...shared, id: 0 }, 400);
  await post("a", "event", { ...shared, partnerCost: -1 }, 400);
  await post("Schäffer", "split", shared, 400);
  await post("a", "event", shared);
  const current = async () => (await get("a")).events[0];
  const changeSplit = async (changes) => {
    const s = (await current()).split;
    const previousSplit = JSON.stringify([
      s.partner,
      s.partner_income,
      s.partner_cost,
      s.paid,
    ]);
    await post("a", "split", { ...shared, previousSplit, ...changes });
  };
  // 177.85 + 30.00 = 207.85, JG keeps the odd cent.
  const split = await current();
  assert.equal(split.income - split.cost, 10393);
  assert.equal(split.remaining, 7392);
  await changeSplit({ paid: 20 });
  assert.equal((await current()).remaining, 5392);
  const settlement = { id: 1, partner, paid: 2000, remaining: 5392 };
  await post("Schäffer", "settle", settlement, 400);
  await post("a", "settle", { ...settlement, remaining: 5391 }, 400);
  await post("a", "settle", settlement);
  assert.equal((await current()).split.paid, 7392);
  assert.equal((await current()).remaining, 0);
  await post("a", "settle", settlement, 400);
  await changeSplit({ partnerIncome: 300, partnerCost: 0 });
  assert.equal((await current()).remaining, -6108);
  await post("a", "settle", { ...settlement, paid: 0, remaining: -6108 });
  assert.equal((await current()).remaining, 0);
  await changeSplit({ partnerIncome: 0, partnerCost: 300 });
  const loss = await current();
  assert.equal(loss.income - loss.cost, -6108);
  await changeSplit({ mode: "solo", removePartner: "on" });
  assert.equal((await current()).cost, 725);
  assert.equal((await current()).income, 18510);
  await post("a", "event", {
    ...shared,
    id: 2,
    day: "2026-01-01",
    name: "Test",
    partnerCost: 50,
  });
  await post("a", "audit", audit);
  await post("a", "tills", { ...closed, previous: await previous() }, 400);
  await post("Schäffer", "event", { day, name: "Gesperrt" }, 400);
  const archive = (who) =>
    fetch(url.replace("2026", "2025") + "&archive=1", {
      headers: { cookie: cookies[who] },
    });
  assert.equal((await archive("Mitglied")).status, 400);
  for (const who of ["a", "Schäffer"]) {
    const { receipts } = await (await archive(who)).json();
    assert.equal(receipts.length, 1);
    assert.equal(receipts[0].folder, "Zeltlager");
    assert.equal(receipts[0].attachment, undefined);
    assert.equal(receipts[0].uploader, "Schäffer");
    assert.equal(receipts[0].mime, "application/pdf");
  }
  await notes("a", 1, note, 400);
  await notes("Mitglied", 1, undefined, 400);
  assert.equal((await notes("Schäffer", 1))[0].done, 1);
  const report = await get("Mitglied");
  assert.equal(report.events[0].income - report.events[0].cost, 17785);
  assert.equal(report.events[1].shared, true);
  assert.equal(report.events[1].split, undefined);
  assert.deepEqual(report.entries, []);
  assert.deepEqual(report.tills, []);
  assert.equal(report.audit.cash, 2230);
  assert.equal(report.audit.bank, 8045);
  assert.equal(report.counts, undefined);
  assert.equal((await get("a")).counts[10], 123);
  assert.equal(
    (await fetch(url + "&file=2", { headers: { cookie: cookies.Mitglied } }))
      .status,
    400,
  );
  assert.equal(
    await (
      await fetch(url + "&file=2", { headers: { cookie: cookies.a } })
    ).text(),
    "test",
  );
  await post("a", "deleteEntry", { id: 1 }, 400);
  console.log("OK");
} finally {
  if (server.exitCode === null) {
    server.kill();
    await once(server, "exit");
  }
}
