import { t } from "@/lib/i18n/core";
import { assertOnline } from "@/lib/offline/OfflineError";
import { API_BASE_URL, api } from "./client";

/**
 * Generic image/file upload against the bucket module's single-shot endpoint
 * (`POST /api/v1/bucket/uploads`, multipart) exposed by the bucket module
 * (mounted from backbone-bucket's `upload_router`). Mirrors the mobile app:
 *
 *  - `owner_id` is derived from the JWT server-side, never sent.
 *  - the response returns a `storage_key` (relative); we STORE that key.
 *  - display resolves it to `${API_BASE}/cdn/<key>` and loads it WITH the bearer
 *    token (the serving route is authz-gated) — see {@link assetUrl} / AuthedImage.
 *
 * The target `bucket_id` is resolved once: `VITE_BUCKET_ID` if set, else the first
 * shared/system bucket from the bucket list. If none can be resolved the upload
 * throws and the field gracefully falls back to a URL text box.
 */

let cachedBucketId: string | null = null;

// biome-ignore lint/suspicious/noExplicitAny: heterogeneous list envelope from the raw api client
function sharedBucketId(body: any): string | undefined {
  const rows = Array.isArray(body) ? body : (body?.data ?? body?.items ?? []);
  if (!Array.isArray(rows)) return undefined;
  // ONLY a shared/system bucket is a safe generic upload target. We deliberately do
  // NOT fall back to an arbitrary rows[0] (which could be a private/user bucket the
  // admin can't read back, or leak a private file into a public one). Deployments
  // with a non-standard layout should pin VITE_BUCKET_ID instead.
  const shared = rows.find((b) => ["shared", "system"].includes(b?.bucketType ?? b?.bucket_type));
  return shared?.id;
}

async function resolveBucketId(): Promise<string> {
  if (cachedBucketId) return cachedBucketId;
  const env = import.meta.env.VITE_BUCKET_ID as string | undefined;
  if (env) {
    cachedBucketId = env;
    return env;
  }
  // Backbone modules mount under /api/v1/{module}; the bucket collection is
  // `buckets` (see generated BaseCrudApiClient.basePath).
  const body = await api.get("api/v1/bucket/buckets", { searchParams: { limit: "20" } }).json();
  const id = sharedBucketId(body);
  if (!id) throw new Error(t("errors.upload.noBucket"));
  cachedBucketId = id;
  return id;
}

/** Upload a file and return its stored relative key (to save in a `*_url` field). */
export async function uploadImage(file: File): Promise<string> {
  // A write like any other: refused with a sentence while offline, not left to time out.
  assertOnline();
  const bucketId = await resolveBucketId();
  const safeName = file.name.replace(/[^\w.-]/g, "_") || "upload";
  const path = `images/${crypto.randomUUID()}-${safeName}`;

  const form = new FormData();
  form.append("bucket_id", bucketId);
  form.append("path", path);
  form.append("file", file, file.name);

  const res = await api
    .post("api/v1/bucket/uploads", { body: form, timeout: 60_000 })
    .json<{ storage_key?: string; storageKey?: string }>();
  const key = res.storage_key ?? res.storageKey;
  if (!key) throw new Error(t("errors.upload.noKey"));
  return key;
}

/** A stored file: its record id (what a document field references) and its key. */
export interface StoredFile {
  id: string;
  storageKey: string;
}

/**
 * Upload a document (a receipt, a sick note) and return the file RECORD — not
 * just the key. Fields such as a claim's `receipt_file_id` reference the file
 * record by id; the storage key alone is only enough to display an image.
 */
export async function uploadFile(file: File, folder = "documents"): Promise<StoredFile> {
  // A write like any other: refused with a sentence while offline, not left to time out.
  assertOnline();
  const bucketId = await resolveBucketId();
  const safeName = file.name.replace(/[^\w.-]/g, "_") || "upload";
  const form = new FormData();
  form.append("bucket_id", bucketId);
  form.append("path", `${folder}/${crypto.randomUUID()}-${safeName}`);
  form.append("file", file, file.name);
  const res = await api.post("api/v1/bucket/uploads", { body: form, timeout: 60_000 }).json<{
    id?: string;
    storage_key?: string;
    storageKey?: string;
    data?: { id?: string; storage_key?: string; storageKey?: string };
  }>();
  const body = res.data ?? res;
  const id = body.id;
  const storageKey = body.storage_key ?? body.storageKey;
  if (!id) throw new Error(t("errors.upload.noId"));
  return { id: String(id), storageKey: storageKey ?? "" };
}

const cdnBase = `${API_BASE_URL.replace(/\/$/, "")}/cdn/`;

/** Resolve a stored value (relative key or absolute URL) to a loadable src. */
export function assetUrl(value?: string | null): string | null {
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return value; // already absolute (external or presigned)
  const key = value.replace(/^\/+/, "").replace(/^cdn\//, "");
  return `${cdnBase}${key}`;
}

/** Whether a resolved url points at our auth-gated `/cdn/` serving route. */
export function isCdnAsset(resolved: string): boolean {
  return resolved.startsWith(cdnBase);
}
