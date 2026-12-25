# The menu registry

The engine renders every resource generically, but a few places need to know where a resource lives
in the product's navigation. They ask the **menu registry** (`src/menu/`), which a product fills in.
The engine never imports a product's menu.

## What asks, and what it needs

| Asker                               | Question                                     | Lookup                                                         |
| ----------------------------------- | -------------------------------------------- | -------------------------------------------------------------- |
| A record link or reference cell     | which app does this resource open under?     | `appOfKey(key)` → `app.id`                                     |
| A reference cell, a relation tab    | what is this resource called in the sidebar? | `findItem(app.id, key)?.label`                                 |
| Relation tabs                       | is there a screen to open?                   | `isUnmounted(key)` / `unmountedReason(key)`                    |
| The shell (rail, sidebar, overview) | the apps, their sections, the shelves        | `menuApps()`, `findApp(id)`, `itemsOf(id)`, `menuCategories()` |
| An app's page (`/<app>`)            | does it have an overview, or a first screen? | `appOverview(id)`, `landingItem(id, can)`                      |

## Shapes (`src/menu/types.ts`)

`MenuDefinition { apps, categories?, unmounted? }`. An app has `sections`; a section has `items`
(`{ key, label }`, `key` being the CRUD registry key) and an optional `kind` (`work`, `details`,
`setup`, `advanced`: whether it starts open).

An item may also be a **screen of the product's own**, one with no resource behind it (a settings
form, a report): give it a unique `key`, the path it opens as `to`, and optionally the `permission`
that shows it and an `icon`. Every place that links an item goes through `paths.item(appId, item)`
(`to` when present, else the resource's list) and `itemVisible(item, can, runs?)` (its own `permission`
for a screen, the resource's read permission for a resource; and, when the session names the modules the store
runs, the item's module: a resource's own, or a screen's `module`. `runs` is `useAuth().runs`; left out,
nothing is filtered by module. See [transport-adapters](transport-adapters.md)). The route itself is still yours: a
`createRoute` in `src/router.tsx` ([custom-screens](../guides/custom-screens.md)). Everything else on an app (`short`, `blurb`,
`category`, `preset`) is optional presentation.

A resource is in **one** app: when two apps list a key, the first listed owns it.

### Items that only some installations have (`when`)

An item may carry `when: () => boolean`, read every time the menu is drawn (the sidebar, the rail, an app's
overview) after its permission and module, so a condition that asks the server is never read for a person who may
not open the item. While it answers false the item is hidden from everyone; an app whose items are
all hidden leaves the rail. Use it for a screen that exists only where the server offers it (a plan page on a
host that has plans):

```ts
import { refreshMenuConditions } from "@/menu";

let hasPlans = false;
const plan = { key: "plan", label: "Plan", to: "/settings/plan", when: () => hasPlans };

// Later, once the server has answered:
hasPlans = true;
refreshMenuConditions(); // the shell draws again and reads every `when` afresh
```

The condition is a plain function, so the shell cannot see its answer change: call `refreshMenuConditions()`
whenever the facts it reads change. A component of the product's own that lists items can follow the same
signal with `useMenuConditions()`. A screen rule (`ScreenRule` in `menuGroups.data.ts`) takes the same `when`.

### Items shown locked (`locked`)

An item may carry `locked: () => boolean`, read each time the menu is drawn. Unlike `when` it never hides the item: the
sidebar, the rail, the search palette and the phone's tab bar (`TabBarItem.locked`) list it marked with a lock, muted,
with an accessible name that says it is locked. It still leads to its own address, where the product's route says
what is missing. `itemLocked(item)` and `appLocked(app, can, runs)` answer for a part of the shell that draws its own
list; `landingItem` opens an app on its first item that is not locked, else its first item.
For the same test on a control or a section of a screen, `lacks(can, …permissions)` and `<Locked>` ([shared-parts](shared-parts.md#locked-and-lock-a-control-the-person-may-not-use)) keep the item and its screen in agreement.

### What opening an app shows (`landing`, overviews)

Opening an app shows its **overview** when the product gave it one with `setAppOverviews` (needs-you tiles,
reports and quick actions: [app-overview](app-overview.md)). An app with no overview goes straight to the first
screen the person may see, replacing the app's address in the history, so no page only repeats the sidebar.
`landing: "first-item"` on an app (or its group in `menuGroups.data.ts`) does the same even when an overview
exists: for an app of a few screens such as settings. `landing: "overview"` is the default and changes nothing.

The router does it before the page loads: the `/$appId` route's `beforeLoad` asks `landingItem(appId, can)` and
redirects to `paths.item(appId, item)` when it answers one. A product with a router of its own keeps that line in
its app route.

## Giving the engine a menu

```ts
// src/main.tsx, before the first render
import { setMenu } from "@/menu";
import { PRODUCT_MENU } from "@/data/menu"; // the product's own curated menu

setMenu(PRODUCT_MENU);
```

The curated menu itself (labels, sections, shelves, the unmounted list with its reasons) is product
content and lives in the product repo.

## The signed-in person's own screen

The person's menu, at the foot of the icon rail, offers "My account" when the product gives that menu no
entries of its own ([shell](shell.md)). By default it opens their record in a resource named `user`; a product
with no such resource (its accounts are not a resource of this app) names a screen of its own, once at startup:

```ts
import { setAccountPath } from "@/menu";

setAccountPath("/settings/account");
```

`resetMenu` clears it. With neither a path nor a `user` resource, the menu holds only Log out.

## Signing up on the webapp itself

The sign-in page offers "Register" and the router serves `/register`, unless the product closes them: a product
whose accounts are made somewhere else (a platform that opens the workspace and its owner) calls, at startup,

```ts
import { setRegistration } from "@/auth/registration";

setRegistration(false); // or a function, read each time: () => !hostedByPlatform()
```

The link then goes from the sign-in page, and `/register` leads to sign-in. A product's own router keeps the same
redirect in its `/register` route (`registrationOpen()`).

## A panel beside the signed-out pages

The signed-out pages (sign in, register, verify the email, forgot the password) are one card on the app's ground by
default. A product whose design puts a panel of its own beside the form (a brand illustration, a line about who the
admin is for) names it at startup:

```ts
import { setAuthAside } from "@/features/auth/authFrame";

setAuthAside(BrandPanel); // a component; null for the single card again
```

The page then splits: the panel on the left (5 of 12 parts), the form on the plain surface on the right without a
card, and the logo is the panel's to show. Under 900px the panel steps aside and the logo returns over the form. The
email field's example address is the message `auth.emailPlaceholder` ("user@example.com"), for a product to word
in its own domain with `extendMessages`.

## The default

With no `setMenu`, the registry derives a menu once from the rule-based groups in
`src/crud/menuGroups.data.ts` (`deriveMenuFromGroups`): one app per non-empty group, its sub-groups
as sections, no shelves, nothing unmounted. A fresh clone therefore has a working menu with none
authored. The derivation reads the resource registry on use and builds again when resources are registered after it
was first read. `setMenu` belongs at startup; the registry itself arrives when the signed-in shell opens
(`loadResources`, see `docs/ARCHITECTURE.md` §5), so the pages before sign-in never read it.

A group in `menuGroups.data.ts` may list `screens` (`{ key, label, to, permission?, module?, icon?, when? }`): the
derivation adds them to the group's first section, after its resources, carrying `permission` and `module` to the
menu item, so a screen needs no `setMenu` to be hidden from a person who lacks them. A group is only listed when
it has at least one resource, so a group of screens alone needs one resource to carry them.

A resource can be listed under a condition too, through its rename entry in `names`: `{ key, label, when }` gives
the derived item that `when`, read each time the menu is drawn, for a resource only some installations use
(customer groups on a store that sells wholesale). Call `refreshMenuConditions()` when the facts it reads arrive.

```ts
names: ["chat", { key: "customer-group", label: "Customer groups", when: () => sellsWholesale() }],
```

A group's or subgroup's `names` may be a getter, for an order that follows a fact the product learns at run time (a
quote store leads with its quotes, a shop with its orders). The derived menu is built again each time
`refreshMenuConditions()` is called, so the getter is read afresh; a menu given with `setMenu` is never rebuilt.

```ts
get names() {
  return sellsByQuote() ? ["quote-request", "order"] : ["order", "quote-request"];
},
```

A subgroup may list `screens` too: they are listed under the subgroup's heading, after its resources, and a
subgroup of screens alone is still listed (its group needs one resource somewhere). A screen whose key the
group's or subgroup's `names` declares takes that place, so a heading can lead with a screen:

```ts
subgroups: [
  {
    label: "Store",
    names: ["store-profile", "warehouse"], // the screen first, then the resource
    screens: [{ key: "store-profile", label: "Store profile", to: "/settings/store" }],
  },
  {
    label: "Plan",
    screens: [{ key: "plan", label: "Plan", to: "/settings/plan", when: () => hasPlans }],
  },
],
```

## Rules

- The engine imports `@/menu`, never a product menu or a product-typed shape.
- A menu entry never names a key listed in `unmounted`.
- Lookups are indexed once per definition; call `setMenu` again (or `resetMenu` in a test) to rebuild.
- `resetMenu` forgets the overviews too; `resetAppOverviews` forgets only them.
