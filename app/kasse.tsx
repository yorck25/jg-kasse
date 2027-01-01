"use client";
import { useSearchParams } from "next/navigation";
import AnnualExport from "./annual-export";
import EventExport from "./event-export";
import EventNotes from "./event-notes";
import ReceiptArchive from "./receipt-archive";
import PhotoPreview from "./photo-preview";
import PdfPreview from "./pdf-preview";
import { useEffect, useState, type FormEvent } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  Coins,
  Archive,
  Landmark,
  Plus,
  CalendarDays,
  ReceiptText,
  ClipboardCheck,
  ChartColumn,
  Users,
  LogOut,
  X,
  Camera,
  Printer,
  Pencil,
  Trash2,
  ChevronRight,
  ArrowLeft,
  ArrowRight,
  Paperclip,
  Wallet,
  ArrowDownLeft,
  ArrowUpRight,
} from "lucide-react";
import {
  roles,
  states,
  coins,
  notes,
  cashTotal,
  splitResult,
  type Partnership,
  type Counts,
  type Till,
  type Data,
  type Entry,
  type EventRow,
  type User,
} from "./model";

const euro = (n: number) =>
  (n / 100).toLocaleString("de-DE", { style: "currency", currency: "EUR" });
const date = (s: string) => s.split("-").reverse().join(".");
const pages = [
  "Events",
  "Buchungen",
  "Kassenprüfung",
  "Jahresbericht",
  "Nutzer",
  "Archiv",
];
const compactPages = [
  "Events",
  "Buchungen",
  "Prüfung",
  "Bericht",
  "Nutzer",
  "Archiv",
];
const icons = [
  CalendarDays,
  ReceiptText,
  ClipboardCheck,
  ChartColumn,
  Users,
  Coins,
  Archive,
];
const brand = (
  <strong className="brand">
    <Landmark />
    JG Kasse
  </strong>
);
function password(optional = false) {
  return (
    <label>
      Passwort{optional ? " (leer lassen zum Beibehalten)" : ""}
      <input
        type="password"
        name="password"
        minLength={10}
        required={!optional}
        placeholder="Mindestens 10 Zeichen"
      />
    </label>
  );
}
const sections = [
  "events",
  "buchungen",
  "kassenpruefung",
  "jahresbericht",
  "nutzer",
  "archiv",
];

function route(year: number, tab: number, event: number) {
  const url = new URL(window.location.href);
  url.searchParams.set("jahr", String(year));
  url.searchParams.set("bereich", sections[tab]);
  if (event) url.searchParams.set("event", String(event));
  else url.searchParams.delete("event");
  if (
    tab !== 0 ||
    !event ||
    Number(new URL(window.location.href).searchParams.get("event")) !== event
  ) {
    url.searchParams.delete("art");
    url.searchParams.delete("kategorie");
  }
  if (tab !== 5) url.searchParams.delete("ordner");
  return url.href;
}

export default function Home() {
  const params = useSearchParams();
  const requestedYear = Number(params.get("jahr"));
  const year =
    Number.isInteger(requestedYear) &&
    requestedYear >= 1900 &&
    requestedYear <= 9999
      ? requestedYear
      : new Date().getFullYear();
  return (
    <Ledger
      key={year}
      year={year}
      page={Math.max(0, sections.indexOf(params.get("bereich") ?? ""))}
      eventId={Number(params.get("event"))}
    />
  );
}

function Ledger({
  year,
  page,
  eventId,
}: {
  year: number;
  page: number;
  eventId: number;
}) {
  const [bookingView, resetBookingView] = useState(0);
  const [data, setData] = useState<Data>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [modal, setModal] = useState(""),
    [id, setId] = useState(0),
    [status, setStatus] = useState(states[0]),
    [file, setFile] = useState<File>();
  const url = "/api?year=" + year;
  useEffect(() => {
    let alive = true;
    fetch(url)
      .then((r) => r.json())
      .then((d) => {
        if (alive) {
          if (d.error) setError(d.error);
          else setData(d);
        }
      })
      .catch(() => setError("Verbindung fehlgeschlagen."));
    return () => {
      alive = false;
    };
  }, [url]);
  function open(kind = "", key = 0, state = states[0]) {
    setError("");
    setModal(kind);
    setId(key);
    setStatus(state);
    setFile(undefined);
  }
  const role = data?.user?.role;
  const tab =
    role === roles[2] ? 3 : page === 4 && role !== roles[0] ? 0 : page;
  const filter =
    (tab === 0 || tab === 1) && data?.events?.some((e) => e.id === eventId)
      ? eventId
      : 0;

  useEffect(() => {
    if (!role) return;
    const href = route(year, tab, filter);
    if (window.location.href !== href)
      window.history.replaceState(null, "", href);
  }, [year, tab, filter, role]);
  useEffect(() => {
    const reset = () => open();
    window.addEventListener("popstate", reset);
    return () => window.removeEventListener("popstate", reset);
  }, []);
  function navigate(nextTab: number, nextEvent = 0, nextYear = year) {
    const href = route(nextYear, nextTab, nextEvent);
    if (href !== window.location.href) window.history.pushState(null, "", href);
    setError("");
  }
  async function send(action: string, form = new FormData(), key = 0) {
    if (busy) return;
    setError("");
    setBusy(true);
    form.set("action", action);
    form.set("id", String(key));
    if (file) form.set("file", file);
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "x-jg": "1", "x-jg-state": "1" },
        body: form,
      });
      if (!r.ok) {
        setError(
          r.status === 413
            ? "Datei zu groß für den Server. Bitte einen kleineren Beleg wählen."
            : (await r.json()).error,
        );
        return;
      }
      const d = await r.json();
      if (d.error) {
        setError(d.error);
        return;
      }
      setData(d);
      open();
      if (action === "logout")
        window.history.replaceState(null, "", route(year, 0, 0));
    } catch {
      setError("Verbindung fehlgeschlagen. Bitte Seite neu laden.");
    } finally {
      setBusy(false);
    }
  }
  function submit(action: string, key = 0) {
    return (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      send(action, new FormData(e.currentTarget), key);
    };
  }
  const warning = error && <p role="alert">{error}</p>;
  if (!data) return <main>{warning || "Kasse wird geladen …"}</main>;
  const { user, setup, events, entries, users, audit } = data;
  if (!user)
    return (
      <div className="welcome">
        <section>
          {brand}
          <div className="intro">
            <small>VEREINSKASSE</small>
            <h1>{setup ? "Kasse einrichten" : "Willkommen zurück"}</h1>
            <p>
              {setup
                ? "Lege das erste Konto für den Kassenwart an. Weitere Nutzer kannst du später hinzufügen."
                : "Melde dich mit deinem persönlichen Konto an."}
            </p>
            <form onSubmit={submit(setup ? "setup" : "login")}>
              <label>
                Benutzername
                <input
                  name="name"
                  autoComplete="username"
                  required
                  placeholder="Dein Name"
                />
              </label>
              {password()}
              {warning}
              <button disabled={busy}>
                {setup ? "Konto erstellen" : "Anmelden"}
                <ArrowRight />
              </button>
            </form>
          </div>
        </section>
        <div className="landscape" aria-hidden="true" />
      </div>
    );
  const admin = user.role === roles[0],
    member = user.role === roles[2],
    locked = !!audit?.closed,
    edit = admin && !locked;
  const detail = tab === 0 ? events.find((e) => e.id === filter) : undefined;
  const combined = detail?.split ? splitResult(detail.split) : undefined;
  const shared = events.some((e) => e.shared);
  const income =
      combined?.income ??
      detail?.income ??
      events.reduce((a, b) => a + b.income, 0),
    cost =
      combined?.cost ?? detail?.cost ?? events.reduce((a, b) => a + b.cost, 0),
    net = income - cost;
  const actual = audit ? audit.bank + audit.cash : 0;
  const event = events.find((e) => e.id === id),
    entry = entries.find((e) => e.id === id),
    account = users.find((e) => e.id === id);
  const today = new Date().toLocaleDateString("sv-SE", {
    timeZone: "Europe/Berlin",
  });
  const day = (value?: string) => (
    <label>
      Datum
      <input
        name="day"
        type="date"
        required
        min={year + "-01-01"}
        max={year + "-12-31"}
        defaultValue={
          value || (today.startsWith(String(year)) ? today : year + "-01-01")
        }
      />
    </label>
  );
  const cash = (label: string, key: string, v?: number) => (
    <label>
      {label} (€)
      <input
        required
        type="number"
        step=".01"
        inputMode="decimal"
        min={key === "amount" ? 0.01 : undefined}
        placeholder="0,00"
        name={key}
        defaultValue={v === undefined ? "" : v / 100}
      />
    </label>
  );
  function remove(kind: string, key: number) {
    if (
      confirm(
        kind === "Event"
          ? "Event samt allen Notizen dauerhaft löschen?"
          : "Wirklich dauerhaft löschen?",
      )
    )
      send("delete" + kind, new FormData(), key);
  }
  function controls(kind: string, row: EventRow | Entry | User) {
    return (
      <div className="actions">
        <button
          className="plain"
          aria-label="Bearbeiten"
          onClick={() =>
            open(
              kind.toLowerCase(),
              row.id,
              "status" in row ? row.status : undefined,
            )
          }
        >
          <Pencil />
        </button>
        {(kind !== "User" || row.id !== user?.id) && (
          <button
            className="plain"
            aria-label="Löschen"
            onClick={() => remove(kind, row.id)}
          >
            <Trash2 />
          </button>
        )}
      </div>
    );
  }
  const renderEntry = (b: Entry) => (
    <article className="row booking" key={b.id}>
      <div>
        <b>{b.title}</b>
        <small>
          {date(b.day)} ·{" "}
          {!detail && events.find((e) => e.id === b.event)?.name + " · "}
          {b.category}
        </small>
        {!!b.file && <small>Hochgeladen von {b.uploader || "Unbekannt"}</small>}
      </div>
      <div>
        {b.status}
        {b.person && (b.status === states[2] ? " an " : " durch ")}
        {b.person}
        <small>
          {b.status === states[1] ? "Erstattung ausstehend" : b.method}
        </small>
      </div>
      <BookingAmount amount={b.amount} kind={bookingKind(b)} />
      {!!b.file &&
        (b.mime === "application/pdf" ? (
          <PdfPreview title={b.title} url={url + "&file=" + b.id} />
        ) : (
          <PhotoPreview title={b.title} url={url + "&file=" + b.id} />
        ))}
      {edit && controls("Entry", b)}
    </article>
  );
  const rows = entries.filter((b) => !filter || b.event === filter);
  const tills = data.tills.filter((t) => t.event === detail?.id);
  const reimbursements = new Map<string, number>();
  for (const row of rows)
    if (row.status === states[1])
      reimbursements.set(
        row.person,
        (reimbursements.get(row.person) ?? 0) - row.amount,
      );
  const pending = rows.filter((b) => b.status === states[0]);
  // Private advances reduce the result before money leaves the club's accounts.
  const advances = Array.from(reimbursements.values()).reduce(
    (sum, amount) => sum + amount,
    0,
  );
  const partnerBalance = events.reduce((sum, e) => sum + e.remaining, 0);
  const expectedBalance =
    (audit?.opening ?? 0) + net + advances + partnerBalance;
  const outstanding = pending.reduce((sum, b) => sum - b.amount, 0);
  const stats = (
    <div className="stats">
      {[
        "Einnahmen",
        "Ausgaben",
        combined
          ? "Gemeinsames Ergebnis"
          : shared && !detail
            ? "Ergebnis JG"
            : "Ergebnis",
      ].map((s, i) => {
        const Icon = [ArrowDownLeft, ArrowUpRight, Wallet][i];
        return (
          <article key={s}>
            {detail && (
              <button
                className="stat-jump"
                aria-label={s + " anzeigen"}
                onClick={() => {
                  setBookingFilter(["einnahmen", "ausgaben", "alle"][i], "");
                  resetBookingView((version) => version + 1);
                  requestAnimationFrame(() => {
                    const list = document.getElementById("event-bookings");
                    list?.focus({ preventScroll: true });
                    list?.scrollIntoView({ block: "start" });
                  });
                }}
              />
            )}
            <span>
              <Icon />
              {s}
            </span>
            <b>{euro([income, cost, net][i])}</b>
          </article>
        );
      })}
    </div>
  );
  const review = audit && (
    <article className="review">
      {[
        ["Anfangsbestand", audit.opening],
        ...(advances || partnerBalance ? [["Ergebnis JG", net]] : []),
        ...(advances ? [["Noch zu erstatten (+)", advances]] : []),
        ...(partnerBalance
          ? [["Offener Vereinsausgleich", partnerBalance]]
          : []),
        ["Sollbestand", expectedBalance],
        ["Bargeld", audit.cash],
        ["Konto", audit.bank],
        ["Istbestand", actual],
      ].map(([k, v]) => (
        <div key={k}>
          {k}
          <b>{euro(Number(v))}</b>
        </div>
      ))}
    </article>
  );
  return (
    <>
      <header>
        {brand}
        <div className="identity">
          {user.name}
          <small>{user.role}</small>
        </div>
        <button
          className="plain"
          title="Abmelden"
          onClick={() => send("logout")}
        >
          <LogOut />
        </button>
      </header>
      {!member && (
        <nav>
          {pages.map((name, i) => {
            const Icon = icons[i];
            return i === 4 && !admin ? null : (
              <button
                key={i}
                aria-label={name}
                aria-current={tab === i ? "page" : undefined}
                className={tab === i ? "active" : "plain"}
                onClick={() => {
                  navigate(i);
                  window.scrollTo(0, 0);
                }}
              >
                <Icon />
                <span className="full-label">{name}</span>
                <span className="short-label">{compactPages[i]}</span>
              </button>
            );
          })}
        </nav>
      )}
      <main>
        {detail && (
          <button
            className="link event-back"
            onClick={() => {
              navigate(0);
            }}
          >
            <ArrowLeft />
            Alle Events
          </button>
        )}
        <div className="heading">
          <h1>
            {detail ? (
              <>
                {detail.name}
                <small>{date(detail.day)}</small>
              </>
            ) : (
              pages[tab]
            )}{" "}
            {tab === 3 && <span className="report-year">{year}</span>}
          </h1>
          {!detail && tab < 4 && (
            <select
              aria-label="Jahr"
              value={year}
              onChange={(e) => {
                navigate(tab, 0, +e.target.value);
              }}
            >
              {Array.from(
                new Set([
                  year,
                  ...data.years,
                  ...Array.from(
                    { length: 31 },
                    (_, i) => new Date().getFullYear() - 20 + i,
                  ),
                ]),
              )
                .sort((a, b) => b - a)
                .map((y) => (
                  <option key={y}>{y}</option>
                ))}
            </select>
          )}
          {detail && admin && (
            <div className="actions">
              <EventExport
                key={detail.id}
                event={detail}
                rows={rows}
                tills={tills}
                url={url}
              />
            </div>
          )}
          {detail && edit && controls("Event", detail)}
          {!detail && tab === 0 && !locked && (admin || role === roles[1]) && (
            <button onClick={() => open("event")}>
              <Plus />
              Event anlegen
            </button>
          )}
          {tab === 1 && !locked && events.length > 0 && (
            <button onClick={() => open("entry")}>
              <Camera />
              {admin ? "Neue Buchung" : "Beleg einreichen"}
            </button>
          )}
          {admin && (tab === 2 || tab === 3) && (
            <AnnualExport
              {...{
                year,
                events,
                audit,
                advances,
                partnerBalance,
                expectedBalance,
              }}
            />
          )}
          {tab === 3 && (!member || locked) && (
            <button onClick={() => window.print()}>
              <Printer />
              Drucken
            </button>
          )}
          {tab === 4 && (
            <button onClick={() => open("user")}>
              <Plus />
              Nutzer anlegen
            </button>
          )}
        </div>
        {!modal && warning}
        {locked && tab < 4 && <p>Abgeschlossen · für Mitglieder freigegeben</p>}
        {member && !locked ? (
          <article>Für {year} ist noch kein Jahresbericht freigegeben.</article>
        ) : (
          <>
            {tab === 5 && (
              <ReceiptArchive
                url={url}
                onEvent={(id, year) => {
                  navigate(0, id, year);
                  window.scrollTo(0, 0);
                }}
              />
            )}
            {[0, 2, 3].includes(tab) && stats}
            {!detail && shared && [0, 2, 3].includes(tab) && (
              <p>
                Die JG-Summen enthalten bei 50/50-Events den jeweiligen
                Ausgleich als Einnahme oder Ausgabe.
              </p>
            )}
            {detail && edit && !detail.split && (
              <button
                className="plain"
                onClick={() => open("split", detail.id)}
              >
                <Users />
                Ergebnis 50/50 teilen
              </button>
            )}
            {detail?.split && (
              <SplitSummary
                data={detail.split}
                busy={busy}
                settle={() => {
                  const form = new FormData();
                  form.set("remaining", String(detail.remaining));
                  form.set("paid", String(detail.split!.paid));
                  form.set("partner", detail.split!.partner);
                  send("settle", form, detail.id);
                }}
                edit={edit ? () => open("split", detail.id) : undefined}
              />
            )}
            {!detail && (tab === 0 || tab === 3) && (
              <article className="table">
                <table>
                  <thead>
                    <tr>
                      {["Event", "Einnahmen", "Ausgaben", "Ergebnis"].map(
                        (t) => (
                          <th key={t}>{t}</th>
                        ),
                      )}
                      {tab === 0 && edit && <th />}
                    </tr>
                  </thead>
                  <tbody>
                    {events.map((e) => (
                      <tr key={e.id}>
                        <td>
                          {tab === 0 ? (
                            <button
                              className="link"
                              onClick={() => {
                                navigate(0, e.id);
                                window.scrollTo(0, 0);
                              }}
                            >
                              {e.name}
                              <ChevronRight className="event-chevron" />
                            </button>
                          ) : (
                            e.name
                          )}
                          <small>
                            {date(e.day)}
                            {e.shared ? " · 50/50" : ""}
                          </small>
                        </td>
                        <td data-label="Einnahmen">{euro(e.income)}</td>
                        <td data-label="Ausgaben">{euro(e.cost)}</td>
                        <td data-label="Ergebnis">
                          <b>{euro(e.income - e.cost)}</b>
                        </td>
                        {tab === 0 && edit && <td>{controls("Event", e)}</td>}
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td>Gesamt</td>
                      <td>{euro(income)}</td>
                      <td>{euro(cost)}</td>
                      <td>{euro(net)}</td>
                      {tab === 0 && edit && <td />}
                    </tr>
                  </tfoot>
                </table>
                {!events.length && <p>Noch keine Events für {year}.</p>}
              </article>
            )}
            {(tab === 1 || detail) && (
              <>
                {detail ? (
                  <>
                    {!locked && (
                      <div className="event-actions">
                        {admin && (
                          <>
                            <button onClick={() => open("entry", 0, states[4])}>
                              <ArrowDownLeft />
                              Einnahme erfassen
                            </button>
                            <button onClick={() => open("entry", 0, states[3])}>
                              <ArrowUpRight />
                              Ausgabe erfassen
                            </button>
                          </>
                        )}
                        <button onClick={() => open("entry")}>
                          <Camera />
                          {admin ? "Rechnung hinzufügen" : "Beleg einreichen"}
                        </button>
                      </div>
                    )}
                    {(edit || tills.length > 0) && (
                      <article className="event-tills">
                        <div>
                          <b>Eventkassen</b>
                          {edit && (
                            <button
                              className="plain"
                              onClick={() => open("tills", detail.id)}
                            >
                              <Wallet />
                              {tills.length
                                ? "Abrechnen / Bearbeiten"
                                : "Kassen einrichten"}
                            </button>
                          )}
                        </div>
                        {tills.map((t) => (
                          <div key={t.slot}>
                            <span>
                              {t.name}
                              <small>
                                Start {euro(t.opening)} · Ende{" "}
                                {t.closing === null ? "offen" : euro(t.closing)}
                              </small>
                            </span>
                            <b>
                              {t.closing === null
                                ? "Offen"
                                : euro(t.closing - t.opening)}
                            </b>
                          </div>
                        ))}
                        {tills.length > 0 && (
                          <div>
                            <span>
                              Kasseneinnahmen
                              <small>
                                Wechselgeld gesamt{" "}
                                {euro(
                                  tills.reduce((sum, t) => sum + t.opening, 0),
                                )}
                              </small>
                            </span>
                            <b>
                              {euro(
                                tills.reduce(
                                  (sum, t) =>
                                    sum +
                                    (t.closing === null
                                      ? 0
                                      : t.closing - t.opening),
                                  0,
                                ),
                              )}
                            </b>
                          </div>
                        )}
                      </article>
                    )}
                    {pending.length > 0 && (
                      <aside className="event-pending">
                        <b>Noch unbezahlt · {euro(outstanding)}</b>
                        <span>
                          {pending.length === 1
                            ? "Eine Rechnung ist"
                            : pending.length + " Rechnungen sind"}{" "}
                          noch nicht in den Ausgaben enthalten.
                        </span>
                      </aside>
                    )}
                    <EventNotes
                      key={detail.id}
                      url={url + "&notes=" + detail.id}
                      user={user}
                      locked={locked}
                    />
                  </>
                ) : (
                  <>
                    <select
                      aria-label="Event filtern"
                      value={filter}
                      onChange={(e) => navigate(1, +e.target.value)}
                    >
                      <option value={0}>Alle Events</option>
                      {events.map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.name}
                        </option>
                      ))}
                    </select>
                    <p>
                      Privat bezahlte Rechnungen zählen sofort als Ausgabe. Die
                      Erstattung ändert nur den Kassenbestand.
                    </p>
                  </>
                )}
                {reimbursements.size > 0 && (
                  <article className="review">
                    <b>Offene Erstattungen · {euro(advances)}</b>
                    <small>Bereits in den Ausgaben enthalten.</small>
                    {Array.from(reimbursements, ([person, total]) => (
                      <div key={person}>
                        <span>{person}</span>
                        <b>{euro(total)}</b>
                      </div>
                    ))}
                  </article>
                )}
                {detail ? (
                  <EventBookings
                    key={detail.id + ":" + bookingView}
                    detail={detail}
                    rows={rows}
                    tills={tills}
                    renderEntry={renderEntry}
                  />
                ) : (
                  rows.map(renderEntry)
                )}
                {!detail && !rows.length && (
                  <article>
                    {events.length
                      ? "Noch keine Buchungen."
                      : "Lege zuerst unter Events ein Event an."}
                  </article>
                )}
              </>
            )}
            {(tab === 2 || tab === 3) && (
              <>
                <h2>Kassenprüfung</h2>
                {review || <p>Noch keine Bestände erfasst.</p>}
                {tab === 2 &&
                  admin &&
                  (locked ? (
                    <button
                      onClick={() =>
                        confirm(
                          "Freigabe zurückziehen und Jahr wieder öffnen?",
                        ) && send("reopen")
                      }
                    >
                      Jahr wieder öffnen
                    </button>
                  ) : (
                    <button onClick={() => open("audit")}>
                      <ClipboardCheck />
                      Bestände erfassen
                    </button>
                  ))}
              </>
            )}
            {tab === 4 &&
              users.map((u) => (
                <article key={u.id} className="row person">
                  <b>{u.name}</b>
                  {u.role}
                  {controls("User", u)}
                </article>
              ))}
          </>
        )}
      </main>
      <Dialog.Root
        open={!!modal}
        onOpenChange={(v) => {
          if (!v && !busy) open();
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="overlay" />
          <Dialog.Content
            className={modal === "audit" ? "dialog audit-dialog" : "dialog"}
            aria-describedby={undefined}
          >
            <div className="dialog-heading">
              <Dialog.Title>
                {
                  {
                    split: "Ergebnis teilen · 50/50",
                    tills: "Eventkassen",
                    event: "Event",
                    entry: admin ? "Buchung" : "Beleg einreichen",
                    audit: "Kassenprüfung",
                    user: "Nutzer",
                  }[modal]
                }{" "}
                {modal !== "user" && year}
              </Dialog.Title>
              <Dialog.Close className="plain close" aria-label="Schließen">
                <X />
              </Dialog.Close>
            </div>
            <form onSubmit={submit(modal, id)}>
              {modal === "tills" && detail && (
                <TillForm tills={tills} title={detail.name} />
              )}
              {modal === "split" && detail && <SplitForm event={detail} />}
              {modal === "event" && (
                <>
                  <label>
                    Eventname
                    <input name="name" required defaultValue={event?.name} />
                  </label>
                  {day(event?.day)}
                  {admin && !event && <SplitForm />}
                </>
              )}
              {modal === "entry" && (
                <>
                  <div className="actions">
                    <label className="upload">
                      <Camera />
                      Scannen
                      <input
                        hidden
                        type="file"
                        accept="image/*"
                        capture="environment"
                        onChange={(e) => setFile(e.target.files?.[0])}
                      />
                    </label>
                    <label className="upload">
                      <Paperclip />
                      Hochladen
                      <input
                        hidden
                        type="file"
                        accept="image/*,application/pdf"
                        onChange={(e) => setFile(e.target.files?.[0])}
                      />
                    </label>
                  </div>
                  <small>
                    {file?.name ||
                      (entry?.file
                        ? "Beleg vorhanden · Upload ersetzt Datei"
                        : "Foto oder PDF bis 10 MB")}
                  </small>
                  {detail ? (
                    <>
                      <input type="hidden" name="event" value={detail.id} />
                      <strong>{detail.name}</strong>
                    </>
                  ) : (
                    <label>
                      Event
                      <select
                        name="event"
                        defaultValue={entry?.event || filter || events[0]?.id}
                      >
                        {events.map((e) => (
                          <option key={e.id} value={e.id}>
                            {e.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <label>
                    Beschreibung
                    <input required name="title" defaultValue={entry?.title} />
                  </label>
                  <div className="pair">
                    {day(entry?.day ?? detail?.day)}
                    {cash(
                      "Betrag",
                      "amount",
                      entry ? Math.abs(entry.amount) : undefined,
                    )}
                  </div>
                  <label>
                    Kategorie
                    <input
                      required
                      name="category"
                      list="categories"
                      defaultValue={entry?.category}
                    />
                  </label>
                  <datalist id="categories">
                    {[
                      ...new Set([
                        "Getränke",
                        "Deko",
                        "Essen",
                        "Materialien",
                        "Eintritt",
                        "Sonstiges",
                        ...entries.map((e) => e.category),
                      ]),
                    ].map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </datalist>
                  <label>
                    Buchungsstatus
                    <select
                      name="status"
                      value={status}
                      onChange={(e) => setStatus(e.target.value)}
                    >
                      {states.map((s, i) =>
                        admin || i <= 1 ? (
                          <option value={s} key={s}>
                            {i === 4
                              ? "Einnahme"
                              : !admin && i === 1
                                ? "Von mir bezahlt"
                                : s}
                          </option>
                        ) : null,
                      )}
                    </select>
                  </label>
                  {!admin && status === states[1] && (
                    <aside className="event-pending">
                      Die Erstattung an {user.name} bleibt offen, bis der
                      Kassenwart die Rückzahlung bestätigt.
                    </aside>
                  )}
                  {admin && [states[1], states[2]].includes(status) && (
                    <label>
                      Ausgelegt von / Erstattung an
                      <input
                        name="person"
                        required
                        defaultValue={entry?.person}
                      />
                    </label>
                  )}
                  {states.indexOf(status) >= 2 && (
                    <label>
                      Zahlungsweg
                      <select
                        name="method"
                        defaultValue={entry?.method || "Bar"}
                      >
                        <option>Bar</option>
                        <option>Konto</option>
                      </select>
                    </label>
                  )}
                </>
              )}
              {modal === "audit" && (
                <>
                  {cash("Anfangsbestand gesamt", "opening", audit?.opening)}
                  <CashCounter audit={audit} counts={data.counts} />
                  <label>
                    <input type="checkbox" name="closed" /> Jahr abschließen und
                    Bericht für Mitglieder freigeben
                  </label>
                </>
              )}
              {modal === "user" && (
                <>
                  <label>
                    Benutzername
                    <input required name="name" defaultValue={account?.name} />
                  </label>
                  <label>
                    Rolle
                    <select
                      name="role"
                      defaultValue={account?.role || roles[2]}
                    >
                      {roles.map((r) => (
                        <option key={r}>{r}</option>
                      ))}
                    </select>
                  </label>
                  {password(!!id)}
                </>
              )}
              {warning}
              <button disabled={busy}>Speichern</button>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}

function Denominations({
  values,
  onChange,
}: {
  values: Counts;
  onChange: (counts: Counts) => void;
}) {
  return (
    <div className="cash-groups">
      {[coins, notes].map((group, i) => (
        <section key={i}>
          <h3>{i ? "Scheine" : "Münzen"}</h3>
          <div className="cash-line">
            <span>Wert</span>
            <span>Anzahl</span>
            <span>Summe</span>
          </div>
          {group.map((value) => {
            const unit = value < 100 ? value + " Cent" : value / 100 + " €";
            return (
              <div key={value} className="cash-line">
                <label htmlFor={"count_" + value}>{unit}</label>
                <input
                  id={"count_" + value}
                  name={"count_" + value}
                  aria-label={"Anzahl " + unit}
                  type="number"
                  inputMode="numeric"
                  min="0"
                  max="999999999"
                  step="1"
                  placeholder="0"
                  defaultValue={values[value] || ""}
                  onChange={(e) => {
                    const count = e.currentTarget.validity.valid
                      ? Number(e.currentTarget.value)
                      : 0;
                    onChange({ ...values, [value]: count });
                  }}
                />
                <span>{euro(value * (values[value] ?? 0))}</span>
              </div>
            );
          })}
        </section>
      ))}
    </div>
  );
}

function CountDialog({
  label,
  title,
  stored,
  amount,
  apply,
}: {
  label: string;
  title: string;
  stored: string | null;
  amount: string;
  apply: (counts: Counts) => void;
}) {
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<Counts>({});
  const total = cashTotal(values);
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (next) setValues(stored ? JSON.parse(stored) : {});
        setOpen(next);
      }}
    >
      <Dialog.Trigger
        type="button"
        className="count-trigger"
        aria-label={label + " zählen – " + title}
      >
        <Coins />
        {stored ? "Gezählt" : "Zählen"}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content
          className="dialog audit-dialog"
          aria-describedby={undefined}
        >
          <div className="dialog-heading">
            <Dialog.Title>{label} zählen</Dialog.Title>
            <Dialog.Close className="plain close" aria-label="Schließen">
              <X />
            </Dialog.Close>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              e.stopPropagation();
              apply(values);
              setOpen(false);
            }}
          >
            <strong>{title}</strong>
            {amount !== "" && (
              <small>
                Bisheriger Betrag {euro(Math.round(Number(amount) * 100))}. Die
                Zählung ersetzt diesen Betrag beim Übernehmen.
              </small>
            )}
            <Denominations values={values} onChange={setValues} />
            <div className="count-footer">
              <div aria-live="polite">
                Gezählt <b>{euro(total)}</b>
              </div>
              {total > 99999999999 && (
                <small role="alert">Betrag zu hoch.</small>
              )}
              <button type="submit" disabled={total > 99999999999}>
                Betrag übernehmen
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function CashCounter({ audit, counts }: Pick<Data, "audit" | "counts">) {
  const [values, setValues] = useState<Counts>(counts ?? {});
  const [keep, setKeep] = useState(!!audit?.cash && !counts);
  const [bank, setBank] = useState(audit ? String(audit.bank / 100) : "");
  const total = keep && audit ? audit.cash : cashTotal(values);
  return (
    <>
      {keep && audit ? (
        <div>
          <input type="hidden" name="keepCash" value="on" />
          <p>Bisheriger Bargeldbestand ohne Stückelung: {euro(audit.cash)}</p>
          <button type="button" onClick={() => setKeep(false)}>
            Bargeld neu zählen
          </button>
        </div>
      ) : (
        <Denominations values={values} onChange={setValues} />
      )}
      <label>
        Kontostand (€)
        <input
          required
          type="number"
          step=".01"
          inputMode="decimal"
          name="bank"
          placeholder="0,00"
          value={bank}
          onChange={(e) => setBank(e.target.value)}
        />
      </label>
      <div className="cash-summary" aria-live="polite">
        <div>
          Bargeld <b>{euro(total)}</b>
        </div>
        <div>
          Istbestand inkl. Konto{" "}
          <b>{euro(total + Math.round(Number(bank) * 100))}</b>
        </div>
      </div>
    </>
  );
}

function TillForm({ tills, title }: { tills: Till[]; title: string }) {
  const [count, setCount] = useState(tills.length || 1);
  const [draft, setDraft] = useState(() =>
    Array.from({ length: 5 }, (_, i) => {
      const t = tills[i];
      return {
        opening_counts: t?.opening_counts ?? null,
        closing_counts: t?.closing_counts ?? null,
        name: t?.name ?? "Kasse " + (i + 1),
        opening: t ? String(t.opening / 100) : "",
        closing: t?.closing == null ? "" : String(t.closing / 100),
      };
    }),
  );
  const cents = (value: string) => Math.round(Number(value) * 100);
  const selected = draft.slice(0, count);
  const opening = selected.reduce((sum, t) => sum + cents(t.opening), 0);
  const income = selected.reduce(
    (sum, t) => sum + (t.closing ? cents(t.closing) - cents(t.opening) : 0),
    0,
  );
  return (
    <>
      <strong>{title}</strong>
      <input type="hidden" name="previous" value={JSON.stringify(tills)} />
      <label>
        Anzahl der Kassen
        <select
          name="count"
          value={count}
          onChange={(e) => setCount(Number(e.target.value))}
        >
          {[0, 1, 2, 3, 4, 5].map((n) => (
            <option key={n} value={n}>
              {n || "Keine Kassen"}
            </option>
          ))}
        </select>
      </label>
      <small>
        Vor dem Event nur das Wechselgeld eintragen. Nach dem Event den gesamten
        Endbestand inklusive Wechselgeld ergänzen. Die App zieht das Wechselgeld
        automatisch ab und zählt den Rest als Einnahme. Diese Verkäufe nicht
        zusätzlich buchen. Mit „Zählen“ erfasst du Münzen und Scheine. Eine
        manuelle Änderung des Betrags entfernt die zugehörige Stückelung.
      </small>
      {selected.map((t, i) => {
        function change(patch: Partial<typeof t>) {
          setDraft((old) =>
            old.map((row, j) => (i === j ? { ...row, ...patch } : row)),
          );
        }
        return (
          <section className="till-fields" key={i}>
            <label>
              Kasse {i + 1}
              <input
                required
                maxLength={150}
                name={"name" + (i + 1)}
                value={t.name}
                onChange={(e) => change({ name: e.target.value })}
              />
            </label>
            <div className="pair">
              {(["opening", "closing"] as const).map((key) => {
                const label = key === "opening" ? "Wechselgeld" : "Endbestand";
                const countKey =
                  key === "opening" ? "opening_counts" : "closing_counts";
                return (
                  <div className="till-amount" key={key}>
                    <label>
                      {label} (€)
                      <input
                        type="number"
                        min="0"
                        max="999999999.99"
                        step=".01"
                        inputMode="decimal"
                        required={key === "opening"}
                        name={key + (i + 1)}
                        value={t[key]}
                        placeholder={key === "opening" ? "0,00" : "Offen"}
                        onChange={(e) =>
                          change({ [key]: e.target.value, [countKey]: null })
                        }
                      />
                    </label>
                    <input
                      type="hidden"
                      name={countKey + (i + 1)}
                      value={t[countKey] ?? ""}
                    />
                    <CountDialog
                      label={label}
                      title={t.name || "Kasse " + (i + 1)}
                      stored={t[countKey]}
                      amount={t[key]}
                      apply={(values) =>
                        change({
                          [key]: String(cashTotal(values) / 100),
                          [countKey]: JSON.stringify(values),
                        })
                      }
                    />
                  </div>
                );
              })}
            </div>
            <small>
              {t.closing
                ? "Einnahmen " + euro(cents(t.closing) - cents(t.opening))
                : "Noch nicht abgerechnet"}
            </small>
            {t.closing && cents(t.closing) < cents(t.opening) && (
              <small role="alert">
                Der Fehlbetrag reduziert die Einnahmen.
              </small>
            )}
          </section>
        );
      })}
      {count < tills.length && (
        <label key={count}>
          <input required type="checkbox" name="confirmRemoval" />{" "}
          {tills
            .slice(count)
            .map((t) => t.name)
            .join(", ")}{" "}
          samt Kassenumsatz entfernen
        </label>
      )}
      <div className="cash-summary" aria-live="polite">
        <div>
          Wechselgeld <b>{euro(opening)}</b>
        </div>
        <div>
          Kasseneinnahmen <b>{euro(income)}</b>
        </div>
      </div>
    </>
  );
}

function paymentLabel(partner: string, value: number) {
  return value > 0
    ? "JG zahlt an " + partner
    : value < 0
      ? partner + " zahlt an die JG"
      : "Kein Ausgleich nötig";
}

function SplitSummary({
  settle,
  busy,
  data,
  edit,
}: {
  settle: () => void;
  busy: boolean;
  data: Partnership;
  edit?: () => void;
}) {
  const result = splitResult(data);
  return (
    <article className="split-summary">
      <h2>50/50 mit {data.partner}</h2>
      <div className="split-grid">
        <span />
        <b>JG</b>
        <b>{data.partner}</b>
        <span>Einnahmen</span>
        <span>{euro(data.ownIncome)}</span>
        <span>{euro(data.partner_income)}</span>
        <span>Ausgaben</span>
        <span>{euro(data.ownCost)}</span>
        <span>{euro(data.partner_cost)}</span>
        <b>Anteil</b>
        <b>{euro(result.share)}</b>
        <b>{euro(result.partnerShare)}</b>
      </div>
      {data.paid !== 0 && (
        <small>
          Bereits {data.paid > 0 ? "gezahlt" : "erhalten"} ·{" "}
          {euro(Math.abs(data.paid))}
        </small>
      )}
      <div className="cash-summary">
        {result.remaining === 0 ? (
          "Vereine ausgeglichen"
        ) : (
          <div>
            <span>{paymentLabel(data.partner, result.remaining)}</span>
            <b>{euro(Math.abs(result.remaining))}</b>
          </div>
        )}
      </div>
      {edit && result.remaining !== 0 && (
        <button
          disabled={busy}
          onClick={() => {
            const amount = euro(Math.abs(result.remaining));
            if (
              confirm(
                result.remaining > 0
                  ? "Hat " +
                      data.partner +
                      " die " +
                      amount +
                      " von der JG erhalten?"
                  : "Hat die JG die " +
                      amount +
                      " von " +
                      data.partner +
                      " erhalten?",
              )
            )
              settle();
          }}
        >
          {result.remaining > 0
            ? "Als bezahlt markieren"
            : "Als erhalten markieren"}
        </button>
      )}
      {edit && (
        <button className="plain" onClick={edit}>
          <Pencil />
          Abrechnung bearbeiten
        </button>
      )}
    </article>
  );
}

function SplitForm({ event }: { event?: EventRow }) {
  const original = event?.split;
  const [shared, setShared] = useState(!!event);
  const [partner, setPartner] = useState(original?.partner ?? "");
  const [direction, setDirection] = useState(
    (original?.paid ?? 0) < 0 ? "in" : "out",
  );
  const [amounts, setAmounts] = useState({
    partnerIncome: String((original?.partner_income ?? 0) / 100),
    partnerCost: String((original?.partner_cost ?? 0) / 100),
    paid: String(Math.abs(original?.paid ?? 0) / 100),
  });
  const cents = (key: keyof typeof amounts) =>
    Math.round(Number(amounts[key]) * 100);
  const split = {
    partner: partner.trim() || "Partnerverein",
    ownIncome: original?.ownIncome ?? event?.income ?? 0,
    ownCost: original?.ownCost ?? event?.cost ?? 0,
    partner_income: cents("partnerIncome"),
    partner_cost: cents("partnerCost"),
    paid: cents("paid") * (direction === "out" ? 1 : -1),
  };
  const result = splitResult(split);
  function amount(key: keyof typeof amounts, label: string) {
    return (
      <label>
        {label} (€)
        <input
          type="number"
          step=".01"
          min="0"
          max="999999999.99"
          inputMode="decimal"
          name={key}
          required
          value={amounts[key]}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setAmounts({ ...amounts, [key]: e.target.value })}
        />
      </label>
    );
  }
  return (
    <>
      <input
        type="hidden"
        name="previousSplit"
        value={
          original
            ? JSON.stringify([
                original.partner,
                original.partner_income,
                original.partner_cost,
                original.paid,
              ])
            : ""
        }
      />
      <label>
        Ergebnis aufteilen
        <select
          name="mode"
          value={shared ? "shared" : "solo"}
          onChange={(e) => setShared(e.target.value === "shared")}
        >
          <option value="solo">JG allein · 100 %</option>
          <option value="shared">Zwei Vereine · 50/50</option>
        </select>
      </label>
      {!shared && original && (
        <label>
          <input type="checkbox" name="removePartner" required /> Partnerbeträge
          und erfassten Ausgleich entfernen
        </label>
      )}
      {shared && (
        <>
          <label>
            Partnerverein
            <input
              name="partner"
              maxLength={150}
              required
              placeholder="z. B. Bierberger Mädchen"
              value={partner}
              onChange={(e) => setPartner(e.target.value)}
            />
          </label>
          <small>
            Hier nur die Summen des Partnervereins eintragen. Bereits bei der JG
            erfasste Buchungen nicht erneut zählen.
          </small>
          <div className="pair">
            {amount("partnerIncome", "Einnahmen Partner")}
            {amount("partnerCost", "Ausgaben Partner")}
          </div>
          <div className="cash-summary" aria-live="polite">
            <div>
              Gemeinsames Ergebnis <b>{euro(result.total)}</b>
            </div>
            <div>
              Anteil JG <b>{euro(result.share)}</b>
            </div>
            <div>
              Anteil Partner <b>{euro(result.partnerShare)}</b>
            </div>
          </div>
          <details open={!!original?.paid}>
            <summary>Bereits erfolgter Ausgleich (optional)</summary>
            <label>
              Zahlungsrichtung
              <select
                name="direction"
                value={direction}
                onChange={(e) => setDirection(e.target.value)}
              >
                <option value="out">JG hat gezahlt</option>
                <option value="in">JG hat erhalten</option>
              </select>
            </label>
            {amount("paid", "Bisher ausgeglichen")}
            <small>
              Bis zur Zahlung bei 0 lassen. Den Ausgleich nur hier erfassen,
              nicht als zusätzliche Buchung.
            </small>
          </details>
          <div className="cash-summary" aria-live="polite">
            <div>
              {paymentLabel(split.partner, result.remaining)}
              <b>{euro(Math.abs(result.remaining))}</b>
            </div>
          </div>
        </>
      )}
    </>
  );
}

const bookingTypes = [
  ["alle", "Alle"],
  ["einnahmen", "Einnahmen"],
  ["ausgaben", "Ausgaben"],
  ["unbezahlt", "Unbezahlt"],
  ["auslagen", "Offene Erstattungen"],
] as const;
function bookingKind(b: Entry) {
  return b.status === states[0]
    ? "unbezahlt"
    : b.amount > 0
      ? "einnahmen"
      : "ausgaben";
}
function setBookingFilter(kind: string, category: string) {
  const url = new URL(location.href);
  if (kind === "alle") url.searchParams.delete("art");
  else url.searchParams.set("art", kind);
  if (category) url.searchParams.set("kategorie", category);
  else url.searchParams.delete("kategorie");
  if (url.href !== location.href) history.replaceState(null, "", url.href);
}
function BookingAmount({ amount, kind }: { amount: number; kind: string }) {
  const unpaid = kind === "unbezahlt";
  return (
    <b className={"booking-amount " + kind}>
      <small>
        {unpaid
          ? "Unbezahlt"
          : kind === "ausgaben"
            ? "Ausgabe"
            : amount < 0
              ? "Kassenfehlbetrag"
              : "Einnahme"}
      </small>
      {unpaid ? euro(Math.abs(amount)) : (amount > 0 ? "+" : "") + euro(amount)}
    </b>
  );
}

function EventBookings({
  detail,
  rows,
  tills,
  renderEntry,
}: {
  detail: EventRow;
  rows: Entry[];
  tills: Till[];
  renderEntry: (row: Entry) => React.ReactNode;
}) {
  const params = useSearchParams();
  const active =
    bookingTypes.find(([value]) => value === params.get("art"))?.[0] ?? "alle";
  const [query, setQuery] = useState("");
  const items = rows.map((b) => ({
    kind: bookingKind(b),
    category: b.category,
    amount: b.amount,
    advance: b.status === states[1],
    search: [
      b.title,
      b.category,
      b.person,
      b.method,
      b.status,
      b.uploader,
      date(b.day),
    ].join(" "),
    render: () => renderEntry(b),
  }));
  function addTotal(
    key: string,
    title: string,
    category: string,
    description: string,
    amount: number,
    kind: "einnahmen" | "ausgaben",
  ) {
    items.push({
      kind,
      category,
      amount,
      advance: false,
      search: [title, category, description].join(" "),
      render: () => (
        <article className="row booking" key={key}>
          <div>
            <b>{title}</b>
            <small>{category}</small>
          </div>
          <div>{description}</div>
          <BookingAmount amount={amount} kind={kind} />
        </article>
      ),
    });
  }
  for (const t of tills)
    if (t.closing !== null) {
      addTotal(
        "till" + t.slot,
        t.name,
        "Eventkassen",
        euro(t.closing) + " − " + euro(t.opening) + " Wechselgeld",
        t.closing - t.opening,
        "einnahmen",
      );
    }
  const partner = detail.split;
  if (partner?.partner_income)
    addTotal(
      "partner-in",
      partner.partner,
      "Partnerverein",
      "Einnahmen gesamt",
      partner.partner_income,
      "einnahmen",
    );
  if (partner?.partner_cost)
    addTotal(
      "partner-out",
      partner.partner,
      "Partnerverein",
      "Ausgaben gesamt",
      -partner.partner_cost,
      "ausgaben",
    );
  const categories = [...new Set(items.map((item) => item.category))].sort(
    (a, b) => a.localeCompare(b, "de"),
  );
  const category = categories.find((c) => c === params.get("kategorie")) ?? "";
  const term = query.trim().toLocaleLowerCase("de");
  const matches = items.filter(
    (item) =>
      (active === "alle" ||
        active === item.kind ||
        (active === "auslagen" && item.advance)) &&
      (!category || item.category === category) &&
      item.search.toLocaleLowerCase("de").includes(term),
  );
  const sum = matches.reduce(
    (total, item) =>
      total +
      (item.kind === "unbezahlt"
        ? active === "unbezahlt"
          ? -item.amount
          : 0
        : item.amount),
    0,
  );
  return (
    <section id="event-bookings" tabIndex={-1}>
      <h2>Buchungen und Belege</h2>
      <div className="booking-filters" role="group" aria-label="Buchungsart">
        {bookingTypes.map(([value, label]) => (
          <button
            type="button"
            key={value}
            aria-pressed={active === value}
            onClick={() => setBookingFilter(value, category)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="booking-search">
        <input
          type="search"
          aria-label="Buchungen durchsuchen"
          placeholder="Beschreibung, Person oder Datum"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select
          aria-label="Kategorie filtern"
          value={category}
          onChange={(e) => setBookingFilter(active, e.target.value)}
        >
          <option value="">Alle Kategorien</option>
          {categories.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </div>
      <div className="booking-total" aria-live="polite">
        <span>
          {matches.length} {matches.length === 1 ? "Position" : "Positionen"}
        </span>
        <b>
          {active === "alle"
            ? "Ergebnis"
            : active === "unbezahlt"
              ? "Noch unbezahlt"
              : "Summe"}{" "}
          {euro(active === "ausgaben" || active === "auslagen" ? -sum : sum)}
        </b>
      </div>
      {active === "alle" &&
        matches.some((item) => item.kind === "unbezahlt") && (
          <small>Unbezahlte Rechnungen sind im Ergebnis nicht enthalten.</small>
        )}
      {(query || category || active !== "alle") && (
        <button
          className="link"
          onClick={() => {
            setQuery("");
            setBookingFilter("alle", "");
          }}
        >
          Filter zurücksetzen
        </button>
      )}
      {matches.length ? (
        matches.map((item) => item.render())
      ) : (
        <article>
          {items.length
            ? "Keine passenden Positionen."
            : "Noch keine Buchungen."}
        </article>
      )}
    </section>
  );
}
