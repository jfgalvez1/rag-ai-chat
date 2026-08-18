import { promises as fs } from "fs";
import path from "path";
import { getSupabase } from "./supabase";

export const MANUALS_BUCKET = "manuals";

const LOCAL_DIR = path.join(process.cwd(), "data", "manuals");

export function pdfObjectPath(docId: string) {
  return `${docId}.pdf`;
}

function localFile(docId: string) {
  return path.join(LOCAL_DIR, pdfObjectPath(docId));
}

async function saveLocalPdf(docId: string, content: Buffer) {
  await fs.mkdir(LOCAL_DIR, { recursive: true });
  await fs.writeFile(localFile(docId), content);
}

async function readLocalPdf(docId: string): Promise<Buffer | null> {
  try {
    return await fs.readFile(localFile(docId));
  } catch {
    return null;
  }
}

async function localPdfExists(docId: string): Promise<boolean> {
  try {
    await fs.access(localFile(docId));
    return true;
  } catch {
    return false;
  }
}

export async function ensureManualsBucket() {
  const supabase = getSupabase();
  const { data } = await supabase.storage.getBucket(MANUALS_BUCKET);
  if (data) return;

  const { error } = await supabase.storage.createBucket(MANUALS_BUCKET, {
    public: false,
    fileSizeLimit: 50 * 1024 * 1024,
    allowedMimeTypes: ["application/pdf"],
  });
  if (error && !/already exists|duplicate/i.test(error.message)) {
    throw new Error(`Could not create manuals storage bucket: ${error.message}`);
  }
}

export async function uploadManualPdf(docId: string, content: Buffer) {
  try {
    await saveLocalPdf(docId, content);
  } catch (err) {
    const detail = err instanceof Error ? err.message : "disk write failed";
    throw new Error(`Could not save the original PDF: ${detail}`);
  }

  try {
    await ensureManualsBucket();
    const supabase = getSupabase();
    const { error } = await supabase.storage
      .from(MANUALS_BUCKET)
      .upload(pdfObjectPath(docId), content, {
        contentType: "application/pdf",
        upsert: true,
      });
    if (error) {
      console.error("Supabase PDF upload failed:", error.message);
    }
  } catch (err) {
    console.error(
      "Could not store original PDF in Supabase:",
      err instanceof Error ? err.message : err,
    );
  }
}

export async function deleteManualPdf(docId: string) {
  try {
    await fs.unlink(localFile(docId));
  } catch {
    /* missing is fine */
  }
  const supabase = getSupabase();
  await supabase.storage.from(MANUALS_BUCKET).remove([pdfObjectPath(docId)]);
}

export async function downloadManualPdf(
  docId: string,
): Promise<Uint8Array | null> {
  const local = await readLocalPdf(docId);
  if (local) return new Uint8Array(local);

  const supabase = getSupabase();
  const { data, error } = await supabase.storage
    .from(MANUALS_BUCKET)
    .download(pdfObjectPath(docId));
  if (error || !data) return null;
  return new Uint8Array(await data.arrayBuffer());
}

export async function manualPdfExists(docId: string): Promise<boolean> {
  if (await localPdfExists(docId)) return true;

  const supabase = getSupabase();
  const { data, error } = await supabase.storage.from(MANUALS_BUCKET).list("", {
    search: pdfObjectPath(docId),
    limit: 20,
  });
  if (error || !data?.length) return false;
  return data.some((file) => file.name === pdfObjectPath(docId));
}

export async function clearManualPdfs() {
  try {
    const files = await fs.readdir(LOCAL_DIR);
    await Promise.all(
      files
        .filter((name) => name.endsWith(".pdf"))
        .map((name) => fs.unlink(path.join(LOCAL_DIR, name))),
    );
  } catch {
    /* directory may not exist */
  }

  const supabase = getSupabase();
  const { data, error } = await supabase.storage.from(MANUALS_BUCKET).list("", {
    limit: 1000,
  });
  if (error || !data?.length) return;
  const names = data.map((file) => file.name).filter((name) => name.endsWith(".pdf"));
  if (names.length) {
    await supabase.storage.from(MANUALS_BUCKET).remove(names);
  }
}
