"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { attachPdf, getDocumentPage, type DocumentPageView } from "@/lib/api";
import { clearPdfCache, PdfPageView } from "@/components/PdfPageView";

export type ViewerTarget = {
  source: string;
  page: number;
  snippet?: string;
};

export function DocumentViewer({
  target,
  onClose,
  canAttach = false,
}: {
  target: ViewerTarget;
  onClose: () => void;
  canAttach?: boolean;
}) {
  const [page, setPage] = useState(target.page);
  const [view, setView] = useState<DocumentPageView | null>(null);
  const [pdfPages, setPdfPages] = useState<number | null>(null);
  const [pdfMissing, setPdfMissing] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [pdfKey, setPdfKey] = useState(0);
  const [attaching, setAttaching] = useState(false);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setPage(target.page);
    setPdfMissing(false);
    setPdfError(null);
    setAttachError(null);
    setPdfPages(null);
  }, [target.source, target.page]);

  useEffect(() => {
    let cancelled = false;
    setError(null);

    getDocumentPage(target.source, page)
      .then((next) => {
        if (!cancelled) setView(next);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setView(null);
          setError(err instanceof Error ? err.message : "Could not open document");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [target.source, page]);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const pages = pdfPages ?? view?.pages ?? null;

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft") setPage((p) => Math.max(1, p - 1));
      if (e.key === "ArrowRight") {
        setPage((p) => Math.min(pages ?? p + 1, p + 1));
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, pages]);

  const onNumPages = useCallback((count: number) => {
    setPdfPages(count);
  }, []);
  const onMissing = useCallback(() => {
    setPdfMissing(true);
  }, []);
  const onPdfError = useCallback((message: string) => {
    setPdfError(message);
  }, []);

  async function onPickFile(file: File | null) {
    if (!file) return;
    setAttaching(true);
    setAttachError(null);
    try {
      await attachPdf(target.source, file);
      clearPdfCache(target.source);
      setPdfMissing(false);
      setPdfError(null);
      setPdfKey((k) => k + 1);
    } catch (err) {
      setAttachError(err instanceof Error ? err.message : "Could not open that PDF");
    } finally {
      setAttaching(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  const citedHere = page === target.page ? target.snippet : undefined;
  const showPdf = !pdfMissing && !pdfError;
  const canDownload = showPdf && pdfPages != null;
  const downloadHref = `/api/documents/pdf?source=${encodeURIComponent(target.source)}&download=1`;

  return (
    <div className="viewer-backdrop" onClick={onClose} role="presentation">
      <div
        className="viewer-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="viewer-title"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="viewer-head">
          <div>
            <h2 id="viewer-title">{target.source}</h2>
            <p className="viewer-meta">
              Page {page}
              {pages != null ? ` of ${pages}` : ""}
            </p>
          </div>
          <div className="viewer-nav">
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1}
            >
              Previous
            </button>
            <button
              type="button"
              onClick={() => setPage((p) => Math.min(pages ?? p + 1, p + 1))}
              disabled={pages != null && page >= pages}
            >
              Next
            </button>
            {canDownload ? (
              <a
                className="viewer-download"
                href={downloadHref}
                download={target.source}
              >
                Download
              </a>
            ) : (
              <button type="button" disabled>
                Download
              </button>
            )}
            <button type="button" className="viewer-close" onClick={onClose}>
              Close
            </button>
          </div>
        </header>

        <div className="viewer-body">
          {error && <p className="error viewer-empty">{error}</p>}
          {!error && showPdf && (
            <PdfPageView
              key={`${target.source}-${pdfKey}`}
              source={target.source}
              page={page}
              onNumPages={onNumPages}
              onMissing={onMissing}
              onError={onPdfError}
            />
          )}
          {!error && !showPdf && (
            <div className="viewer-missing">
              <p className="viewer-missing-title">Original PDF is not saved yet</p>
              <p>
                This manual was indexed as text only, so the formatted page
                cannot be shown.
                {canAttach
                  ? " Choose the original file once — it will open here with tables, colors, and layout."
                  : " An administrator can attach the original PDF so the formatted page can be shown."}
              </p>
              {canAttach && (
                <>
                  <input
                    ref={fileRef}
                    type="file"
                    accept=".pdf,application/pdf"
                    className="file-input"
                    disabled={attaching}
                    onChange={(e) => onPickFile(e.target.files?.[0] ?? null)}
                  />
                  <button
                    type="button"
                    className="viewer-pick"
                    disabled={attaching}
                    onClick={() => fileRef.current?.click()}
                  >
                    {attaching ? "Saving…" : "Choose original PDF"}
                  </button>
                </>
              )}
              {attachError && <p className="error">{attachError}</p>}
              {pdfError && !attachError && <p className="error">{pdfError}</p>}
            </div>
          )}
        </div>

        {citedHere && (
          <aside className="viewer-cite">
            <p className="sources-label">Cited excerpt</p>
            <p>{citedHere}</p>
          </aside>
        )}
      </div>
    </div>
  );
}
