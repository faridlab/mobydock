import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { InvitationState, PeopleAdapter, PeopleProof } from "@/lib/api/adapters/types";
import { api } from "@/lib/api/client";
import { peopleAdapter } from "./config";

const KEY = ["people"] as const;

function adapter(): PeopleAdapter {
  const a = peopleAdapter();
  if (!a) throw new Error("This build has no team API; the people screens are not offered.");
  return a;
}

/** The optional calls of the team API the screens use after sign-in (the public invitation page has its own). */
type OptionalCall =
  | "roles"
  | "changeRole"
  | "remove"
  | "leave"
  | "invitations"
  | "invite"
  | "resend"
  | "revoke"
  | "transfers"
  | "incomingTransfers"
  | "startTransfer"
  | "acceptTransfer"
  | "cancelTransfer";

/** One optional call of the team API, or a plain refusal where this one has none (its control is never drawn). */
function need<K extends OptionalCall>(act: K): NonNullable<PeopleAdapter[K]> {
  const a = adapter();
  const call = a[act];
  if (typeof call !== "function") throw new Error(`This team API does not offer "${act}".`);
  return call.bind(a) as NonNullable<PeopleAdapter[K]>;
}

/** People's addresses stay in memory: they are not written to the device's offline cache. */
const MEMORY_ONLY = { persist: false } as const;

/** The team's active members with its seats and the roles the caller may give. */
export function useMembers() {
  return useQuery({
    meta: MEMORY_ONLY,
    queryKey: [...KEY, "members"],
    queryFn: () => adapter().members(api, { status: "active" }),
  });
}

/** The invitations still open or just expired. Skipped for a caller who may not read them. */
export function useInvitations(enabled: boolean) {
  return useQuery({
    meta: MEMORY_ONLY,
    queryKey: [...KEY, "invitations"],
    queryFn: () => need("invitations")(api),
    enabled,
  });
}

/** The roles the workspace offers, in its order. A failure leaves the product's own list in charge. */
export function useRoleCatalog(enabled: boolean) {
  return useQuery({
    queryKey: [...KEY, "roles"],
    queryFn: () => need("roles")(api),
    enabled,
    retry: false,
  });
}

/** Every write to the team re-reads what the screen shows: members, seats and invitations move together. */
function useRefresh() {
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: KEY });
}

export function useInvite() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (input: { email: string; role: string }) => need("invite")(api, input),
    onSettled: refresh,
  });
}

export function useResend() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (id: string) => need("resend")(api, id),
    onSettled: refresh,
  });
}

export function useRevoke() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (id: string) => need("revoke")(api, id),
    onSettled: refresh,
  });
}

export function useChangeRole() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (input: { memberId: string; role: string }) =>
      need("changeRole")(api, input.memberId, input.role),
    onSettled: refresh,
  });
}

export function useRemoveMember() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (memberId: string) => need("remove")(api, memberId),
    onSettled: refresh,
  });
}

export function useLeave() {
  return useMutation({ mutationFn: () => need("leave")(api) });
}

/** The workspace's open handover requests. Skipped where the caller has no view of them. */
export function useTransfers(enabled: boolean) {
  return useQuery({
    meta: MEMORY_ONLY,
    queryKey: [...KEY, "transfers"],
    queryFn: () => need("transfers")(api),
    enabled,
  });
}

/** The open handover requests addressed to the caller. */
export function useIncomingTransfers(enabled: boolean) {
  return useQuery({
    meta: MEMORY_ONLY,
    queryKey: [...KEY, "transfers", "mine"],
    queryFn: () => need("incomingTransfers")(api),
    enabled,
  });
}

export function useStartTransfer() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (input: { memberId: string; proof: PeopleProof }) =>
      need("startTransfer")(api, input.memberId, input.proof),
    onSettled: refresh,
  });
}

export function useAcceptTransfer() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (input: {
      transferId: string;
      proof: PeopleProof;
      extra?: Record<string, string>;
    }) => need("acceptTransfer")(api, input.transferId, input.proof, input.extra),
    onSettled: refresh,
  });
}

export function useCancelTransfer() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (transferId: string) => need("cancelTransfer")(api, transferId),
    onSettled: refresh,
  });
}

export type { InvitationState };
