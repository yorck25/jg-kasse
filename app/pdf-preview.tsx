"use client";
import * as Dialog from "@radix-ui/react-dialog";
import { Download, FileText, Minus, Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type {
  PDFDocumentLoadingTask,
  PDFDocumentProxy,
  RenderTask,
} from "pdfjs-dist";

export default function PdfPreview({
  title,
  url,
}: {
  title: string;
  url: string;
}) {
  return (
    <Dialog.Root>
      <Dialog.Trigger className="plain">
        <FileText />
        PDF ansehen
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content className="dialog pdf" aria-describedby={undefined}>
          <Dialog.Title>{title}</Dialog.Title>
          <Dialog.Close className="plain close" aria-label="Schließen">
            <X />
          </Dialog.Close>
          <Viewer url={url} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Viewer({ url }: { url: string }) {
  const [pdf, setPdf] = useState<PDFDocumentProxy>();
  const [zoom, setZoom] = useState(1);
  const [error, setError] = useState(false);
  const scrollArea = useRef<HTMLDivElement>(null);
  function changeZoom(next: number) {
    const area = scrollArea.current;
    if (area) {
      const center =
        (area.scrollTop + area.clientHeight / 2) / area.scrollHeight;
      requestAnimationFrame(() => {
        area.scrollTop = center * area.scrollHeight - area.clientHeight / 2;
      });
    }
    setZoom(next);
  }
  useEffect(() => {
    let active = true;
    let task: PDFDocumentLoadingTask | undefined;
    async function load() {
      const lib = await import("pdfjs-dist");
      if (!active) return;
      lib.GlobalWorkerOptions.workerSrc = new URL(
        "pdfjs-dist/build/pdf.worker.min.mjs",
        import.meta.url,
      ).toString();
      task = lib.getDocument({ url, useSystemFonts: true });
      const doc = await task.promise;
      if (active) setPdf(doc);
    }
    load().catch(() => {
      if (active) setError(true);
    });
    return () => {
      active = false;
      void task?.destroy();
    };
  }, [url]);
  return (
    <>
      <div className="pdf-tools">
        {pdf && !error && (
          <>
            <button
              className="plain"
              aria-label="Verkleinern"
              disabled={zoom <= 0.5}
              onClick={() => changeZoom(zoom - 0.25)}
            >
              <Minus />
            </button>
            <button
              className="plain"
              aria-label="Vergrößern"
              disabled={zoom >= 3}
              onClick={() => changeZoom(zoom + 0.25)}
            >
              <Plus />
            </button>
          </>
        )}
        <a href={url} download>
          <Download />
          Herunterladen
        </a>
      </div>
      <div
        className="pdf-sheet"
        ref={scrollArea}
        tabIndex={0}
        aria-label="PDF-Seiten"
      >
        {error ? (
          <p role="alert">
            Vorschau nicht verfügbar. Du kannst die PDF herunterladen.
          </p>
        ) : pdf ? (
          Array.from({ length: pdf.numPages }, (_, index) => (
            <PdfPage key={index} pdf={pdf} page={index + 1} zoom={zoom} />
          ))
        ) : (
          <p role="status">PDF wird geladen …</p>
        )}
      </div>
    </>
  );
}

function PdfPage({
  pdf,
  page,
  zoom,
}: {
  pdf: PDFDocumentProxy;
  page: number;
  zoom: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [nearby, setNearby] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    const target = canvas.current;
    if (!target) return;
    const observer = new IntersectionObserver(
      ([entry]) => setNearby(entry.isIntersecting),
      { root: target.parentElement, rootMargin: "600px 0px" },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const target = canvas.current;
    if (!nearby || !target) return;
    let active = true;
    let render: RenderTask | undefined;
    target.style.visibility = "hidden";

    pdf
      .getPage(page)
      .then(async (sheet) => {
        if (!active) return;
        const size = sheet.getViewport({ scale: 1 });
        target.style.aspectRatio = String(size.width / size.height);
        const scale = Math.min(
          (target.clientWidth * Math.min(2, window.devicePixelRatio)) /
            size.width,
          4096 / Math.max(size.width, size.height),
        );
        const viewport = sheet.getViewport({ scale });
        target.width = Math.ceil(viewport.width);
        target.height = Math.ceil(viewport.height);
        render = sheet.render({ canvas: target, viewport });
        await render.promise;
        if (active) target.style.visibility = "visible";
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
      render?.cancel();
      target.width = target.height = 0;
    };
  }, [pdf, page, zoom, nearby]);

  return error ? (
    <p role="alert">Seite {page} konnte nicht geladen werden.</p>
  ) : (
    <canvas
      ref={canvas}
      aria-label={"PDF-Seite " + page}
      style={{ width: zoom * 100 + "%" }}
    />
  );
}
