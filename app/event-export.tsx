"use client";
import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { FileDown, X } from "lucide-react";
import type { EventRow, Entry, Till } from "./model";

export type ExportData = {
  event: EventRow;
  rows: Entry[];
  tills: Till[];
  url: string;
};
export default function EventExport(data: ExportData) {
  const [mode, setMode] = useState("summary");
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const count = data.rows.filter((r) => r.file).length;
  async function download() {
    setProgress("PDF wird erstellt …");
    setError("");
    try {
      const { createReport } = await import("./event-report");
      const bytes = await createReport(data, mode, setProgress);
      const link = document.createElement("a");
      link.href = URL.createObjectURL(
        new Blob([new Uint8Array(bytes)], { type: "application/pdf" }),
      );
      link.download =
        data.event.day +
        "-" +
        data.event.name.replace(/[^\p{L}\p{N} -]/gu, "_") +
        ".pdf";
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    } catch (e) {
      setError(
        e instanceof Error && e.message.startsWith("Beleg ")
          ? e.message
          : "PDF konnte nicht erstellt werden. Bitte erneut versuchen.",
      );
    } finally {
      setProgress("");
    }
  }
  return (
    <Dialog.Root
      onOpenChange={() => {
        setMode("summary");
        setError("");
      }}
    >
      <Dialog.Trigger
        className="plain"
        title="Event als PDF exportieren"
        aria-label="Event als PDF exportieren"
      >
        <FileDown />
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content className="dialog">
          <div className="dialog-heading">
            <Dialog.Title>Event als PDF</Dialog.Title>
            <Dialog.Close className="plain close" aria-label="Schließen">
              <X />
            </Dialog.Close>
          </div>
          <Dialog.Description>
            {data.event.name} · Die Abrechnung umfasst das gesamte Event,
            unabhängig von den aktiven Filtern.
          </Dialog.Description>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              download();
            }}
          >
            <label>
              Inhalt
              <select
                disabled={!!progress}
                value={mode}
                onChange={(e) => {
                  setMode(e.target.value);
                  setError("");
                }}
              >
                <option value="summary">Nur Ergebnis und Summen</option>
                <option value="entries">Mit allen Buchungen</option>
                <option value="files">
                  Mit allen Buchungen und Belegen ({count})
                </option>
              </select>
            </label>
            <small>
              {mode === "files"
                ? "Belege können persönliche Daten und Bankverbindungen enthalten. Bitte vor der Weitergabe prüfen."
                : "Interne Notizen und Belegdateien bleiben privat."}
            </small>
            {error && <p role="alert">{error}</p>}
            <button disabled={!!progress} aria-live="polite">
              <FileDown />
              {progress || "PDF herunterladen"}
            </button>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
