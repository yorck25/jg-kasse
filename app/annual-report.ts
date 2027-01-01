import { PDFDocument, StandardFonts, rgb, type PDFPage } from "pdf-lib";
import type { AnnualData } from "./annual-export";
const money = (n: number) =>
  (n / 100).toLocaleString("de-DE", { style: "currency", currency: "EUR" });
const date = (s: string) => s.split("-").reverse().join(".");
const green = rgb(0.04, 0.36, 0.29),
  ink = rgb(0.1, 0.18, 0.2),
  light = rgb(0.92, 0.96, 0.94);

export async function annualReport(
  {
    year,
    events,
    audit,
    advances,
    partnerBalance,
    expectedBalance,
  }: AnnualData,
  form: FormData,
) {
  const doc = await PDFDocument.create();
  const normal = await doc.embedFont(StandardFonts.Helvetica),
    bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const chars = new Set(normal.getCharacterSet());
  const clean = (s: string) =>
    Array.from(s.replace(/\s+/g, " "), (c) =>
      chars.has(c.codePointAt(0)!) ? c : "?",
    ).join("");
  const field = (key: string) => String(form.get(key) ?? "").trim();
  const title = field("title") || "Jahresabschluss " + year;
  doc.setTitle(title);
  let page: PDFPage,
    y = 0;
  function text(
    value: string,
    x: number,
    size = 10,
    strong = false,
    right = false,
    width = 515,
  ) {
    const font = strong ? bold : normal;
    const s = clean(value);
    const w = font.widthOfTextAtSize(s, size);
    if (w > width) size *= width / w;
    page.drawText(s, {
      x: right ? x - Math.min(width, w) : x,
      y,
      size,
      font,
      color: strong ? green : ink,
    });
  }
  function rule(x: number, end: number, at: number) {
    page.drawLine({
      start: { x, y: at },
      end: { x: end, y: at },
      thickness: 0.7,
      color: green,
    });
  }
  function space(h: number) {
    if (y >= h + 45) return false;
    page = doc.addPage([595, 842]);
    y = 795;
    text("JG   /   KASSENPRÜFUNG   ·   " + year, 40, 10, true);
    text(
      audit?.closed ? "Jahr abgeschlossen" : "Jahr offen",
      555,
      10,
      false,
      true,
    );
    rule(40, 555, 782);
    y = 28;
    text("Seite " + doc.getPageCount(), 555, 9, false, true);
    y = 749;
    return true;
  }
  function row(label: string, amount: number, strong = false) {
    space(23);
    text(label, 40, 11, strong);
    text(money(amount), 555, 11, strong, true, 175);
    y -= 23;
  }
  function wrap(value: string, width: number, size: number) {
    const result: string[] = [];
    let part = "";
    for (const c of clean(value)) {
      if (normal.widthOfTextAtSize(part + c, size) > width) {
        result.push(part);
        part = "";
      }
      part += c;
    }
    return [...result, part];
  }
  function columns(values: string[], strong: boolean) {
    values.forEach((v, i) =>
      text(v, [343, 449, 555][i], 10, strong, true, 100),
    );
  }
  function header() {
    page.drawRectangle({
      x: 36,
      y: y - 7,
      width: 523,
      height: 24,
      color: light,
    });
    text("Event", 40, 10, true);
    columns(["Einnahmen", "Ausgaben", "Ergebnis JG"], true);
    y -= 27;
  }
  space(80);
  text(title, 40, 22, true);
  y -= 34;
  const selected = new Set(form.getAll("event").map(Number));
  const sum = (list: typeof events) =>
    list.reduce(
      (s, e) => ({ income: s.income + e.income, cost: s.cost + e.cost }),
      { income: 0, cost: 0 },
    );
  function eventRow(label: string, { income, cost }: ReturnType<typeof sum>) {
    const lines = wrap(label, 192, 10);
    if (space(lines.length * 14 + 12)) header();
    columns([income, cost, income - cost].map(money), false);
    for (const line of lines) {
      space(14);
      text(line, 40);
      y -= 14;
    }
    y -= 10;
  }
  if (selected.size) {
    header();
    for (const e of events)
      if (selected.has(e.id))
        eventRow(
          date(e.day) + "   " + e.name + (e.shared ? " · 50/50" : ""),
          e,
        );
    const rest = events.filter((e) => !selected.has(e.id));
    if (rest.length)
      eventRow("Weitere Events (" + rest.length + ")", sum(rest));
    y -= 8;
  }
  if (form.has("totals")) {
    const { income, cost } = sum(events);
    space(78);
    row("Einnahmen im Jahr", income);
    row("Ausgaben im Jahr", cost);
    row("Jahresergebnis der JG", income - cost, true);
    y -= 10;
  }
  const mode = field("balance");
  if (audit && mode && mode !== "none") {
    const combined = mode === "both" || mode === "total";
    const check = combined && form.has("check");
    const actual = audit.bank + audit.cash;
    const balances: [string, number, boolean?][] = [];
    if (combined && form.has("opening"))
      balances.push(["Anfangsbestand", audit.opening]);
    if (check) {
      if (advances) balances.push(["Noch zu erstatten (+)", advances]);
      if (partnerBalance)
        balances.push(["Offener Vereinsausgleich", partnerBalance]);
      balances.push(["Sollbestand", expectedBalance, true]);
    }
    if (mode === "both" || mode === "cash")
      balances.push(["Bargeld", audit.cash]);
    if (mode === "both" || mode === "bank")
      balances.push(["Konto", audit.bank]);
    if (combined) balances.push(["Gesamtbestand", actual, true]);
    space(32 + 23 * balances.length);
    text("Bestände", 40, 15, true);
    y -= 26;
    for (const entry of balances) row(...entry);
  }
  const note = field("note")
    .split("\n")
    .flatMap((s) => wrap(s, 510, 11));
  if (field("note")) {
    space(58);
    text("Prüfvermerk", 40, 14, true);
    y -= 22;
    for (const line of note) {
      space(17);
      text(line, 40, 11);
      y -= 17;
    }
  }
  space(152);
  y = 185;
  text("Unterschriften zur Kassenprüfung " + year, 40, 14, true);
  y = 154;
  text(
    "Ort und Datum   " +
      (field("place") || "______________________") +
      "  ·  " +
      (date(field("date")) || "________________"),
    40,
    11,
  );
  for (const [i, x] of [40, 320].entries()) {
    rule(x, x + 235, 83);
    y = 64;
    text(
      ["Kassenprüfer " + (i + 1), field("name" + (i + 1))]
        .filter(Boolean)
        .join("  ·  "),
      x,
      10,
      false,
      false,
      235,
    );
  }
  return doc.save();
}
