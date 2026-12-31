import { PDFDocument, StandardFonts, rgb, type PDFPage } from "pdf-lib";
import { splitResult, states, type Entry } from "./model";
import type { ExportData } from "./event-export";

const money = (n: number) =>
  (n / 100).toLocaleString("de-DE", { style: "currency", currency: "EUR" });
const date = (s: string) => s.split("-").reverse().join(".");
const green = rgb(0.04, 0.36, 0.29),
  ink = rgb(0.1, 0.18, 0.2);
async function appendReceipt(doc: PDFDocument, row: Entry, url: string) {
  const response = await fetch(url + "&file=" + row.id);
  if (!response.ok) throw Error();
  const blob = await response.blob();
  if (blob.type === "application/pdf") {
    const source = await PDFDocument.load(await blob.arrayBuffer());
    if (!source.getPageCount()) throw Error();
    for (const page of await doc.copyPages(source, source.getPageIndices()))
      doc.addPage(page);
    return;
  }
  const photo = new Image();
  photo.src = URL.createObjectURL(blob);
  try {
    await photo.decode();
    const canvas = document.createElement("canvas");
    const scale = Math.min(
      1,
      2400 / Math.max(photo.naturalWidth, photo.naturalHeight),
    );
    canvas.width = Math.round(photo.naturalWidth * scale);
    canvas.height = Math.round(photo.naturalHeight * scale);
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(photo, 0, 0, canvas.width, canvas.height);
    const jpg = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject()), "image/jpeg", 0.92),
    );
    canvas.width = 0;
    const image = await doc.embedJpg(await jpg.arrayBuffer());
    const size = image.scaleToFit(545, 792);
    doc.addPage([595, 842]).drawImage(image, {
      ...size,
      x: (595 - size.width) / 2,
      y: (842 - size.height) / 2,
    });
  } finally {
    URL.revokeObjectURL(photo.src);
  }
}

export async function createReport(
  { event, rows, tills, url }: ExportData,
  mode: string,
  progress: (value: string) => void,
) {
  const doc = await PDFDocument.create();
  const normal = await doc.embedFont(StandardFonts.Helvetica),
    bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const chars = new Set(normal.getCharacterSet());
  const clean = (s: string) =>
    Array.from(s.replace(/\s+/g, " "), (c) =>
      chars.has(c.codePointAt(0)!) ? c : "?",
    ).join("");
  let page: PDFPage,
    y = 0;
  function text(
    value: string,
    x: number,
    size = 11,
    strong = false,
    right = false,
  ) {
    const font = strong ? bold : normal;
    const s = clean(value);
    page.drawText(s, {
      x: right ? x - font.widthOfTextAtSize(s, size) : x,
      y,
      size,
      font,
      color: strong ? green : ink,
    });
  }
  function space(height: number) {
    if (y >= height + 45) return;
    page = doc.addPage([595, 842]);
    y = 795;
    text("JG   /   EVENTABRECHNUNG", 40, 10, true);
    text(
      date(event.day) + "    ·    Seite " + doc.getPageCount(),
      555,
      10,
      false,
      true,
    );
    page.drawLine({
      start: { x: 40, y: y - 12 },
      end: { x: 555, y: y - 12 },
      color: green,
    });
    y -= 46;
  }
  function line(label: string, value = "", strong = false, size = 11) {
    const font = strong ? bold : normal;
    const width =
      510 - (value ? font.widthOfTextAtSize(clean(value), size) + 18 : 0);
    let part = "";
    for (const c of clean(label)) {
      if (font.widthOfTextAtSize(part + c, size) > width) {
        space(size + 9);
        text(part, 40, size, strong);
        y -= size + 6;
        part = "";
      }
      part += c;
    }
    space(size + 9);
    text(part, 40, size, strong);
    text(value, 555, size, strong, true);
    y -= size + 10;
  }
  function heading(title: string) {
    y -= 10;
    space(62);
    line(title, "", true, 14);
  }
  const p = event.split,
    r = p && splitResult(p);
  line(event.name, "", true, 22);
  line("Stand " + new Date().toLocaleDateString("de-DE"));
  heading(p ? "Gemeinsames Ergebnis" : "Ergebnis der JG");
  line("Einnahmen", money(r?.income ?? event.income));
  line("Ausgaben", money(r?.cost ?? event.cost));
  line("Ergebnis", money(r?.total ?? event.income - event.cost), true, 14);
  if (p && r) {
    heading("Aufteilung 50/50");
    line(
      "JG · Einnahmen / Ausgaben",
      money(p.ownIncome) + " / " + money(p.ownCost),
    );
    line(
      p.partner + " · Einnahmen / Ausgaben",
      money(p.partner_income) + " / " + money(p.partner_cost),
    );
    line("Anteil JG", money(r.share), true);
    line("Anteil " + p.partner, money(r.partnerShare), true);
    if (p.paid)
      line(
        p.paid > 0 ? "Bereits von JG gezahlt" : "Bereits von JG erhalten",
        money(Math.abs(p.paid)),
      );
    line(
      r.remaining > 0
        ? "JG zahlt an " + p.partner
        : r.remaining < 0
          ? p.partner + " zahlt an JG"
          : "Ausgleich erledigt",
      money(Math.abs(r.remaining)),
      true,
    );
  }
  const unpaid = rows.filter((b) => b.status === states[0]);
  if (unpaid.length)
    line(
      "Noch unbezahlt · im Ergebnis nicht enthalten",
      money(unpaid.reduce((s, b) => s - b.amount, 0)),
    );
  if (tills.some((t) => t.closing === null))
    line("Offene Eventkassen sind im Ergebnis noch nicht enthalten.");
  const references = new Map<number, { page: PDFPage; y: number }>();
  if (mode !== "summary") {
    if (tills.length) heading("Eventkassen");
    for (const t of tills)
      line(
        t.name +
          " · Wechselgeld " +
          money(t.opening) +
          (t.closing === null ? "" : " · Endbestand " + money(t.closing)),
        t.closing === null ? "Offen" : money(t.closing - t.opening),
      );
    heading("Buchungen der JG");
    if (!rows.length) line("Keine Einzelbuchungen");
    for (const b of rows) {
      space(52);
      line(date(b.day) + "   " + b.title, money(b.amount), true);
      line(
        [
          b.category,
          b.status === states[0] ? "Unbezahlt · nicht eingerechnet" : b.status,
          b.method,
          b.file ? "Beleg #" + b.id : "Ohne Datei",
        ]
          .filter(Boolean)
          .join("  ·  "),
        "",
        false,
        9,
      );
      if (mode === "files" && b.file)
        references.set(b.id, { page: page!, y: y + 19 });
    }
  }
  if (mode === "files") {
    const files = rows.filter((b) => b.file);
    for (const [index, b] of files.entries()) {
      progress("Beleg " + (index + 1) + " von " + files.length);
      try {
        const first = doc.getPageCount() + 1;
        await appendReceipt(doc, b, url);
        const position = references.get(b.id)!;
        const last = doc.getPageCount();
        position.page.drawText(
          "S. " + first + (last > first ? "–" + last : ""),
          { x: 484, y: position.y, size: 9, font: bold, color: green },
        );
      } catch {
        throw Error(
          "Beleg #" +
            b.id +
            " („" +
            b.title +
            "“) konnte nicht eingebunden werden. Bitte die Datei prüfen oder ohne Belege exportieren.",
        );
      }
    }
  }
  return doc.save();
}
