import { notifications } from "@mantine/notifications";
import { type QueryClient, useMutation, useQueryClient } from "@tanstack/react-query";
import { type ApiError, api, toApiError } from "@/lib/api/client";
import { t } from "@/lib/i18n/core";
import { assertOnline } from "@/lib/offline/OfflineError";
import { settleRow } from "./settling";

/**
 * One call to a module's business verb.
 *
 * The lifecycle carriers refuse generic writes by design: each move is a
 * transition the module guards as a whole (a hire creates the employee, a
 * posted run writes its journal, an approved leave draws its balance). So a
 * move is a POST to the module's own verb route, and this is the single place
 * that makes one, for the desk screens and for a record's actions alike:
 * offline guard, the server's refusal said in its own words, and the lists
 * that read the record made stale.
 *
 * `path` is the full `api/v1/<module mount>/<verb route>`; `body` keeps the
 * casing the verb's DTO speaks — some rename to camelCase, some do not.
 */
export interface VerbCall {
  path: string;
  /** POST for a verb; PUT where a module mounts its verb as one (an
   *  attendee's answer); PATCH only for the rare plain column a module leaves
   *  generic; DELETE for a verb route that revokes (a kiosk PIN). */
  method?: "post" | "put" | "patch" | "delete";
  body?: Record<string, unknown>;
  /** Sent beside the body (an `Idempotency-Key`). */
  headers?: Record<string, string>;
  /** Told when the answer is the service's kept one for an `Idempotency-Key` it had already carried out. */
  onReplayed?: () => void;
  /** Overrides the hook's success line for this one call. */
  said?: string;
  /** The caller says the outcome itself (a dialog that shows it in place), so
   *  neither the success line nor the refusal is raised as a notice. */
  quiet?: boolean;
  /** Further query-key roots this one call makes stale, beyond the hook's own
   *  (a verb that also writes another resource, such as an applied change
   *  request rewriting the employee it names). */
  touches?: readonly string[];
  /**
   * The state this call implies for one row, for a server that finishes the work after it
   * answers (a queued listener updates the row later). It is shown at once and the list is
   * read again, with growing gaps, until the server agrees (`settleRow`, `crud/settling.ts`),
   * so a row never shows its old buttons again while the command is still being carried out.
   */
  settles?: { resource: string; id: unknown; patch: Record<string, unknown> };
}

/**
 * The pipeline every business write shares, whatever builds its request.
 *
 * Offline guard first; the transport's error mapped to an `ApiError` (so a
 * form can read `fieldErrors` off it); on success, the lists the write touched
 * made stale and the outcome said; on a refusal, those lists re-read too when
 * the server answered at all — a service can commit a row and then fail a
 * later step, and the screen should show what the server now holds — and the
 * refusal said in the server's own words.
 *
 * `useVerbCall` is this with a plain POST/PATCH/DELETE; the self-service verbs,
 * the week save, approval verdicts and a pipeline's card moves compose it with
 * their own request, so none of them re-states the pipeline.
 */
export function useVerbMutation<A, R = unknown>(opts: {
  run: (args: A) => Promise<R>;
  /** Query-key roots (resource names) the write makes stale — or, per call, from its args. */
  touches: readonly string[] | ((args: A) => readonly string[]);
  /** Success line: fixed, or from the args and the answer; none says nothing. */
  said?: string | ((args: A, result: R) => string | undefined);
  /** Heading of the refusal notice. */
  refused?: string;
  /** Message when the refusal carried no words of its own. */
  fallback?: string;
  /** For this call, raise no notice: the caller shows the outcome itself. */
  quiet?: (args: A) => boolean;
  /** After the lists are read again and before the outcome is said. */
  after?: (args: A, result: R, client: QueryClient) => void;
}) {
  const qc = useQueryClient();
  const touched = (args: A) =>
    typeof opts.touches === "function" ? opts.touches(args) : opts.touches;
  const invalidate = (args: A) =>
    Promise.all(touched(args).map((k) => qc.invalidateQueries({ queryKey: [k] })));
  return useMutation<R, ApiError, A>({
    // Run even offline, so the guard below rejects with a sentence instead of
    // the default of pausing silently — an endless spinner on the button.
    networkMode: "always",
    mutationFn: async (args) => {
      assertOnline();
      try {
        return await opts.run(args);
      } catch (err) {
        throw toApiError(err);
      }
    },
    onSuccess: async (result, args) => {
      await invalidate(args);
      opts.after?.(args, result, qc);
      if (opts.quiet?.(args)) return;
      const said = typeof opts.said === "function" ? opts.said(args, result) : opts.said;
      if (said) notifications.show({ message: said });
    },
    onError: (err, args) => {
      if ((err.status ?? 0) > 0) void invalidate(args);
      if (opts.quiet?.(args)) return;
      notifications.show({
        color: "red",
        title: opts.refused ?? t("actions.verb.refused"),
        message: err.message || opts.fallback || t("actions.verb.refusedBody"),
      });
    },
  });
}

/**
 * A verb body as `multipart/form-data`, for a call that carries a file (a payment's proof, a receipt).
 * Booleans go as `1` and `0` (what a Laravel `boolean` rule accepts), a list as `key[]` entries and an
 * object as JSON; a blank is left out.
 */
export function toFormData(body: Record<string, unknown>): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries(body)) {
    if (value == null || value === "") continue;
    if (value instanceof File) form.append(key, value);
    else if (typeof value === "boolean") form.append(key, value ? "1" : "0");
    else if (Array.isArray(value)) for (const item of value) form.append(`${key}[]`, String(item));
    else if (typeof value === "object") form.append(key, JSON.stringify(value));
    else form.append(key, String(value));
  }
  return form;
}

const carriesFile = (body: Record<string, unknown>) =>
  Object.values(body).some((value) => value instanceof File);

/** Send one verb call and read its answer (`null` for an empty body). The transport only; no notices, no refresh. */
export async function sendVerb(call: VerbCall): Promise<unknown> {
  const send = { post: api.post, put: api.put, patch: api.patch, delete: api.delete }[
    call.method ?? "post"
  ];
  const { body } = call;
  const payload = body
    ? carriesFile(body)
      ? { body: toFormData(body) }
      : { json: body }
    : undefined;
  const res = await send(call.path, call.headers ? { ...payload, headers: call.headers } : payload);
  if (res.headers?.get("Idempotent-Replayed") === "true") call.onReplayed?.();
  const text = await res.text();
  return text ? (JSON.parse(text) as unknown) : null;
}

export function useVerbCall(opts: {
  /** Query-key roots (resource names) the verb makes stale. */
  touches: readonly string[];
  /** Default success line, in the words of the thing. */
  said?: string;
  /** Heading of the refusal notice. */
  refused?: string;
}) {
  return useVerbMutation<VerbCall>({
    run: sendVerb,
    touches: (call) => [...opts.touches, ...(call.touches ?? [])],
    said: (call) => call.said ?? opts.said,
    refused: opts.refused,
    quiet: (call) => call.quiet === true,
    after: (call, _result, client) => {
      if (call.settles) {
        settleRow(client, [call.settles.resource], call.settles.id, call.settles.patch);
      }
    },
  });
}
