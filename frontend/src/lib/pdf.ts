import { extractText, getDocumentProxy } from "unpdf";

export type PdfPage = { page: number; text: string };

export async function extractPdfPages(data: Uint8Array): Promise<PdfPage[]> {
  const pdf = await getDocumentProxy(data);
  const { text } = await extractText(pdf, { mergePages: false });
  const pages = Array.isArray(text) ? text : [text];

  return pages
    .map((raw, index) => ({
      page: index + 1,
      text: (raw || "").replace(/\s+/g, " ").trim(),
    }))
    .filter((item) => item.text.length > 0);
}
