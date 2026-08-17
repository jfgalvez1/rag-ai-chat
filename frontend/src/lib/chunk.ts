const SEPARATORS = ["\n\n", "\n", ". ", " ", ""];

export function splitText(
  text: string,
  chunkSize = 800,
  chunkOverlap = 150,
): string[] {
  const cleaned = text.replace(/\r\n/g, "\n").trim();
  if (!cleaned) return [];
  return splitRecursive(cleaned, chunkSize, chunkOverlap, SEPARATORS);
}

function splitRecursive(
  text: string,
  chunkSize: number,
  chunkOverlap: number,
  separators: string[],
): string[] {
  if (text.length <= chunkSize) return [text];

  const [separator, ...rest] = separators;
  const parts =
    separator === ""
      ? Array.from(text)
      : text.split(separator).filter((part) => part.length > 0);

  const merged: string[] = [];
  let current = "";
  const joiner = separator === "" ? "" : separator;

  for (const part of parts) {
    const next = current ? current + joiner + part : part;
    if (next.length <= chunkSize) {
      current = next;
      continue;
    }
    if (current) merged.push(current);
    if (part.length > chunkSize && rest.length) {
      merged.push(...splitRecursive(part, chunkSize, chunkOverlap, rest));
      current = "";
    } else {
      current = part;
    }
  }
  if (current) merged.push(current);

  return withOverlap(merged, chunkSize, chunkOverlap);
}

function withOverlap(
  pieces: string[],
  chunkSize: number,
  chunkOverlap: number,
): string[] {
  const chunks: string[] = [];
  let buf = "";

  for (const piece of pieces) {
    const next = buf ? `${buf}\n${piece}` : piece;
    if (next.length <= chunkSize) {
      buf = next;
      continue;
    }
    if (buf) chunks.push(buf);
    if (piece.length > chunkSize) {
      chunks.push(piece);
      buf = "";
    } else {
      buf = overlapTail(buf, chunkOverlap) + piece;
      if (buf.length > chunkSize) buf = piece;
    }
  }
  if (buf) chunks.push(buf);
  return chunks.map((c) => c.trim()).filter(Boolean);
}

function overlapTail(text: string, overlap: number): string {
  if (!text || overlap <= 0) return "";
  const tail = text.slice(-overlap);
  const cut = tail.search(/\s/);
  return cut === -1 ? tail : tail.slice(cut + 1);
}
