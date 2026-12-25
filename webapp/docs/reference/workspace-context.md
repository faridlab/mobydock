# The current workspace

Many products scope every route by an organisation, a store or a workspace id (`/v1/<scope>/:id/...`), and a
person may belong to several. The skeleton keeps one **current workspace** for them: which ones the person has,
which one is open, and what they may do in it. It is off by default; a product turns it on once at startup.

Module: `src/auth/workspace.ts`. Shell parts: `src/shell/workspaceSwitcher.ts`,
`src/features/not-found/NoWorkspacePage.tsx`. Fixture: `/frame.fixture.html` in the dev server.

## Turning it on: `setWorkspaces`

```ts
import { setWorkspaces } from "@/auth/workspace";
import { setActionPermissions } from "@/auth/actionPermissions";

setWorkspaces({
  adapter: {
    // The signed-in person's workspaces, in the switcher's order.
    async list(http) {
      const res = await http.get("v1/scopes/mine").json<{ items: { id: string; name: string; role: string }[] }>();
      return res.items.map((s) => ({ id: s.id, name: s.name, description: s.role, role: s.role }));
    },
    // Optional: the person's grants in one workspace, read each time it becomes current.
    async grants(http, id) {
      const me = await http.get(`v1/scopes/${id}/me`).json<{ role: string; allowed_actions: string[] }>();
      return { role: me.role, actions: me.allowed_actions };
    },
  },
  switcher: "person",               // "person" (default) | "sidebar" | "none"
  label: { en: "Stores", id: "Toko" }, // the heading over the list; "Workspaces" by default
  onSwitch: "home",                 // "home" (default) | "stay"
});

// When the service answers allowed actions by name, say how they read as permissions.
setActionPermissions({ reply_review: "review:update", refund_order: ["order:refund"] });
```

| Option     | What it does                                                                                                   | Default         |
| ---------- | -------------------------------------------------------------------------------------------------------------- | --------------- |
| `adapter`  | `list(http)` answers `Workspace[]`; `grants?(http, id)` answers `WorkspaceGrants` for the one being opened       | required        |
| `switcher` | where the switcher sits: the person's menu, the head of the sidebar (the rail frames), or nowhere              | `"person"`      |
| `label`    | the heading over the workspaces in the switcher, one text or one per language                                  | "Workspaces"    |
| `onSwitch` | `home` opens the home screen before switching, so no screen keeps a record of the workspace left; `stay` keeps it | `"home"`       |

`Workspace` is `{ id, name, description?, icon?, role?, permissions?, actions? }`; `description` is the second line
in the switcher, `icon` the square picture at the sidebar's head. `WorkspaceGrants` is `{ role?, permissions?,
actions? }`: what `grants()` answers, laid over what `list()` said of that workspace.

`setWorkspaces(null)` turns it off again (a test's tidy-up).

## What happens

1. Once a person is signed in, `list()` is read. While it is read, the shell shows its loader in place of the frame:
   every screen needs the open workspace, so none is drawn before it.
2. The workspace to open is the one **this tab** chose last (sessionStorage), else the one **this device** chose last
   (localStorage), while the person still belongs to it; else the first in the list. The choice is kept per account
   (`bb.workspace.<user id>`), so two tabs can stay in two workspaces and a new tab opens on the device's last one.
3. `grants(id)` is read for it, when the adapter has one. Then the frame is drawn.
4. A person with no workspace sees "You do not belong to a workspace yet" with Sign out; a list or grants that could
   not be read show the failure with Try again and Sign out.
5. Switching (the switcher, or `useCurrentWorkspace().switchTo(id)`) opens the home screen (unless `onSwitch: "stay"`),
   reads the new workspace's grants, remembers the choice and resets every cached read
   (`queryClient.resetQueries()`), since cached rows belong to the workspace that was left.
6. Signing out forgets the list; the remembered choice stays on the device.

The switcher is a heading and one entry per workspace, the open one ticked. It is **hidden when the person has only
one**. In the person's menu it comes first, above the product's own entries; at the sidebar's head it comes before
the switcher entries a product gives with `setSwitcherMenu`. With the context on, the sidebar's head names the open
workspace (with its `icon`) and the header bar's person button names it under the person, instead of the brand.

## Reading it

| Call                              | Where                    | Answers                                                                              |
| --------------------------------- | ------------------------ | ------------------------------------------------------------------------------------ |
| `useCurrentWorkspace()`           | a screen (React)         | `{ workspace, id, workspaces, status, role, switchTo }`, re-rendering on a change   |
| `currentWorkspaceId()`            | data code outside React  | the open workspace's id, or `null` before one is open                               |
| `workspacePath(template)`         | data code                | `template` with the id in place of `:workspace`; throws while none is open          |
| `useWorkspaceStore`               | advanced (zustand store) | `{ status, list, currentId, grants, error }`                                         |

A data adapter (a hand `CrudRepository`, a client over a product SDK, a wire flavour that injects a scope) reads the
id with `currentWorkspaceId()` or builds its paths with `workspacePath`:

```ts
import { currentWorkspaceId, workspacePath } from "@/auth/workspace";

const reviews = () => api.get(workspacePath("v1/scopes/:workspace/reviews")).json();
// in a query key, so a switch never shows another workspace's rows from the cache:
useQuery({ queryKey: ["reviews", currentWorkspaceId()], queryFn: reviews });
```

Put the id in every query key that depends on it: the reset on a switch drops the cache, but the persisted offline
cache is keyed by the query key too.

## Permissions per workspace

The open workspace's grants **join** the session's, and every gate reads the result: `useAuth().can()`,
`callerHolds()` (the engine's builders), a menu item's `permission`, `MenuItem.locked` through `lacks`/`useLacks`,
`<Locked>`, and a shell menu entry's `permission`. So the menu and the locks follow the role the person holds in the
open workspace, and change on a switch.

- `permissions` are taken as written (`entity:action`).
- `actions` (the service's names for allowed acts) go through the product's mapping (`setActionPermissions`, see
  [transport-adapters](transport-adapters.md#allowed-actions-as-permissions)); without a mapping each name is a
  permission as written, so `can("reply_review")` works too.
- A workspace that says neither leaves the session's grants alone.
- When the session sends no permission list (absent) and the workspace sends one, the workspace's list decides; when
  both send one, the person holds the union.

The role is on `useCurrentWorkspace().role`, for a screen that words itself by role.

UX only, as always: the service checks every call.

## Wiring a clone

1. In `src/<product>/configure.ts` (or wherever the clone makes its `set*` calls), call `setWorkspaces` with an
   adapter over the product's client, and `setActionPermissions` if the service answers allowed actions.
2. Build the product's paths with `workspacePath` (or read `currentWorkspaceId()` in its client), and key queries by
   the id.
3. Gate menu items and controls with permissions as usual; they now follow the open workspace.
4. Optionally `switcher: "sidebar"` for a rail frame whose sidebar head should carry it.
