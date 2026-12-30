"use client";
import { useEffect, useState, useRef, useCallback } from "react";
import {
  MessageSquare,
  RefreshCw,
  Send,
  Trash2,
  Check,
  Undo2,
} from "lucide-react";
import { roles, type User } from "./model";

type Note = {
  id: string;
  author_id: number | null;
  author: string;
  created: number;
  body: string;
  done: number;
};
const timestamp = new Intl.DateTimeFormat("de-DE", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "Europe/Berlin",
});

export default function EventNotes({
  url,
  user,
  locked,
}: {
  url: string;
  user: User;
  locked: boolean;
}) {
  const [notes, setNotes] = useState<Note[]>([]);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [closed, setClosed] = useState(locked);
  const [expanded, setExpanded] = useState(false);
  const pending = useRef(false);
  const request = useCallback(
    async (fields?: Record<string, string>) => {
      if (pending.current) return;
      pending.current = true;
      setError("");
      setBusy(true);
      try {
        const res = await fetch(
          url,
          fields
            ? {
                method: "POST",
                headers: { "x-jg": "1" },
                body: new URLSearchParams(fields),
              }
            : { cache: "no-store" },
        );
        const data = await res.json();
        if (!res.ok || !Array.isArray(data.notes)) {
          setError(data.error || "Notizen nicht verfügbar.");
          return;
        }
        setNotes(data.notes);
        setClosed(data.locked);
        if (fields?.action === "note") setText("");
      } catch {
        setError("Verbindung fehlgeschlagen. Bitte die Notizen aktualisieren.");
      } finally {
        pending.current = false;
        setBusy(false);
      }
    },
    [url],
  );
  useEffect(() => {
    const refresh = () => {
      void request();
    };
    const timer = window.setTimeout(refresh, 0);
    window.addEventListener("focus", refresh);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [request]);
  const canWrite = !closed && !locked;
  return (
    <article className="event-notes">
      <div className="note-heading">
        <MessageSquare />
        <h2>Notizen {notes.length > 0 && "(" + notes.length + ")"}</h2>
        <button
          className="plain"
          aria-label="Notizen aktualisieren"
          disabled={busy}
          onClick={() => request()}
        >
          <RefreshCw />
        </button>
      </div>
      {canWrite && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) void request({ action: "note", body: text });
          }}
        >
          <textarea
            required
            maxLength={2000}
            aria-label="Neue Notiz"
            rows={2}
            placeholder="Hinweis schreiben, z. B. DGH-Rechnung fehlt noch"
            value={text}
            readOnly={busy}
            onChange={(e) => setText(e.target.value)}
          />
          <button disabled={busy || !text.trim()} aria-label="Notiz senden">
            <Send />
          </button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
      <div aria-live="polite">
        {(expanded ? notes : notes.slice(0, 3)).map((n) => (
          <div className="note" key={n.id}>
            <div className="note-meta">
              <b>{n.author}</b>
              <small>{timestamp.format(n.created)}</small>
            </div>
            <p>{n.body}</p>
            <div className="note-buttons">
              {canWrite ? (
                <>
                  <button
                    disabled={busy}
                    className="plain"
                    onClick={() =>
                      request({
                        action: "resolve",
                        note: n.id,
                        done: n.done ? "0" : "1",
                      })
                    }
                  >
                    {n.done ? (
                      <>
                        <Undo2 />
                        Wieder öffnen
                      </>
                    ) : (
                      <>
                        <Check />
                        Als erledigt markieren
                      </>
                    )}
                  </button>
                  {(user.role === roles[0] || user.id === n.author_id) && (
                    <button
                      disabled={busy}
                      className="plain"
                      aria-label="Notiz löschen"
                      onClick={() =>
                        confirm("Notiz dauerhaft löschen?") &&
                        request({ action: "removeNote", note: n.id })
                      }
                    >
                      <Trash2 />
                    </button>
                  )}
                </>
              ) : null}
              {!!n.done && <small>Erledigt</small>}
            </div>
          </div>
        ))}
      </div>
      {notes.length > 3 && (
        <button className="link" onClick={() => setExpanded(!expanded)}>
          {expanded ? "Weniger anzeigen" : "Alle Notizen anzeigen"}
        </button>
      )}
      {!canWrite && !notes.length && !busy && !error && (
        <small>Keine Notizen vorhanden.</small>
      )}
    </article>
  );
}
