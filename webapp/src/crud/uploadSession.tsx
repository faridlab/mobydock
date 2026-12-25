import { createContext, type ReactNode, useContext, useEffect, useMemo, useRef } from "react";
import { recordFiles } from "@/lib/api/adapters";
import type { RecordFile, RecordFileOwner, RecordFilesAdapter } from "@/lib/api/adapters/types";
import { api } from "@/lib/api/client";

/**
 * What a form's photo inputs need to know from the screen around them: whose files they are, and how the save
 * ended.
 *
 * A photo is uploaded the moment it is picked, so it is stored before the record is. Until the screen's save goes
 * through, every such upload is pending: when the save fails, or the person leaves without saving, the screen
 * removes them, so no file is left stored for a record that never was (or for a change that was never kept). A
 * screen that edits a record in place, where a field is saved as soon as it is left, has nothing to wait for: its
 * uploads are kept at once (`final`).
 *
 * Pending uploads are also written to the tab's session storage, so ones a reload left behind are removed the next
 * time a form opens in that tab. A closed tab takes its session storage with it: what it left pending stays stored,
 * as it does in an admin that keeps the same list (the service is the place to sweep files no record claims).
 */

export interface PendingUpload {
  file: RecordFile;
  owner: RecordFileOwner;
}

export interface UploadSession {
  /** The saved record the form edits; absent on a create form, whose inputs file under a key of their own. */
  recordId?: string;
  /** Uploads are kept as soon as they are made. */
  final: boolean;
  /** An input made an upload that waits on the save. */
  track(upload: PendingUpload): void;
  /** An input removed a pending upload itself. */
  forget(fileId: string): void;
  /** Called with the ids of pending uploads the session removed, so an input stops drawing them. */
  onDiscarded(listener: (fileIds: readonly string[]) => void): () => void;
}

const Context = createContext<UploadSession | null>(null);

/** The session of the form around an input, or none outside a screen that hosts one. */
export function useUploadSession(): UploadSession | null {
  return useContext(Context);
}

const STORAGE_KEY = "bb.pendingUploads";

function readStored(): PendingUpload[] {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? (parsed as PendingUpload[]) : [];
  } catch {
    return [];
  }
}

function writeStored(list: readonly PendingUpload[]): void {
  try {
    if (list.length) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    else sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage refused (a private window): a reload may then leave a file behind, nothing more.
  }
}

/** Forgets the list of pending uploads: the session that could remove them has ended. */
export function forgetPendingUploads(): void {
  writeStored([]);
}

// Every pending upload a mounted session holds, across the tab: what is in storage and not here was left behind.
const live = new Set<string>();

async function discard(adapter: RecordFilesAdapter | undefined, uploads: readonly PendingUpload[]) {
  if (!adapter || !uploads.length) return;
  await Promise.allSettled(uploads.map((u) => adapter.remove(api, u.file, u.owner)));
}

/** Removes what a reload left pending in this tab. */
export async function sweepLeftUploads(adapter: RecordFilesAdapter | undefined = recordFiles) {
  const left = readStored().filter((u) => !live.has(u.file.id));
  if (!left.length) return;
  writeStored(readStored().filter((u) => live.has(u.file.id)));
  await discard(adapter, left);
}

export interface UploadSessionHost {
  session: UploadSession;
  /** The save went through: what was pending is kept. */
  saved(): void;
  /** The save was refused: what was pending is removed. */
  failed(): Promise<void>;
}

/**
 * Hosts the session for one form. The screen calls `saved` or `failed` when its save settles; leaving the screen
 * any other way removes what is still pending.
 */
export function useUploadSessionHost(
  options: { recordId?: string; final?: boolean; adapter?: RecordFilesAdapter } = {},
): UploadSessionHost {
  const { recordId, final = false } = options;
  const adapter = options.adapter ?? recordFiles;
  const pending = useRef(new Map<string, PendingUpload>());
  const listeners = useRef(new Set<(ids: readonly string[]) => void>());
  const adapterRef = useRef(adapter);
  adapterRef.current = adapter;

  const host = useMemo<UploadSessionHost>(() => {
    const store = () => {
      const others = readStored().filter((u) => !pending.current.has(u.file.id));
      writeStored([...others, ...pending.current.values()]);
    };
    const drop = (ids: readonly string[]) => {
      for (const id of ids) {
        pending.current.delete(id);
        live.delete(id);
      }
      writeStored(readStored().filter((u) => !ids.includes(u.file.id)));
    };
    const session: UploadSession = {
      recordId,
      final,
      track(upload) {
        if (final) return;
        pending.current.set(upload.file.id, upload);
        live.add(upload.file.id);
        store();
      },
      forget(fileId) {
        drop([fileId]);
      },
      onDiscarded(listener) {
        listeners.current.add(listener);
        return () => listeners.current.delete(listener);
      },
    };
    return {
      session,
      saved() {
        drop([...pending.current.keys()]);
      },
      async failed() {
        const all = [...pending.current.values()];
        if (!all.length) return;
        drop(all.map((u) => u.file.id));
        for (const l of listeners.current) l(all.map((u) => u.file.id));
        await discard(adapterRef.current, all);
      },
    };
  }, [recordId, final]);

  // Leaving without a save: whatever is still pending goes. A file a reload left behind goes when the next form
  // opens.
  useEffect(() => {
    void sweepLeftUploads(adapterRef.current);
    const held = pending.current;
    return () => {
      const all = [...held.values()];
      if (!all.length) return;
      for (const u of all) live.delete(u.file.id);
      writeStored(readStored().filter((u) => !held.has(u.file.id)));
      held.clear();
      void discard(adapterRef.current, all);
    };
  }, []);

  return host;
}

export function UploadSessionProvider({
  host,
  children,
}: {
  host: UploadSessionHost;
  children?: ReactNode;
}) {
  return <Context.Provider value={host.session}>{children}</Context.Provider>;
}
