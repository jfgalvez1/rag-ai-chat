"use client";

import { useEffect, useRef, useState } from "react";

type Pdfjs = typeof import("pdfjs-dist");
type PdfDocument = Awaited<ReturnType<Pdfjs["getDocument"]>["promise"]>;
type RenderTask = { cancel: () => void; promise: Promise<void> };

const pdfCache = new Map<string, ArrayBuffer>();

export function clearPdfCache(source?: string) {
  if (source) pdfCache.delete(source);
  else pdfCache.clear();
}

export function PdfPageView({
  source,
  page,
  onNumPages,
  onMissing,
  onError,
}: {
  source: string;
  page: number;
  onNumPages?: (count: number) => void;
  onMissing?: () => void;
  onError?: (message: string) => void;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  const [painting, setPainting] = useState(true);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;

    const update = () => setWidth(el.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!width) return;

    let cancelled = false;
    let renderTask: RenderTask | null = null;
    let doc: PdfDocument | null = null;

    async function render() {
      setPainting(true);
      const pdfjs = await import("pdfjs-dist");
      pdfjs.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`;

      let bytes = pdfCache.get(source);
      if (!bytes) {
        const res = await fetch(
          `/api/documents/pdf?source=${encodeURIComponent(source)}`,
        );
        if (res.status === 404) {
          if (!cancelled) onMissing?.();
          return;
        }
        if (!res.ok) {
          throw new Error("Could not load the original PDF.");
        }
        bytes = await res.arrayBuffer();
        pdfCache.set(source, bytes);
      }

      const loadingTask = pdfjs.getDocument({ data: bytes.slice(0) });
      doc = await loadingTask.promise;
      if (cancelled) return;

      onNumPages?.(doc.numPages);
      const pageNumber = Math.min(Math.max(page, 1), doc.numPages);
      const pdfPage = await doc.getPage(pageNumber);
      if (cancelled) return;

      const base = pdfPage.getViewport({ scale: 1 });
      const fitScale = Math.max(0.4, (width - 32) / base.width);
      const viewport = pdfPage.getViewport({ scale: fitScale });
      const canvas = canvasRef.current;
      const context = canvas?.getContext("2d");
      if (!canvas || !context || cancelled) return;

      const outputScale = window.devicePixelRatio || 1;
      canvas.width = Math.floor(viewport.width * outputScale);
      canvas.height = Math.floor(viewport.height * outputScale);
      canvas.style.width = `${Math.floor(viewport.width)}px`;
      canvas.style.height = `${Math.floor(viewport.height)}px`;
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.clearRect(0, 0, canvas.width, canvas.height);

      renderTask = pdfPage.render({
        canvasContext: context,
        viewport,
        transform:
          outputScale === 1 ? undefined : [outputScale, 0, 0, outputScale, 0, 0],
      }) as RenderTask;
      await renderTask.promise;
      if (!cancelled) setPainting(false);
    }

    render().catch((err: unknown) => {
      if (cancelled) return;
      setPainting(false);
      onError?.(err instanceof Error ? err.message : "Could not render PDF");
    });

    return () => {
      cancelled = true;
      try {
        renderTask?.cancel();
      } catch {
        /* already cancelled */
      }
      void doc?.destroy();
    };
  }, [source, page, width, onNumPages, onMissing, onError]);

  return (
    <div ref={stageRef} className="pdf-stage">
      {painting && <p className="viewer-empty pdf-status">Rendering PDF page…</p>}
      <canvas ref={canvasRef} className="pdf-page" />
    </div>
  );
}
