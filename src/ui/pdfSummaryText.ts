import type { PDFDocumentLoadingTask } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { MAX_SUMMARY_MATERIAL_CHARS } from '../../shared/summaryMaterials';

export const MAX_REFERENCE_PDF_BYTES = 8 * 1024 * 1024;
const MAX_REFERENCE_PAGES = 4;

export async function readPdfSummaryText(
  file: File,
  signal: AbortSignal,
): Promise<{ text: string; partial: boolean }> {
  if (!file.size || file.size > MAX_REFERENCE_PDF_BYTES) throw new Error('unsupported file size');
  const { getDocument, GlobalWorkerOptions } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  GlobalWorkerOptions.workerSrc = workerUrl;
  let task: PDFDocumentLoadingTask | undefined;
  const active = AbortSignal.any([signal, AbortSignal.timeout(10_000)]);
  let destroying: Promise<void> | undefined;
  const cancel = () => { destroying ??= task?.destroy().catch(() => undefined); };
  active.addEventListener('abort', cancel, { once: true });
  try {
    const data = new Uint8Array(await file.arrayBuffer());
    active.throwIfAborted();
    task = getDocument({ data, stopAtErrors: true, disableFontFace: true, useWorkerFetch: false, enableXfa: false });
    const pdf = await task.promise;
    let output = '';
    let partial = pdf.numPages > MAX_REFERENCE_PAGES;
    for (let number = 1; number <= Math.min(pdf.numPages, MAX_REFERENCE_PAGES); number += 1) {
      active.throwIfAborted();
      const page = await pdf.getPage(number);
      try {
        const content = await page.getTextContent();
        for (const item of content.items) {
          if (!('str' in item)) continue;
          // PDF extractors can surface control bytes; preserve only meaningful whitespace.
          // eslint-disable-next-line no-control-regex
          output += item.str.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '') + (item.hasEOL ? '\n' : ' ');
          if (output.length > MAX_SUMMARY_MATERIAL_CHARS) {
            partial = true;
            break;
          }
        }
      } finally {
        page.cleanup();
      }
      if (partial && output.length > MAX_SUMMARY_MATERIAL_CHARS) break;
    }
    const text = output.slice(0, MAX_SUMMARY_MATERIAL_CHARS).replace(/[\uD800-\uDBFF]$/, '').trim();
    return { text, partial };
  } finally {
    active.removeEventListener('abort', cancel);
    cancel();
    await destroying;
  }
}
