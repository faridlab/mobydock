/**
 * What a person's work leaves in this browser besides the cached profile and query data: the undo journal (values
 * of fields before and after an edit), the record panel's tabs and the recent records (both by name), and the
 * uploads a form has not saved yet. It goes wherever a session's data is wiped, and when somebody else signs in.
 *
 * It stays where the cached data stays: a reload, a session restored offline, and a session that lapsed with the
 * browser, which looks the same as a reload that found no cookie. The person it belongs to is noted so that the
 * next sign-in can tell whether it is theirs, also after the cached profile has aged out.
 *
 * Preferences (language, appearance, sidebar, pins, the chosen workspace) name no record and stay. Moves waiting in
 * an offline queue stay too: they are work not yet sent, shown and sent only to the person who made them.
 */
import { tokenStore } from "@/auth/tokenStore";
import { useUndoJournal } from "@/crud/undoJournal";
import { forgetPendingUploads } from "@/crud/uploadSession";
import { purgePersistedCache } from "@/lib/query/persister";
import { queryClient } from "@/lib/query/queryClient";
import { usePanel } from "@/shell/panel";
import { useRecents } from "@/shell/recents";

const OWNER_KEY = "backbone.deviceOwner";

/** Storage that is blocked keeps nothing, so there is nothing to note or forget. */
function owner(write?: string | null): string | null {
  try {
    if (write === null) localStorage.removeItem(OWNER_KEY);
    else if (write !== undefined) localStorage.setItem(OWNER_KEY, write);
    return localStorage.getItem(OWNER_KEY);
  } catch {
    return null;
  }
}

export function forgetDeviceData(): void {
  useUndoJournal.getState().clear();
  usePanel.getState().reset();
  useRecents.getState().reset();
  forgetPendingUploads();
  owner(null);
}

/**
 * Says who is signed in now, before their profile is cached. Data left by somebody else goes first, the cached
 * query data included.
 */
export function claimDevice(userId: string): void {
  const previous = owner() ?? tokenStore.getCachedUser()?.id;
  if (previous && previous !== userId) {
    forgetDeviceData();
    queryClient.clear();
    void purgePersistedCache();
  }
  owner(userId);
}
