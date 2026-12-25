# Permissions & navigation

**Goal:** gate UI by permission, and control the sidebar menu.

## Permissions (RBAC) — backend-driven

Front-end RBAC is **UX only** — it hides buttons/menus the user can't use. The **backend is the
real authority**; every endpoint is validated there regardless.

There is **no static role→permission matrix** in the skeleton. Roles and permissions come from
the authenticated user's profile, fetched from the backend's `/api/v1/auth/me` endpoint
(`permissions?: string[]`). `src/auth/rbac.ts` exposes:

- **`Role`** and **`Permission`** — open `string` types, so any backend taxonomy fits. Example
  roles: `admin`, `editor`, `viewer`. A permission is conventionally `resource:action`
  (e.g. `user:write`).
- **`hasPermission(grantedSet, permission)`** — membership check against the user's granted
  permission set.
- **`humanizeRole(role)`** — title-cases a raw role name for display (e.g.
  `content_editor` → `Content Editor`).

`AuthProvider`'s `CurrentUser` is `{ id, name, email, role, roles, permissions?, contexts?, isOwner? }`,
built from the backend `/auth/me` response. `useAuth().can(permission)` checks it via
`holdsPermission`, and tells **absent from empty**: with NO permission list (a service too old to send
one) a caller who has a role is permitted everything (UX only, the backend still enforces every call);
with a list that is present, even an empty one, the list decides alone, so a role that grants nothing
hides everything. `useAuth().runs(module)` says whether the store runs a module, and
`user.isOwner` is the owner flag. Details:
[transport-adapters](../reference/transport-adapters.md).

Two more sources feed the same gates:

- **Allowed actions.** A service that answers the acts a person may do by name (`allowed_actions`) rather than
  `entity:action` permissions: the session adapter returns them as `actions`, and `setActionPermissions(map)`
  (`@/auth/actionPermissions`) says how each reads as permissions. Without a map each name is a permission as written.
- **The current workspace.** A product that scopes every route by a workspace (`setWorkspaces`,
  [workspace-context](../reference/workspace-context.md)) has the open workspace's grants join the session's, so the
  menu, `can()` and the locks follow the role the person holds in the workspace that is open, and change on a switch.

### Gating a resource

A descriptor carries `permissions`, one permission per action (`ResourcePermissions`, `src/crud/types.ts`):
`read`, `create`, `update`, `delete`, `restore`, `purge` (delete forever, from the trash) and the older
catch-all `write`, which stands in for `create`, `update` and `restore` where those are not named. `purge`
falls back to `delete`. `permissionFor(d, action)` (`src/crud/permissions.ts`) answers which one an action
needs; `useResourceAccess()` answers a component (`may(d, "create")`, `readable(d)`), `callerMay` and
`callerCanRead` answer plain functions. What the engine does with them:

- **Read**: the menu item, the route (`router.tsx`: a caller without it lands on the not-found screen inside
  the shell), search lookups, the inbox lists, a record's related collections (tabs and counts), overview tiles.
- **Create**: "New …" on the list and its empty state, the quick action in search, the create route, "Add
  child" and "Duplicate" in a row menu.
- **Update**: no field of the resource is editable for a caller without it (`editableFieldsOf`): list cells
  and the phone's edit sheet, bulk edit, the fields on the record, row "Edit", reordering. The record opens
  read-only.
- **Delete / restore / purge**: row and record Delete, the selection bar's Delete, Restore and Delete forever,
  and the trash's "Restore all" and "Empty trash".

- **A record's own moves** (`RecordAction`, `BulkAction`): a move names the `permission` it needs, and a caller
  without it is not shown it anywhere: not the record's buttons, not a list row's next move or ⋮ menu, not the
  selection bar, not the list's "next" line. A move that names none is open to whoever reaches the record. (The
  per-action `permissions` above gate the generic writes; a verb is the service's own route, so it names its own.)
- **A reference to another record** (`ReferenceValue`: the "linked to" part of a record's context, a reference
  field): when the caller may not read the target's list, nothing is asked of the service for it and no link is
  drawn; the short id stands.

Auto-derived descriptors get all six from the entity (`<entity>:read`, `:create`, `:update`, `:delete`,
`:restore`, `:purge`, the entity in snake_case, as the generated `permissions.ts` spells them: the mapping in
[transport-adapters](../reference/transport-adapters.md)). A resource config's own `permissions` export
**replaces** them whole, so an action it does not name is open. An action with no permission is open in the
UI; a session with no permission list is permissive for a role-holder, so a service that sends none loses
nothing. A permission list that is present decides alone: an empty one hides every action.

### Gating arbitrary UI

```tsx
import { Gate } from "@/crud/Gate";
<Gate permission="user:write">
  <Button>Invite user</Button>
</Gate>;
```

`useAuth()` (`src/auth/AuthProvider.tsx`) also exposes `can(permission)` and the current `user`.

## Navigation & the sidebar menu

The engine asks the **menu registry** (`src/menu/`, [menu-registry](../reference/menu-registry.md))
where a resource lives. A product supplies its menu with `setMenu()`; with none, a default is
derived from the rule-based groups in `src/crud/menuGroups.data.ts`.

- **Menu:** apps `{ id, name, short?, blurb?, category?, preset?, sections }`; each section holds
  items `{ key, label }`, where `key` is a resource registry key. `unmounted` lists resources whose
  route the service does not mount, each with the reason.
- **Classification:** `src/crud/entityRoles.data.ts` marks entities that live inside a parent record
  (tab, line, system) so they stay out of the menu. An entity absent from it is a menu entity. It
  ships empty: a product fills it in as its schema grows.
- **Shell:** `src/components/AppLayout.tsx` renders the icon rail (the apps) and the sidebar (the open
  app's sections) from the registry; items the caller may not read are dropped. Its menus and counts are
  extension points: see [shell](../reference/shell.md).

### Move or add a resource

Edit the product's menu (or, for the derived default, the group rules in `menuGroups.data.ts`):
move the item's line to another section or app, or add one. Nothing else changes.

### Guarding a screen of the product's own

Hiding a menu item does not stop a pasted address. A custom route guards itself in `beforeLoad` with
`requirePermission(permission, module?)` (`src/auth/routeGuards.ts`): a caller without the permission gets the
not-found screen inside the shell, as if the page did not exist. In a store that does not run the module the same
screen says so as a hint ("<Module> is not switched on here"): the guard throws `moduleNotFound(module)`, whose data
`NotFoundPage` reads.
`assertMayOpen(context, permission, module)` and `mayOpen(context, permission, module)` are the same check for a
guard that does more. The permission a screen's menu item names (`MenuItem.permission`, `ScreenRule.permission`,
`ShellMenuItem.permission`, `TabBarItem.permission`) is the one its route should name, so the item and the deep
link agree.

```ts
const planRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: "/settings/plan",
  component: PlanPage,
  beforeLoad: requirePermission("tenancy.limits.view", "tenancy"),
});
```

### Routes

Defined in `src/router.tsx`; paths are built with `src/paths.ts`.

- `/login`, `/register`, `/forgot-password`, `/verify-email` — public. `/reset-password` takes a mailed link's
  `?token=&email=`, or, in the emailed-code mode (`setPasswordResetMode("code")`), the address and the code typed on
  the page ([transport-adapters](../reference/transport-adapters.md#forgotten-password-a-link-or-an-emailed-code)).
- `/` — the apps; `/$appId` — an app's overview.
- `/$appId/$resourceId` — the resource list; `…/new` — create; `…/$recordId` — the record.
- An unknown app, or a resource the app does not list, is rejected in the route's `beforeLoad` and
  renders the not-found page inside the shell. So is a resource whose `read` permission the caller lacks (or whose
  module the store does not run), and the create screen of one whose `create` permission they lack. An app id may not
  collide with a product page (`RESERVED_SEGMENTS`).
- Features still being built (saved list views that are not stored yet) show only in dev or when
  `VITE_SHOW_DRAFTS=true`; see `SHOW_DRAFTS` in `src/lib/config.ts`.
