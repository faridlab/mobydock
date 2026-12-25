import { vi } from "vitest";
import type {
  AcceptInput,
  AcceptResult,
  InvitationPreview,
  MemberChangeEffects,
  OwnershipTransfer,
  PeopleAdapter,
  PeopleInvitation,
  PeopleMember,
  PeopleProof,
  PeopleSeats,
} from "@/lib/api/adapters/types";
import { ApiError } from "@/lib/api/client";

/** A refusal as the client builds it from a Problem Details body. */
export const refusal = (
  status: number,
  code: string,
  message = code,
  fieldErrors?: Record<string, string>,
) => new ApiError(status, message, fieldErrors, code);

export const member = (over: Partial<PeopleMember> = {}): PeopleMember => ({
  id: "m-1",
  userId: "u-1",
  name: "Alex Morgan",
  email: "alex@example.test",
  role: "owner",
  isOwner: true,
  status: "active",
  joinedAt: "2026-01-05T08:00:00Z",
  lastLoginAt: "2026-11-23T08:00:00Z",
  invitedBy: null,
  twoFactor: null,
  ...over,
});

export const invitation = (over: Partial<PeopleInvitation> = {}): PeopleInvitation => ({
  id: "i-1",
  email: "sam@example.test",
  role: "staff",
  state: "pending",
  invitedBy: { id: "u-1", name: "Alex Morgan" },
  sentAt: "2026-11-24T08:00:00Z",
  expiresAt: "2026-12-01T08:00:00Z",
  ...over,
});

/** The signed-in account is `u-1`, the owner; the team has an admin and a staff member below them. */
export const TEAM: PeopleMember[] = [
  member(),
  member({
    id: "m-2",
    userId: "u-2",
    name: "Dewi Lestari",
    email: "dewi@example.test",
    role: "admin",
    isOwner: false,
  }),
  member({
    id: "m-3",
    userId: "u-3",
    name: "Budi Santoso",
    email: "budi@example.test",
    role: "staff",
    isOwner: false,
    lastLoginAt: null,
  }),
];

export const SEATS: PeopleSeats = { limit: 6, used: 4, members: 3, pending: 1, remaining: 2 };

export const PREVIEW: InvitationPreview = {
  store: { name: "Toko Maju", slug: "maju" },
  role: "staff",
  email: "sam@example.test",
  inviterName: "Alex Morgan",
  expiresAt: "2026-12-01T08:00:00Z",
  accountExists: false,
  signedInMatches: false,
};

/** An in-memory team API whose every call is a spy; override one call to make it refuse. */
export function fakePeople(
  state: {
    members?: PeopleMember[];
    invitations?: PeopleInvitation[];
    seats?: PeopleSeats | null;
    grantable?: string[];
    preview?: InvitationPreview;
  } = {},
) {
  const store = {
    members: state.members ?? TEAM,
    invitations: state.invitations ?? [],
    seats: state.seats === undefined ? SEATS : state.seats,
    grantable: state.grantable ?? ["admin", "staff", "finance", "support"],
    preview: state.preview ?? PREVIEW,
  };
  const adapter = {
    name: "fake",
    permissions: {
      viewMembers: "team.members.view",
      changeMember: "team.members.update",
      removeMember: "team.members.delete",
      viewInvitations: "team.invitations.view",
      invite: "team.invitations.create",
      revokeInvitation: "team.invitations.delete",
    },
    members: vi.fn(async () => ({
      members: store.members,
      seats: store.seats,
      grantableRoles: store.grantable,
      total: store.members.length,
    })),
    roles: vi.fn(async () => store.grantable.map((key) => ({ key, grantable: true }))),
    changeRole: vi.fn(async (_http: unknown, id: string, role: string) => ({
      ...(store.members.find((m) => m.id === id) as PeopleMember),
      role,
    })),
    remove: vi.fn(async (): Promise<MemberChangeEffects> => ({})),
    leave: vi.fn(async () => {}),
    invitations: vi.fn(async () => store.invitations),
    invite: vi.fn(async (_http: unknown, input: { email: string; role: string }) =>
      invitation({ id: "i-new", ...input }),
    ),
    resend: vi.fn(async (_http: unknown, id: string) =>
      invitation({ id, sentAt: new Date().toISOString() }),
    ),
    revoke: vi.fn(async () => {}),
    preview: vi.fn(async (_http: unknown, _token: string) => store.preview),
    accept: vi.fn(
      async (_http: unknown, _token: string, _input: AcceptInput): Promise<AcceptResult> => ({
        user: { id: "u-9", name: "Sam", email: "sam@example.test" },
        token: "session-token",
        store: { id: "s-1", slug: "maju", name: "Toko Maju" },
        created: true,
      }),
    ),
  };
  return { adapter: adapter as unknown as PeopleAdapter & typeof adapter, store };
}

/** One open handover request from the owner `u-1` to `u-2`, as the team API reads it. */
export const transfer = (over: Partial<OwnershipTransfer> = {}): OwnershipTransfer => ({
  id: "t-1",
  state: "pending",
  from: { id: "u-1", name: "Alex Morgan", email: "alex@example.test" },
  to: { id: "u-2", name: "Dewi Lestari", email: "dewi@example.test" },
  expiresAt: "2026-12-01T08:00:00Z",
  ...over,
});

/**
 * The handover calls of a team API, as spies, to add to a `fakePeople` adapter (`Object.assign(adapter, ...)`).
 * `open` is what `transfers` answers (the owner's view); `mine` what `incomingTransfers` answers.
 */
export function fakeHandover(open: OwnershipTransfer[] = [], mine: OwnershipTransfer[] = []) {
  return {
    transfers: vi.fn(async () => open),
    incomingTransfers: vi.fn(async () => mine),
    startTransfer: vi.fn(async (_http: unknown, _memberId: string, _proof: PeopleProof) =>
      transfer(),
    ),
    acceptTransfer: vi.fn(
      async (_http: unknown, id: string, _proof: PeopleProof, _extra?: Record<string, string>) =>
        transfer({ id, state: "accepted" }),
    ),
    cancelTransfer: vi.fn(async (_http: unknown, id: string) =>
      transfer({ id, state: "cancelled" }),
    ),
  };
}
