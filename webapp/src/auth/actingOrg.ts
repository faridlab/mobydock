import { create } from "zustand";

/**
 * The company the session acts for, as the screens read it.
 *
 * The token names the unit every request speaks for; this mirrors it so a
 * screen can show it and fence what it writes (an announcement's audience) —
 * set by the auth provider on sign-in and restore, and by the company switcher.
 * Empty until the session names one, never a placeholder id: a made-up id here
 * reaches the API as a filter or a foreign key.
 *
 * Shared by both apps, so it lives beside the session rather than in the Staff
 * workspace store.
 */
interface ActingOrgState {
  orgId: string;
  setOrgId: (orgId: string) => void;
}

export const useActingOrg = create<ActingOrgState>((set) => ({
  orgId: "",
  setOrgId: (orgId) => set({ orgId }),
}));

/** The acting company's id, or "" while the session has not named one. */
export const useActingOrgId = (): string => useActingOrg((s) => s.orgId);
