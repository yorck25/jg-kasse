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
      headers: { cookie: cookies[who] || "", "x-jg": "1" },
      body,
    });
    assert.equal(r.status, expected, await r.text());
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
  await post("a", "entry", {
    ...entry,
    id: 1,
    status: "Privat bezahlt",
    person: "Moritz",
  });
  assert.equal((await get("a")).events[0].cost, 0);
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
    id: 1,
    status: "Erstattet",
    person: "Moritz",
    method: "Bar",
  });
  await post("a", "entry", {
    ...entry,
    title: "Eintritt",
    amount: 10,
    status: "Eingenommen",
    method: "Bar",
  });
  assert.deepEqual((await get("Mitglied")).events, []);
  await post("a", "audit", audit);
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
    assert.equal(receipts[0].mime, "application/pdf");
  }
  const report = await get("Mitglied");
  assert.equal(report.events[0].income - report.events[0].cost, 275);
  assert.deepEqual(report.entries, []);
  assert.equal(report.audit.cash, 2230);
  assert.equal(report.audit.bank, 8045);
  assert.equal(report.counts, undefined);
  assert.equal((await get("a")).counts[10], 123);
  assert.equal(
    (await fetch(url + "&file=1", { headers: { cookie: cookies.Mitglied } }))
      .status,
    400,
  );
  assert.equal(
    await (
      await fetch(url + "&file=1", { headers: { cookie: cookies.a } })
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
