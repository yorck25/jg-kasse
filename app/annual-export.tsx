"use client";
import { useEffect, useState, type FormEvent } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { FileDown, X } from "lucide-react";
import PdfPreview from "./pdf-preview";
import type { Data } from "./model";

export type AnnualData = {
  year: number;
  events: Data["events"];
  audit: Data["audit"];
  advances: number;
  partnerBalance: number;
  expectedBalance: number;
};
export default function AnnualExport(data: AnnualData) {
  return (
    <Dialog.Root>
      <Dialog.Trigger>
        <FileDown />
        Jahresabschluss als PDF
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content className="dialog annual">
          <div className="dialog-heading">
            <Dialog.Title>Jahresabschluss {data.year}</Dialog.Title>
            <Dialog.Close className="plain close" aria-label="Schließen">
              <X />
            </Dialog.Close>
          </div>
          <Dialog.Description>
            Stelle den Bericht für die Kassenprüfung zusammen. Der Jahresstatus
            bleibt unverändert.
          </Dialog.Description>
          <Options {...data} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
function Options(data: AnnualData) {
  const { events, audit, year } = data;
  const [selected, setSelected] = useState(events.map((e) => e.id));
  const [balance, setBalance] = useState(audit ? "both" : "none");
  const [pdf, setPdf] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  useEffect(
    () => () => {
      if (pdf) URL.revokeObjectURL(pdf);
    },
    [pdf],
  );
  async function generate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError(false);
    try {
      const { annualReport } = await import("./annual-report");
      const bytes = await annualReport(data, form);
      setPdf(
        URL.createObjectURL(
          new Blob([new Uint8Array(bytes)], { type: "application/pdf" }),
        ),
      );
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={generate} onChange={() => setPdf("")}>
      <fieldset disabled={busy}>
        <label>
          Überschrift
          <input
            name="title"
            defaultValue={"Jahresabschluss " + year}
            maxLength={90}
            required
          />
        </label>
        <label>
          Status in der PDF-Kopfzeile
          <input
            name="reportStatus"
            defaultValue={audit?.closed ? "Jahr abgeschlossen" : "Jahr offen"}
            placeholder="Optional, z. B. Zur Kassenprüfung"
            maxLength={60}
          />
        </label>
        <details open>
          <summary>
            Events · {selected.length} von {events.length}
          </summary>
          <div className="actions">
            {[true, false].map((all) => (
              <button
                type="button"
                className="plain"
                key={String(all)}
                onClick={() => {
                  setSelected(all ? events.map((e) => e.id) : []);
                  setPdf("");
                }}
              >
                {all ? "Alle auswählen" : "Keine auswählen"}
              </button>
            ))}
          </div>
          <div className="annual-list">
            {events.map((e) => (
              <label key={e.id}>
                <input
                  type="checkbox"
                  name="event"
                  value={e.id}
                  checked={selected.includes(e.id)}
                  onChange={(ev) =>
                    setSelected(
                      ev.target.checked
                        ? [...selected, e.id]
                        : selected.filter((id) => id !== e.id),
                    )
                  }
                />{" "}
                {e.day.split("-").reverse().join(".")} · {e.name}
              </label>
            ))}
          </div>
          <small>
            Die Jahressummen umfassen alle Events. Nicht ausgewählte Events
            erscheinen zusammen als „Weitere Events“. Ohne Auswahl entfällt die
            Tabelle.
          </small>
        </details>
        <label>
          <input name="totals" type="checkbox" defaultChecked /> Jahressummen
          und Ergebnis
        </label>
        <label>
          Bestände
          <select
            name="balance"
            disabled={!audit}
            value={balance}
            onChange={(e) => setBalance(e.target.value)}
          >
            <option value="both">Bargeld und Konto getrennt mit Summe</option>
            <option value="total">Nur gemeinsamer Bestand</option>
            <option value="cash">Nur Bargeld</option>
            <option value="bank">Nur Konto</option>
            <option value="none">Keine Bestände</option>
          </select>
        </label>
        {!audit && (
          <small>Für dieses Jahr wurden noch keine Bestände erfasst.</small>
        )}
        {(balance === "both" || balance === "total") && (
          <>
            <label>
              <input name="opening" type="checkbox" defaultChecked />{" "}
              Anfangsbestand
            </label>
            <label>
              <input name="check" type="checkbox" defaultChecked /> Sollbestand
              und offene Ausgleiche
            </label>
          </>
        )}
        <label>
          Prüfvermerk (optional)
          <textarea name="note" rows={3} maxLength={700} />
        </label>
        <div className="pair">
          <label>
            Ort
            <input name="place" maxLength={40} />
          </label>
          <label>
            Prüfdatum
            <input name="date" type="date" />
          </label>
        </div>
        <div className="pair">
          {[1, 2].map((n) => (
            <label key={n}>
              Kassenprüfer {n}
              <input
                name={"name" + n}
                maxLength={40}
                placeholder="Name optional"
              />
            </label>
          ))}
        </div>
        <small>
          Auf der letzten Seite bleiben zwei Linien zum Unterschreiben frei.
        </small>
      </fieldset>
      {error && (
        <p role="alert">
          PDF konnte nicht erstellt werden. Bitte erneut versuchen.
        </p>
      )}
      {pdf ? (
        <div className="actions">
          <PdfPreview title={"Jahresabschluss " + year} url={pdf} />
          <a href={pdf} download={"JG-Jahresabschluss-" + year + ".pdf"}>
            PDF herunterladen
          </a>
        </div>
      ) : (
        <button disabled={busy}>
          {busy ? "PDF wird erstellt …" : "PDF erstellen"}
        </button>
      )}
    </form>
  );
}
