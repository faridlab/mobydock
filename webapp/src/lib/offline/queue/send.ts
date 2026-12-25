import { api, toApiError } from "@/lib/api/client";
import type { QueuedRequest, SendRequest } from "./types";

/** The body a queued request sends: multipart when it has a form, JSON otherwise. */
export function bodyOf(request: QueuedRequest): {
  json?: Record<string, unknown>;
  body?: FormData;
} {
  if (request.form) {
    const form = new FormData();
    for (const [name, value] of Object.entries(request.form)) form.append(name, value);
    return { body: form };
  }
  return request.json === undefined ? {} : { json: request.json };
}

const METHOD = { POST: "post", PUT: "put", PATCH: "patch", DELETE: "delete" } as const;

/**
 * Sends a queued request through the app's `api` client, so the sign-in, its refresh, the tenant and the language are
 * those of any other call. The move's key goes as `Idempotency-Key`; a service that makes moves idempotent by a field
 * of its own reads that field from the body the product built. Whatever fails is thrown as an `ApiError`.
 */
export const sendWithApi: SendRequest = async (request, { key }) => {
  try {
    await api[METHOD[request.method]](request.path, {
      headers: { "Idempotency-Key": key },
      ...bodyOf(request),
    });
  } catch (error) {
    throw toApiError(error);
  }
};
