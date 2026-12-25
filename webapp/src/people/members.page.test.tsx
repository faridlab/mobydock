import { MantineProvider } from "@mantine/core";
import { ModalsProvider } from "@mantine/modals";
import { notifications } from "@mantine/notifications";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakePeople, invitation, member, refusal, TEAM } from "@/test/people";
import { type PeopleConfig, resetPeople, setPeople } from "./config";
import { MembersPage, type MembersTab } from "./MembersPage";

/**
 * The team screen on a fake team API: what each row offers, what the invite dialog does with each answer, and how
 * the invitations tab behaves. The caller is `u-1`, the workspace's owner, unless a case says otherwise.
 */
const auth = vi.hoisted(() => ({
  user: { id: "u-1", name: "Alex Morgan", email: "alex@example.test" },
  can: (_p: string): boolean => true,
  logout: vi.fn(async () => {}),
  adopt: vi.fn(async () => {}),
}));
vi.mock("@/auth/AuthProvider", () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => children,
  useAuth: () => ({ ...auth, status: "authenticated", login: vi.fn(), runs: () => true }),
}));

const NOW = Date.parse("2026-11-24T08:05:00Z");

function setup(
  opts: Parameters<typeof fakePeople>[0] = {},
  props: Partial<{ tab: MembersTab; invite: boolean; now: number }> = {},
  config: Partial<PeopleConfig> = {},
  /** Calls the team API does not offer: the screen hides their controls. */
  missing: readonly string[] = [],
) {
  const fake = fakePeople(opts);
  for (const call of missing) delete (fake.adapter as unknown as Record<string, unknown>)[call];
  setPeople({
    adapter: fake.adapter,
    roles: [
      { key: "owner", label: { en: "Owner", id: "Pemilik" } },
      { key: "admin", label: { en: "Manager", id: "Pengelola" }, description: "Runs the store" },
      {
        key: "staff",
        label: { en: "Store staff", id: "Staf toko" },
        description: "Orders and products",
      },
      {
        key: "finance",
        label: { en: "Finance", id: "Keuangan" },
        description: "Payments and reports",
      },
      { key: "support", label: { en: "Buyer support", id: "Layanan pembeli" } },
    ],
    ...config,
  });
  const onTabChange = vi.fn();
  const onInviteChange = vi.fn();
  const view = render(
    <MantineProvider env="test">
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <ModalsProvider>
          <MembersPage
            tab={props.tab ?? "members"}
            invite={props.invite ?? false}
            onTabChange={onTabChange}
            onInviteChange={onInviteChange}
            now={props.now ?? NOW}
          />
        </ModalsProvider>
      </QueryClientProvider>
    </MantineProvider>,
  );
  return { ...fake, onTabChange, onInviteChange, view };
}

const row = (userId: string) => document.querySelector(`[data-member="${userId}"]`) as HTMLElement;

beforeEach(() => {
  auth.user = { id: "u-1", name: "Alex Morgan", email: "alex@example.test" };
  auth.can = () => true;
  auth.logout.mockClear();
});

afterEach(() => {
  cleanup();
  resetPeople();
});

describe("the members tab", () => {
  it("lists each person with the role the product names, the owner marked, and the caller's own row tagged", async () => {
    setup();
    await screen.findByText("Dewi Lestari");
    expect(within(row("u-1")).getByText("Owner")).toBeTruthy();
    expect(within(row("u-1")).getByText("You")).toBeTruthy();
    expect(within(row("u-2")).getByText("Manager")).toBeTruthy();
    expect(within(row("u-3")).getByText("Store staff")).toBeTruthy();
    expect(within(row("u-3")).getByText("Has not signed in yet")).toBeTruthy();
    expect(document.querySelector("[data-seats]")?.textContent).toContain("4 of 6 seats used");
    expect(document.querySelector("[data-seats]")?.textContent).toContain(
      "1 waiting invitation holds a seat",
    );
  });

  it("distinguishes an unreported sign-in from a member who has never signed in", async () => {
    setup({ members: [member(), member({ ...TEAM[1], lastLoginAt: undefined }), TEAM[2]] });
    await screen.findByText("Dewi Lestari");
    expect(within(row("u-1")).getByText(/^Last sign-in /)).toBeTruthy();
    expect(within(row("u-2")).getByText("Last sign-in unknown")).toBeTruthy();
    expect(within(row("u-3")).getByText("Has not signed in yet")).toBeTruthy();
  });

  it("marks who has two-factor on, and shows nothing when the backend does not say", async () => {
    setup({
      members: [
        member({ twoFactor: true }),
        member({
          id: "m-2",
          userId: "u-2",
          name: "Dewi Lestari",
          email: "dewi@example.test",
          role: "admin",
          isOwner: false,
          twoFactor: false,
        }),
        member({
          id: "m-3",
          userId: "u-3",
          name: "Budi Santoso",
          email: "budi@example.test",
          role: "staff",
          isOwner: false,
          twoFactor: null,
        }),
      ],
    });
    await screen.findByText("Dewi Lestari");
    expect(within(row("u-1")).getByText("Two-factor on")).toBeTruthy();
    expect(within(row("u-2")).getByText("No two-factor")).toBeTruthy();
    expect(row("u-3").querySelector("[data-two-factor]")).toBeNull();
    expect(row("u-1").querySelector("[data-two-factor='on']")).not.toBeNull();
    expect(row("u-2").querySelector("[data-two-factor='off']")).not.toBeNull();
  });

  it("gives the owner's row no actions, even to the owner", async () => {
    setup();
    await screen.findByText("Dewi Lestari");
    expect(within(row("u-1")).queryByRole("button")).toBeNull();
  });

  it("lists the roles in the product's order in the change-role picker", async () => {
    setup({ grantable: ["support", "finance", "staff"] });
    await screen.findByText("Budi Santoso");
    fireEvent.click(within(row("u-3")).getByRole("button", { name: "Actions for Budi Santoso" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Change role" }));
    const picker = await screen.findByRole("radiogroup");
    expect(
      within(picker)
        .getAllByRole("radio")
        .map((r) => r.textContent),
    ).toEqual([
      expect.stringContaining("Store staff"),
      expect.stringContaining("Finance"),
      expect.stringContaining("Buyer support"),
    ]);
  });

  it("lets the owner change a person's role to one they may give, and only those", async () => {
    const { adapter } = setup({ grantable: ["staff", "finance", "support"] });
    await screen.findByText("Budi Santoso");
    fireEvent.click(within(row("u-3")).getByRole("button", { name: "Actions for Budi Santoso" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Change role" }));
    const picker = await screen.findByRole("radiogroup");
    expect(
      within(picker)
        .getAllByRole("radio")
        .map((r) => r.textContent),
    ).toEqual([
      expect.stringContaining("Store staff"),
      expect.stringContaining("Finance"),
      expect.stringContaining("Buyer support"),
    ]);
    // The one line on what a role is for sits beside it.
    expect(within(picker).getByText("Payments and reports")).toBeTruthy();
    fireEvent.click(within(picker).getByRole("radio", { name: /Finance/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save role" }));
    await waitFor(() =>
      expect(adapter.changeRole).toHaveBeenCalledWith(expect.anything(), "m-3", "finance"),
    );
  });

  it("offers no change or removal on a manager when the caller may only give lower roles", async () => {
    setup({ grantable: ["staff", "finance"] });
    await screen.findByText("Dewi Lestari");
    // Dewi is a manager (admin), which is not in what this caller may give.
    expect(within(row("u-2")).queryByRole("button")).toBeNull();
    expect(
      within(row("u-3")).getByRole("button", { name: "Actions for Budi Santoso" }),
    ).toBeTruthy();
  });

  it("asks before removing, names the person, and removes on confirming", async () => {
    const { adapter } = setup();
    await screen.findByText("Budi Santoso");
    fireEvent.click(within(row("u-3")).getByRole("button", { name: "Actions for Budi Santoso" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Remove from the team" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Remove Budi Santoso?")).toBeTruthy();
    expect(within(dialog).getByText(/loses access to this workspace at once/)).toBeTruthy();
    expect(adapter.remove).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(adapter.remove).toHaveBeenCalledWith(expect.anything(), "m-3"));
  });

  it("tells who removes somebody how many invitations went with them", async () => {
    const { adapter } = setup();
    adapter.remove.mockResolvedValue({ withdrawnInvitations: 2 });
    const shown = vi.spyOn(notifications, "show");
    await screen.findByText("Budi Santoso");
    fireEvent.click(within(row("u-3")).getByRole("button", { name: "Actions for Budi Santoso" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Remove from the team" }));
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "Remove" }),
    );
    await waitFor(() =>
      expect(shown).toHaveBeenCalledWith(
        expect.objectContaining({
          message: "Budi Santoso was removed. 2 open invitations they sent were withdrawn.",
        }),
      ),
    );
    shown.mockRestore();
  });

  it("lets a member who is not the owner leave, ending their session here", async () => {
    auth.user = { id: "u-2", name: "Dewi Lestari", email: "dewi@example.test" };
    const { adapter } = setup({ grantable: ["staff"] });
    await screen.findByText("Budi Santoso");
    fireEvent.click(within(row("u-2")).getByRole("button", { name: "Actions for Dewi Lestari" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Leave this workspace" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Leave" }));
    await waitFor(() => expect(adapter.leave).toHaveBeenCalled());
    await waitFor(() => expect(auth.logout).toHaveBeenCalled());
  });

  it("hides the controls the caller's permissions do not allow", async () => {
    auth.can = (p) => p === "team.members.view";
    setup();
    await screen.findByText("Budi Santoso");
    expect(screen.queryByRole("button", { name: "Invite people" })).toBeNull();
    expect(within(row("u-3")).queryByRole("button")).toBeNull();
    expect(screen.queryByRole("tab", { name: "Invitations" })).toBeNull();
  });

  it("does not even ask for the invitations of a caller who may not read them", async () => {
    auth.can = (p) => p === "team.members.view";
    const { adapter } = setup();
    await screen.findByText("Budi Santoso");
    expect(adapter.invitations).not.toHaveBeenCalled();
  });

  it("says when the team could not be read, instead of showing an empty list", async () => {
    const fake = fakePeople();
    fake.adapter.members.mockRejectedValue(refusal(500, "server_error", "Boom"));
    setPeople({ adapter: fake.adapter });
    render(
      <MantineProvider env="test">
        <QueryClientProvider
          client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
        >
          <ModalsProvider>
            <MembersPage
              tab="members"
              invite={false}
              onTabChange={() => {}}
              onInviteChange={() => {}}
            />
          </ModalsProvider>
        </QueryClientProvider>
      </MantineProvider>,
    );
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.queryByText("Dewi Lestari")).toBeNull();
  });

  it("lets a product say its own seat line", async () => {
    setup({}, {}, { seatSlot: (seats) => `Kursi staf: ${seats.used}/${seats.limit}` });
    await screen.findByText("Dewi Lestari");
    expect(document.querySelector("[data-seats]")?.textContent).toContain("Kursi staf: 4/6");
    expect(document.querySelector("[data-seats]")?.textContent).not.toContain("seats used");
  });
});

describe("the invite dialog", () => {
  it("sends an email and one of the roles the caller may give, then closes", async () => {
    const { adapter, onInviteChange } = setup({}, { invite: true });
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(await within(dialog).findByLabelText("Email"), {
      target: { value: "sam@example.test" },
    });
    fireEvent.click(within(dialog).getByRole("radio", { name: /Store staff/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Send invitation" }));
    await waitFor(() =>
      expect(adapter.invite).toHaveBeenCalledWith(expect.anything(), {
        email: "sam@example.test",
        role: "staff",
      }),
    );
    await waitFor(() => expect(onInviteChange).toHaveBeenCalledWith(false));
  });

  it("lists the roles in the product's order, whatever order the service sends them", async () => {
    setup({ grantable: ["support", "finance", "other", "staff", "admin"] }, { invite: true });
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByRole("radio", { name: /Store staff/ });
    expect(
      within(dialog)
        .getAllByRole("radio")
        .map((r) => r.textContent),
    ).toEqual([
      expect.stringContaining("Manager"),
      expect.stringContaining("Store staff"),
      expect.stringContaining("Finance"),
      expect.stringContaining("Buyer support"),
      expect.stringContaining("Other"),
    ]);
  });

  it("leaves out the roles a product hides from the invite picker, and offers the rest", async () => {
    setup({}, { invite: true }, { hiddenInviteRoles: ["finance"] });
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByRole("radio", { name: /Store staff/ });
    expect(within(dialog).queryByRole("radio", { name: /Finance/ })).toBeNull();
    expect(within(dialog).getByRole("radio", { name: /Buyer support/ })).toBeTruthy();
  });

  it("shows the no-roles notice when the product hides every role the caller may give", async () => {
    setup({ grantable: ["finance"] }, { invite: true }, { hiddenInviteRoles: ["finance"] });
    const dialog = await screen.findByRole("dialog");
    expect(
      await within(dialog).findByText("Your role may not give anyone a role here."),
    ).toBeTruthy();
    expect(within(dialog).queryByRole("radio")).toBeNull();
  });

  it("refuses a malformed address before asking the service", async () => {
    const { adapter } = setup({}, { invite: true });
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(await within(dialog).findByLabelText("Email"), {
      target: { value: "not-an-email" },
    });
    fireEvent.click(within(dialog).getByRole("radio", { name: /Finance/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Send invitation" }));
    expect(await within(dialog).findByText("Enter a valid email address")).toBeTruthy();
    expect(adapter.invite).not.toHaveBeenCalled();
  });

  it("opens the limit notice instead of the form when no seat is free", async () => {
    setup(
      {
        seats: { limit: 2, used: 2, members: 1, pending: 1, remaining: 0 },
        invitations: [invitation()],
      },
      { invite: true },
    );
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText(/All 2 seats are taken/)).toBeTruthy();
    expect(within(dialog).getByText("No seats left")).toBeTruthy();
    expect(within(dialog).getByText(/A waiting invitation holds a seat/)).toBeTruthy();
    expect(within(dialog).queryByLabelText("Email")).toBeNull();
  });

  it("opens the product's own notice, with its own way on, when it gave one", async () => {
    setup(
      { seats: { limit: 2, used: 2, members: 2, pending: 0, remaining: 0 } },
      { invite: true },
      {
        limitNotice: ({ seats, close }) => (
          <div>
            <p>{`Seats full (${seats?.used} of ${seats?.limit}).`}</p>
            <button type="button" onClick={close}>
              Upgrade plan
            </button>
          </div>
        ),
      },
    );
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText("Seats full (2 of 2).")).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Upgrade plan" })).toBeTruthy();
    expect(within(dialog).queryByText(/All 2 seats are taken/)).toBeNull();
  });

  it("opens the notice when the service answers 402, though the screen thought a seat was free", async () => {
    const { adapter } = setup({}, { invite: true });
    adapter.invite.mockRejectedValue(refusal(402, "limit_reached"));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(await within(dialog).findByLabelText("Email"), {
      target: { value: "sam@example.test" },
    });
    fireEvent.click(within(dialog).getByRole("radio", { name: /Store staff/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Send invitation" }));
    expect(await screen.findByText(/All 6 seats are taken/)).toBeTruthy();
  });

  it("marks the email field when the person is already on the team", async () => {
    const { adapter, onInviteChange } = setup({}, { invite: true });
    adapter.invite.mockRejectedValue(refusal(422, "already_member"));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(await within(dialog).findByLabelText("Email"), {
      target: { value: "dewi@example.test" },
    });
    fireEvent.click(within(dialog).getByRole("radio", { name: /Finance/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Send invitation" }));
    expect(await within(dialog).findByText("This person is already on the team.")).toBeTruthy();
    expect(within(dialog).getByLabelText("Email").getAttribute("aria-invalid")).toBe("true");
    expect(onInviteChange).not.toHaveBeenCalledWith(false);
  });

  it("words a throttled send above the form and keeps what was typed", async () => {
    const { adapter } = setup({}, { invite: true });
    adapter.invite.mockRejectedValue(refusal(429, "invitation_throttled"));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(await within(dialog).findByLabelText("Email"), {
      target: { value: "sam@example.test" },
    });
    fireEvent.click(within(dialog).getByRole("radio", { name: /Store staff/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Send invitation" }));
    expect((await within(dialog).findByRole("alert")).textContent).toContain(
      "Try again in a few minutes",
    );
    expect((within(dialog).getByLabelText("Email") as HTMLInputElement).value).toBe(
      "sam@example.test",
    );
  });

  it("is not offered to a caller without the invite permission, even when asked to open", async () => {
    auth.can = (p) => p !== "team.invitations.create";
    setup({}, { invite: true });
    await screen.findByText("Dewi Lestari");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("says so when the caller may give no role at all", async () => {
    setup({ grantable: [] }, { invite: true });
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText(/may not give anyone a role here/)).toBeTruthy();
  });
});

describe("the invitations tab", () => {
  const waiting = invitation({
    id: "i-1",
    email: "sam@example.test",
    sentAt: "2026-11-24T08:00:00Z",
  });
  const old = invitation({
    id: "i-2",
    email: "lia@example.test",
    state: "expired",
    sentAt: "2026-11-10T08:00:00Z",
    expiresAt: "2026-11-17T08:00:00Z",
  });
  const invitationRow = (id: string) =>
    document.querySelector(`[data-invitation="${id}"]`) as HTMLElement;

  it("lists waiting before expired, each with its state", async () => {
    setup({ invitations: [old, waiting] }, { tab: "invitations" });
    await screen.findByText("sam@example.test");
    const rows = [...document.querySelectorAll("[data-invitation]")].map((r) =>
      r.getAttribute("data-invitation"),
    );
    expect(rows).toEqual(["i-1", "i-2"]);
    expect(within(invitationRow("i-1")).getByText("Waiting")).toBeTruthy();
    expect(within(invitationRow("i-2")).getByText("Expired")).toBeTruthy();
    expect(within(invitationRow("i-1")).getByText("Store staff")).toBeTruthy();
  });

  it("keeps send-again shut during the cool-down and says how long is left", async () => {
    // Sent at 08:00, now 08:05, cool-down 10 minutes: 5 left.
    const { adapter } = setup({ invitations: [waiting] }, { tab: "invitations" });
    await screen.findByText("sam@example.test");
    const button = within(invitationRow("i-1")).getByRole("button", {
      name: "Send again in 5 min",
    });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button);
    expect(adapter.resend).not.toHaveBeenCalled();
  });

  it("sends again once the cool-down has passed, and says so", async () => {
    const { adapter } = setup(
      { invitations: [waiting] },
      { tab: "invitations", now: Date.parse("2026-11-24T08:11:00Z") },
    );
    await screen.findByText("sam@example.test");
    fireEvent.click(within(invitationRow("i-1")).getByRole("button", { name: "Send again" }));
    await waitFor(() => expect(adapter.resend).toHaveBeenCalledWith(expect.anything(), "i-1"));
  });

  it("withdraws an invitation only after confirming", async () => {
    const { adapter } = setup({ invitations: [waiting] }, { tab: "invitations" });
    await screen.findByText("sam@example.test");
    fireEvent.click(within(invitationRow("i-1")).getByRole("button", { name: "Withdraw" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Withdraw the invitation to sam@example.test?")).toBeTruthy();
    expect(adapter.revoke).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Withdraw" }));
    await waitFor(() => expect(adapter.revoke).toHaveBeenCalledWith(expect.anything(), "i-1"));
  });

  it("draws the product's reminder on a waiting invitation only, with no link to join in it", async () => {
    setup(
      { invitations: [waiting, old] },
      { tab: "invitations" },
      {
        shareReminder: (inv) => ({
          href: `https://chat.example/?text=${encodeURIComponent(`Check the email sent to ${inv.email}`)}`,
          label: "Remind by chat",
        }),
      },
    );
    await screen.findByText("sam@example.test");
    const link = within(invitationRow("i-1")).getByRole("link", { name: "Remind by chat" });
    expect(link.getAttribute("href")).toContain(
      "Check%20the%20email%20sent%20to%20sam%40example.test",
    );
    expect(link.getAttribute("href")).not.toMatch(/accept|token/i);
    expect(within(invitationRow("i-2")).queryByRole("link", { name: "Remind by chat" })).toBeNull();
  });

  it("asks the page to switch tabs, which the address keeps", async () => {
    const { onTabChange } = setup({ invitations: [waiting] });
    await screen.findByText("Dewi Lestari");
    fireEvent.click(screen.getByRole("tab", { name: "Invitations" }));
    expect(onTabChange).toHaveBeenCalledWith("invitations");
  });

  it("shows an empty state that says where invitations come from", async () => {
    setup({ invitations: [] }, { tab: "invitations" });
    expect(await screen.findByText("No invitations waiting")).toBeTruthy();
  });
});

describe("the roles card", () => {
  it("lists the roles the product names, each with its line", async () => {
    setup();
    await screen.findByText("Dewi Lestari");
    expect(TEAM.length).toBe(3);
    fireEvent.click(screen.getByRole("button", { name: /About the roles/ }));
    expect(await screen.findByText("Runs the store")).toBeTruthy();
  });
});

describe("a team API that offers only some calls", () => {
  it("draws no control for a call it lacks, and never asks for it", async () => {
    const { adapter } = setup({}, {}, {}, [
      "invite",
      "invitations",
      "resend",
      "revoke",
      "remove",
      "roles",
    ]);
    await screen.findByText("Budi Santoso");
    expect(screen.queryByRole("button", { name: "Invite people" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "Invitations" })).toBeNull();
    fireEvent.click(within(row("u-3")).getByRole("button", { name: "Actions for Budi Santoso" }));
    expect(await screen.findByRole("menuitem", { name: "Change role" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "Remove from the team" })).toBeNull();
    expect(adapter.members).toHaveBeenCalled();
  });

  it("offers no way to leave where the API has none", async () => {
    auth.user = { id: "u-2", name: "Dewi Lestari", email: "dewi@example.test" };
    setup({ grantable: ["staff"] }, {}, {}, ["leave"]);
    await screen.findByText("Budi Santoso");
    expect(within(row("u-2")).queryByRole("button")).toBeNull();
  });

  it("works with members and a role change alone", async () => {
    const { adapter } = setup({ grantable: ["staff", "finance"] }, {}, {}, [
      "roles",
      "remove",
      "leave",
      "invitations",
      "invite",
      "resend",
      "revoke",
      "preview",
      "accept",
    ]);
    await screen.findByText("Budi Santoso");
    fireEvent.click(within(row("u-3")).getByRole("button", { name: "Actions for Budi Santoso" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Change role" }));
    fireEvent.click(
      within(await screen.findByRole("radiogroup")).getByRole("radio", { name: /Finance/ }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Save role" }));
    await waitFor(() =>
      expect(adapter.changeRole).toHaveBeenCalledWith(expect.anything(), "m-3", "finance"),
    );
  });
});
