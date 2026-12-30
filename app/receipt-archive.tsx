"use client";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Image from "next/image";
import * as Dialog from "@radix-ui/react-dialog";
import {
  Folder,
  Search,
  Download,
  ImageIcon,
  ChevronRight,
  X,
  FileText,
  ReceiptText,
} from "lucide-react";
import PdfPreview from "./pdf-preview";
import type { Entry } from "./model";

type Receipt = Entry & { folder: string };
const money = new Intl.NumberFormat("de-DE", {
  style: "currency",
  currency: "EUR",
});
function Picture({ title, url }: { title: string; url: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <Dialog.Root>
      <Dialog.Trigger className="plain">
        <ImageIcon />
        Foto ansehen
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content className="dialog pdf" aria-describedby={undefined}>
          <Dialog.Title>{title}</Dialog.Title>
          <Dialog.Close className="plain close" aria-label="Schließen">
            <X />
          </Dialog.Close>
          <div className="pdf-tools">
            <a href={url} download>
              <Download />
              Herunterladen
            </a>
          </div>
          <div className="photo-view">
            {failed ? (
              <p>
                Dieses Bild kann hier nicht angezeigt werden. Bitte lade es
                herunter.
              </p>
            ) : (
              <Image
                unoptimized
                fill
                src={url}
                alt={title}
                onError={() => setFailed(true)}
              />
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export default function ReceiptArchive({
  url,
  onEvent,
}: {
  url: string;
  onEvent: (id: number, year: number) => void;
}) {
  const [receipts, setReceipts] = useState<Receipt[]>();
  const [error, setError] = useState(false);
  const [query, setQuery] = useState("");
  const [type, setType] = useState("");
  const [order, setOrder] = useState("date");
  const path = useSearchParams().get("ordner") || "";
  useEffect(() => {
    const controller = new AbortController();
    fetch(url + "&archive=1", { signal: controller.signal })
      .then((r) => r.json())
      .then((data) => {
        if (!Array.isArray(data.receipts)) throw Error();
        setReceipts(data.receipts);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [url]);
  if (error)
    return (
      <p role="alert">
        Archiv konnte nicht geladen werden. Bitte lade die Seite neu.
      </p>
    );
  if (!receipts) return <p role="status">Archiv wird geladen …</p>;
  const [year, id] = path.split("/");
  const event = receipts.find(
    (r) => r.event === Number(id) && r.day.startsWith(year + "-"),
  );
  const terms = query.toLocaleLowerCase("de").trim().split(/\s+/);
  const folders = new Map<string, { name: string; count: number }>();
  const matches = receipts.filter((r) => {
    if (year && !r.day.startsWith(year + "-")) return false;
    if (id && r.event !== Number(id)) return false;
    const format = !r.file
      ? "Ohne Datei"
      : r.mime === "application/pdf"
        ? "PDF"
        : "Foto";
    if (type && type !== format) return false;
    const search = [
      r.title,
      r.folder,
      r.category,
      r.uploader,
      r.person,
      r.method,
      r.status,
      r.day,
      r.day.split("-").reverse().join("."),
      format,
      Math.abs(r.amount) / 100,
      (Math.abs(r.amount) / 100).toFixed(2).replace(".", ","),
      money.format(r.amount / 100),
    ]
      .join(" ")
      .toLocaleLowerCase("de");
    if (!terms.every((t) => search.includes(t))) return false;
    if (!id) {
      const key = year ? year + "/" + r.event : r.day.slice(0, 4);
      const folder = folders.get(key) ?? {
        name: year ? r.folder : key,
        count: 0,
      };
      folder.count++;
      folders.set(key, folder);
    }
    return true;
  });
  if (order === "name")
    matches.sort((a, b) => a.title.localeCompare(b.title, "de"));
  if (order === "amount")
    matches.sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
  function go(next = "") {
    const target = new URL(location.href);
    if (next) target.searchParams.set("ordner", next);
    else target.searchParams.delete("ordner");
    if (target.href !== location.href) history.pushState(null, "", target.href);
    window.scrollTo(0, 0);
  }
  return (
    <section className="archive">
      <div className="archive-tools">
        <label className="archive-search">
          <Search />
          <input
            type="search"
            aria-label="Archiv durchsuchen"
            placeholder="Beleg, Event, Person oder Betrag"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <select
          aria-label="Dateityp"
          value={type}
          onChange={(e) => setType(e.target.value)}
        >
          <option value="">Alle Typen</option>
          <option>PDF</option>
          <option>Foto</option>
          <option>Ohne Datei</option>
        </select>
        <select
          aria-label="Sortierung"
          value={order}
          onChange={(e) => setOrder(e.target.value)}
        >
          <option value="date">Neueste zuerst</option>
          <option value="name">Name A–Z</option>
          <option value="amount">Höchster Betrag</option>
        </select>
      </div>
      <div className="crumbs">
        <button className="link" onClick={() => go()}>
          Alle Jahre
        </button>
        {year && (
          <>
            <ChevronRight />
            <button className="link" onClick={() => go(year)}>
              {year}
            </button>
          </>
        )}
        {id && (
          <>
            <ChevronRight />
            <b>{event?.folder ?? "Event"}</b>
          </>
        )}
      </div>
      {folders.size > 0 && (
        <div className="folders">
          {Array.from(folders).map(([key, f]) => (
            <button key={key} onClick={() => go(key)}>
              <Folder />
              <span>
                {f.name}
                <small>
                  {f.count} {f.count === 1 ? "Eintrag" : "Einträge"}
                </small>
              </span>
              <ChevronRight />
            </button>
          ))}
        </div>
      )}
      <h2>
        {query.trim() || type ? "Suchergebnisse" : "Rechnungen und Belege"} (
        {matches.length})
      </h2>
      {!matches.length && (
        <article>
          {receipts.length
            ? "Keine passenden Einträge gefunden."
            : "Noch keine Rechnungen oder Belege vorhanden."}
        </article>
      )}
      {matches.map((r) => {
        const fileUrl = "/api?year=" + r.day.slice(0, 4) + "&file=" + r.id;
        const pdf = r.mime === "application/pdf";
        const Icon = !r.file ? ReceiptText : pdf ? FileText : ImageIcon;
        return (
          <article className="receipt" key={r.id}>
            <Icon />
            <div>
              <b>{r.title}</b>
              <small>
                {r.day.split("-").reverse().join(".")} · {r.category}
              </small>
              {!!r.file && (
                <small>Hochgeladen von {r.uploader || "Unbekannt"}</small>
              )}
              <button
                className="link"
                onClick={() => onEvent(r.event, Number(r.day.slice(0, 4)))}
              >
                {r.folder}
                <ChevronRight />
              </button>
            </div>
            <div className="receipt-amount">
              <b>{money.format(r.amount / 100)}</b>
              <small>
                {r.status}
                {r.person && " · " + r.person}
              </small>
            </div>
            <div className="receipt-files">
              {r.file ? (
                <>
                  {pdf ? (
                    <PdfPreview title={r.title} url={fileUrl} />
                  ) : (
                    <Picture title={r.title} url={fileUrl} />
                  )}
                  <a
                    href={fileUrl}
                    download
                    aria-label={"Herunterladen: " + r.title}
                  >
                    <Download />
                  </a>
                </>
              ) : (
                <small>Ohne Datei</small>
              )}
            </div>
          </article>
        );
      })}
    </section>
  );
}
