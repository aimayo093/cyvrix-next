import "server-only";
import { createClient } from "@supabase/supabase-js";

/**
 * The private bucket for company and tender documents (D5).
 *
 * The bucket has no storage policies, so only this server's service role can
 * read or write it. People get a five-minute signed link after the admin check.
 */
export const COMPANY_DOCUMENTS_BUCKET = "company-documents";
/** Engineer CVs and certificates (docs/field-services). Private in the same way, kept apart from company files. */
export const ENGINEER_DOCUMENTS_BUCKET = "engineer-documents";
/** Photos of field service work. Private in the same way. */
export const JOB_PHOTOS_BUCKET = "job-photos";
/** Receipts for costs engineers claim back. Private in the same way. */
export const EXPENSE_RECEIPTS_BUCKET = "expense-receipts";
export type PrivateBucket = typeof COMPANY_DOCUMENTS_BUCKET | typeof ENGINEER_DOCUMENTS_BUCKET | typeof JOB_PHOTOS_BUCKET | typeof EXPENSE_RECEIPTS_BUCKET;
export const SIGNED_URL_SECONDS = 300;

function serviceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Whether file storage is set up at all. It says nothing about whether it is working. */
export const storageConfigured = () => Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);

export async function storeDocument(
  path: string,
  buffer: Buffer,
  contentType: string,
  bucket: PrivateBucket = COMPANY_DOCUMENTS_BUCKET
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const client = serviceClient();
  if (!client) return { ok: false, reason: "Document storage is not configured." };
  const { error } = await client.storage
    .from(bucket)
    .upload(path, buffer, { contentType, upsert: false });
  if (error) {
    console.error("[procurement] document upload failed", error.name);
    return { ok: false, reason: "The file could not be stored. Nothing was saved." };
  }
  return { ok: true };
}

/** Removes a stored file whose record could not be saved. True when it is gone. */
export async function removeDocument(path: string, bucket: PrivateBucket = COMPANY_DOCUMENTS_BUCKET): Promise<boolean> {
  const client = serviceClient();
  if (!client) return false;
  const { error } = await client.storage.from(bucket).remove([path]);
  if (error) {
    console.error("[procurement] document clean-up failed", error.name);
    return false;
  }
  return true;
}

/** The file itself, for a page that shows it without handing out a link. Null when it cannot be read. */
export async function readDocument(path: string, bucket: PrivateBucket): Promise<Blob | null> {
  const client = serviceClient();
  if (!client) return null;
  const { data, error } = await client.storage.from(bucket).download(path);
  if (error || !data) {
    console.error("[procurement] document read failed", error?.name ?? "no data");
    return null;
  }
  return data;
}

export async function signedDocumentUrl(path: string, downloadName: string, bucket: PrivateBucket = COMPANY_DOCUMENTS_BUCKET): Promise<string | null> {
  const client = serviceClient();
  if (!client) return null;
  const { data, error } = await client.storage
    .from(bucket)
    .createSignedUrl(path, SIGNED_URL_SECONDS, { download: downloadName });
  if (error || !data?.signedUrl) {
    console.error("[procurement] signed URL failed", error?.name ?? "no url");
    return null;
  }
  return data.signedUrl;
}
