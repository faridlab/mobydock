# The shell

The frame around every screen. It has no header. The parts, from left to right:

1. **The icon rail** (`src/components/shell/Rail.tsx`). From top to bottom:
   - the product's tile, which leads home
   - one button per app, in runs of one function with a thin line between runs
   - at its foot: the inbox, any app placed there, and the person's avatar
2. **One card** holding:
   - **the sidebar** (`AppSidebar.tsx`): the workspace's name and the search at its head, then the open app's
     screens grouped by section; an app none of whose screens the caller may open (a deep link) shows no name
     over nothing
   - **the screen** itself

On a phone (below `sm`) the rail and the sidebar move into a drawer, opened from a bar above the screen. In the
drawer the rail wears the app names beside its icons (`<Rail labelled />`, a run headed by its group's name) and is the
one list of apps, so the sidebar does not list the apps again on the home screen (`<AppSidebar homeApps={false} />`):
each app appears once, with its name.

On the home screen the drawer is one column instead: the sidebar, listing the apps in their groups, with the person's
menu at its foot, since a rail beside it would name nothing more.

The drawer is as wide as the screen less a 24px gutter, up to 360px (`DRAWER_SIZE` in `AppLayout.tsx`), so a 375px phone
never overruns it. The rail beside the sidebar is as wide as its longest name needs, between 112px and 44% of the
drawer; a longer name wraps to a second line and then ends in an ellipsis. The sidebar takes the rest and may shrink
below its content, so a long workspace name ends in an ellipsis. Names are written out in the drawer, and nothing
hovers on a phone, so the rail shows no tooltips there (nor on any touch device, `useTouch`): one would only pop up
under the finger that opened the drawer.

The skeleton draws all of it and knows none of its content. A product fills it in through the extension points
below, once at startup in `src/main.tsx`.

This frame (rail + sidebar card) is the **default layout**, not the only one. A product picks another frame with
`setLayout` (section 11); the extension points below fill the content of whichever frame it picks. A product whose
design needs a frame no preset draws adds it here as a new product-neutral preset built from the same shell parts,
with this frame staying the default (see `CLAUDE.md` §1.1).

## 1. Extension points

| Call                                   | Module                | Fills                                                                                                                                                                                           |
| -------------------------------------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `setMenu(definition)`                  | `@/menu`              | the apps on the rail and the screens in the sidebar ([menu-registry](menu-registry.md))                                                                                                         |
| `setProductMark({ label, src? })`      | `@/shell/mark`        | the rail's top tile: the product's square logo; a house without one                                                                                                                             |
| `setLayout(preset)`                    | `@/shell/layout`      | the frame around every screen: `rail` (default) or `sidebar-header` (section 11)                                                                                                                |
| `setFocusedRoles(map)`                 | `@/shell/focus`       | roles held to one screen, by role name; they get a bare frame and every address leads to it (section 12)                                                                                        |
| `setRouterHistory(mode)`               | `@/lib/routerHistory` | how addresses are written: `browser` (default) or `hash` (`/#/…`), for a host with no fallback to `index.html`                                                                                  |
| `setHomeEntry({ label })`              | `@/shell/mark`        | the row at the top of every sidebar that leads home ("Dashboard"); "Home" by default                                                                                                            |
| `setAppGroupNames({ group: name })`    | `@/shell/mark`        | the headings of the home screen's groups of apps, one per `railGroup`                                                                                                                           |
| `setWorkspaces(options)`               | `@/auth/workspace`    | the current workspace and its switcher (the person's menu or the sidebar's head, hidden with one), for a product that scopes every route by a workspace ([workspace-context](workspace-context.md))                     |
| `setSwitcherMenu(entries)`             | `@/shell/menus`       | the top of the workspace's menu: its details, shortcuts, the workspaces to switch to                                                                                                            |
| `setWorkspaceMenu(entries)`            | `@/shell/menus`       | the rest of the workspace's menu: its settings and other actions                                                                                                                                |
| `setUserMenu(entries)`                 | `@/shell/menus`       | the person's menu, between their name and Log out                                                                                                                                               |
| `setLogoutConfirm(on)`                 | `@/shell/menus`       | Log out asks first ("Log out? You will need to sign in again…", messages `shell.user.logoutConfirm.*`); off by default                                                                          |
| `setAccountPath(path)`                 | `@/menu`              | "My account" in the person's menu, when the product gives that menu no entries                                                                                                                  |
| `setInboxLabels({ messages })`         | `@/shell/menus`       | what the inbox's "Messages" tab is called: a text, or one per language (`{ en: "Chats", id: "Obrolan" }`); the tab itself stays (section 4a)                                                    |
| `setInboxMessages(source)`             | `@/shell/menus`       | the inbox's "Messages" tab read from a hook of the product's own, for a chat that is not a resource (section 4a)                                                                                |
| `setInboxNotifications(source)`        | `@/shell/inboxNotifications` | the inbox's "Notifications" tab read from endpoints of the product's own: unread count, mark read, mark all read, a timer, and a message for what arrives (section 4a) |
| `setInboxBadge({ style, … })`          | `@/shell/menus`       | how the bell says something is unread: a dot (default), or a red number of the unread notifications (`useNotifications`, a product count, else the latest ten) plus `useExtra` (section 4a)     |
| `setAppearanceChoice(on)`              | `@/shell/menus`       | whether the person's menu has Appearance (System, Light, Dark; on by default, off keeps the interface light) ([appearance](appearance.md))                                                      |
| `setAppOverviews({ app: overview })`   | `@/menu`              | what opening an app shows: needs-you tiles, reports, quick actions ([app-overview](app-overview.md))                                                                                            |
| `setMenuCounts({ key: hook })`         | `@/shell/counts`      | a live number beside a sidebar item, read by a React hook                                                                                                                                       |
| `setSearchedResources([names], opts?)` | `@/shell/search`      | the resources whose records the search palette looks up as you type (a few: orders, products); screens only without. `opts.screensFirstBelow`: list screens first for a query shorter than this |
| `setQuickCreates([names])`             | `@/shell/search`      | the resources whose "New …" the palette offers before anything is typed; absent: those `setSearchedResources` names                                                                             |
| `setSearchSources([sources])`          | `@/shell/search`      | places the palette looks up that are not a registered resource: each a `find(query)` over a service route the product reads by hand, with a group heading, an optional icon and `allowed()`; one lookup per pause in typing, never kept in the offline cache. A menu item with a `to` is listed among the screens |
| `setHomeScreen(Component \| null)`     | `@/shell/home`        | the screen `/` opens, in place of the apps page; `null` brings the apps page back                                                                                                              |
| `setTabBar([items])`                   | `@/shell/tabBar`      | the phone's bottom tab bar: up to four screens, then "More", which opens the drawer (section 10)                                                                                                |
| `setTermsUrl(url)`                     | `@/auth/registration` | the link on the register page's terms checkbox                                                                                                                                                  |

A person whose account was removed from the workspace while their session was open lands on a screen that says
so (the service gave the account no role here) instead of "nothing to see here" on every page. It offers to sign
out and, where the product names a page, to switch workspace: `setSwitchWorkspaceTarget(() => address | null)`
from `@/shell/noMembership`. Without it the screen offers only to sign out.

## 2. The workspace's one menu

Everything about the workspace sits in **one** menu, opened from its name at the head of the sidebar. The
switcher entries come first, then a line, then the workspace entries. Neither the rail nor anything else
repeats the workspace. With no entries at all, the name is plain text.

## 3. Menu entries (`ShellMenuEntry`)

- **An item**: `{ key, label }`, then any of:
  - where it goes: `to` (a route) or `href` (another address), or `action`: what choosing it does, for a
    destination known only at the click (another workspace's admin opened signed in, with `openSignedIn`)
  - `newTab`: with `href`, opens the address in a new tab so the person keeps their place (help pages, a chat)
  - `search`: the search parameters of `to`, to open a screen in a state (`{ invite: 1 }` opens the team screen
    with its invite dialog)
  - how it looks: `icon`, `description` (a second line), `checked` (the current one)
  - `soon`: planned, shown greyed out with a "Soon" tag, does nothing
  - `children`: a submenu
  - `useChildren`: a submenu read live by a React hook while the menu is open, such as the workspaces a
    person belongs to; `children` stand in until it answers
  - `useCount`: a live number beside it
  - `when`: shown only while this answers true
  - `permission`: the permission the person must hold; `module`: the module the store must run.
    Both are read from the session each time the menu opens (`visibleEntries`), so a menu entry hides the way a
    sidebar item does. An entry with neither is never hidden for that reason; a submenu whose entries are all
    hidden goes too.
- **A divider**: `{ key, divider: true }`
- **A heading**: `{ key, heading }`
- **A card** of facts that are read, not chosen: `{ key, card: { title, lines } }`. A line can be a link.

A menu can be an array or a function that answers one when the menu opens, for labels known only at run
time. `visibleEntries` reads the conditions and drops:

- an empty submenu
- a divider that would open or close a menu, or follow another divider

## 4. The rail

- **Order and gaps.** An app's buttons follow the menu's order. `rail: "foot"` on an app (or on a group in
  `menuGroups.data.ts`) moves its button to the rail's foot. `railGroup` names the function an app belongs
  to; consecutive apps of one group form a run, and a line separates runs.
- **The selected app** is the raised white tile. So is the product's tile, which is raised at all times.
- **A short window.** The apps scroll between the product's tile and the foot (`.railApps`); the foot (the inbox,
  foot apps and the person's avatar) never scrolls away, so it stays reachable on a window under about 500 px tall.
- **A locked app.** An app whose every listed screen is `locked` (`appLocked`) is drawn muted, with a small lock
  over its button and a name that says it is locked.
- **The dev query tools.** In development only, TanStack Query's devtools button is a 12 px dot at the left foot,
  in the strip under the person's avatar, so it covers neither the rail's bell and avatar nor a page's own
  actions. It is not drawn on a phone-width window or in a build (`QueryDevtools.tsx`).

### 4a. The inbox

The bell at the rail's foot (on a phone, also in the bar over the screen, since the rail is folded into the drawer) opens a panel (a full-screen sheet on a phone) with two tabs: Notifications and Messages.
Each lists the latest 10 records of the product's notification or message resource, found in the registry by name
(`notification`; `message`, `conversation`, `chat` or `thread`), with a "See all" link. A tab with nothing to show says
so with a mark, a title and one short sentence of what will turn up there ("New activity on your account shows up
here." / "Conversations show up here when someone writes to you."; `shell.inbox.noNotificationsHint`,
`shell.inbox.noMessagesHint`). A product that knows its chat by another name renames the tab with
`setInboxLabels({ messages: "Chats" })` (or one name per language; a language it names nothing for keeps "Messages" /
"Pesan"). The tab is never removed.

A product whose chat has endpoints of its own (not a resource of the engine) gives the tab its own source with
`setInboxMessages({ useFeed, seeAllTo, plural?, permission? })` from `@/shell/menus`. `useFeed` is a hook answering
`{ items, total?, loading?, error? }`, each item `{ key, title, body?, at?, unread?, to }`, newest first; it is called
only while the panel is open and only for a person who holds `permission`, so a person without it sees the empty tab
and the service is never asked. "See all" opens `seeAllTo` and names them with `plural` ("See all chats (12)"). A
source that fails says "The messages could not be loaded." / "Pesan tidak dapat dimuat." in the tab.

A product whose notifications have endpoints of its own (not a resource of the engine) gives the Notifications tab a
source with `setInboxNotifications({ load, markRead, permission?, pollMs?, seeAllTo?, plural?, toast? })` from
`@/shell/inboxNotifications`:

- `load()` answers `{ items, unread, total? }`, each item `{ key, title, body?, at?, unread, to?, type?, data? }`,
  newest first. `unread` is the count over all of them, not only the page, and is what the bell says (with
  `setInboxBadge({ style: "count" })` a red number, else the dot). A source replaces `useNotifications` and the
  resource read.
- `to` is a route, or a function that finds the route when the row is clicked (a notification that names a record by
  its number needs a read to learn the record's id). A click marks the row read, then opens `to`; a row without `to`
  only marks itself read and the panel stays open.
- `markRead(keys?)` marks those read; no keys means all. The panel shows "Mark all as read" while something is unread
  (`shell.inbox.markAllRead`), and marks rows read in the cache at once, undoing it if the call fails. An unread row
  carries a dot beside its time.
- The page is read again every `pollMs` (default 30 seconds; 0 for no timer) while the tab is in front. A hidden tab
  does not read, and reads again when it returns.
- `toast(item)` answers `{ title, message?, to? }` (or nothing) for an unread notification that arrived after the app
  opened; the skeleton shows it as a message that opens `to` and marks the notification read when clicked. What was
  already there when the app opened is never announced, a notification is announced once however many bells are on the
  page, and at most three are shown at a time. The skeleton knows nothing of what a notification is about: telling a
  new order from a low-stock warning is the product's `type` and `toast`.
- A `toast` that answers `sound: true` also asks for the notification sound, once however many messages arrive
  together. The sound is off until a person switches it on, is kept in this browser (`bb.notificationSound`, not
  the account), and is a short two-note WebAudio chime with nothing to download. Nothing plays before the person's
  first click, key or tap (a browser keeps the page silent until then), and a browser that blocks playback is
  silent, never an error. A product places the switch with `NotificationSoundSwitch` (from `@/components/shared`) on
  its settings page; turning it on plays the chime once as a preview. `@/lib/notificationSound` has the plain
  functions (`getNotificationSound`, `setNotificationSound`, `playNotificationSound`).
- Without `permission` held, the tab is empty and the service is never asked. "See all" shows only when `seeAllTo` is
  given.

By default the bell carries a small dot while something is unread, and how much is told inside the panel. A product
that wants the number on the bell calls `setInboxBadge({ style: "count", useExtra })`: the bell becomes an outlined
square button with a red pill over its corner, counting the unread notifications plus what `useExtra` returns, a React hook called on every render of the bell (a product's unread
chats, whose tab sits in the same panel). The notifications are those unread among the latest ten the panel reads,
or, when the product gives `useNotifications` (a hook answering its own count, from a service endpoint), that
count, which covers them all. The pill hides at zero; the button's name says the number ("Inbox, 4
unread").

A product that draws the panel itself (its own tabs, its own items) gives a component with
`setInboxPanel(Panel)` from `@/shell/menus`. The component gets `onClose` (call it when a row leads somewhere) and
`sheet` (true when it fills a phone's screen); the bell, its number and the popover (400px wide for a product's own
panel) or the phone sheet stay the skeleton's. `setInboxPanel(null)` restores the two default tabs.

## 5. The sidebar

- **Width.** It opens at 288 px. A drag on its right edge sets the width between 220 and 420 px:
  - the arrow keys move it 16 px at a time, or 48 with Shift
  - Home and End jump to the narrowest and widest
  - a double-click puts the default back

  The width is kept in this browser (`bb.sidebar.width`).
- **Sections.** A section with a heading folds away, and the browser remembers which ones are folded
  (`bb.sidebar.collapsed`). A single section, or one named like its app, has no heading.
- **The full menu** (`AppSidebar all`, drawn by the `rail-full` preset, section 11). Every app the caller may list
  is shown at once, one after the other under its own heading with its sections and screens open; the apps at the
  rail's foot come last. A person may fold an app's group away, and the browser remembers which
  (`bb.sidebar.groupsCollapsed`); a group starts open. A screen that is `locked` stays listed, muted, with a lock at
  its end and no row menu, and opens its own address (`menu-registry.md`, "Items shown locked").
- **Home.** Every sidebar starts with the row that leads home, named by `setHomeEntry`. On the home screen the
  sidebar lists the apps in their rail groups, each under the name `setAppGroupNames` gives it; the apps at the
  rail's foot come last. A group of one app named like its heading has no heading.
- **Pins and the row menu.** On hover or keyboard focus a screen's row shows one control, a "…" menu, in place of
  its count (on a touch screen it always shows): pin or unpin the screen, open it in a new tab, copy its
  link (with the app's base path). Pinned screens, from any app, are listed under the way home, at most 12, kept in
  this browser (`bb.sidebar.pinned`); a pin whose screen the menu no longer offers is not shown.
- **Title.** The workspace's name, and under it the brand's `subtitle` (what kind of workspace it is), when the
  page's `app-brand` tag carries one.

## 6. The record panel

A row of a list (or of a record's related list) opens its record as a tab of the panel beside the screen
(`src/components/shell/RecordPanel.tsx`, state in `src/shell/panel.ts`). The panel is its own card, 408px wide,
its left edge dragged between 360 and 640px; on a phone it slides in from the right.

- **Tabs.** A record opens once however often it is chosen; at most 8 are open, and a ninth closes the oldest.
  The tabs, the one in view, whether the panel is folded and its width are kept in this browser, so they follow
  the person across screens and reloads. A tab is named by its record once read (shortened in the middle, so
  names that differ at the end stay apart), and by its kind and a short id until then.
- **Reading.** The tab in view is the record preview: its fields, actions and context, with J and K stepping
  through the list it was opened from while that list is on screen, and "Open record" for the record screen.
- **Folding.** "Hide panel" folds it away; a toggle at the screen's bottom right, with the number of open
  records, brings it back. Opening a record shows it again. A bar floating over the foot of the screen (a pinned
  save bar, a phone's sticky action bar) says how tall it is (`useFloatingBars` in `src/shell/floatingBars.ts`,
  reported by `StickyActionBar` whenever it is not in the page's flow), and the toggle rises above the tallest one
  (`toggleBottom`) so the bar never covers it.
- **Standing aside.** A screen that needs the whole column (the create form, a `SettingsPage` and its save bar)
  folds the panel while it is on the page and brings it back when it goes, if the panel was open when the screen
  opened (`useFoldRecordPanel` in `src/shell/useRecordPanel.ts`). The records stay among the tabs. A panel the
  person had already folded is left as it was. `useRecordPanelBeside()` says whether the panel stands beside the
  screen at this width (`PANEL_BESIDE_QUERY`, 48em); where it only slides in, a control that keeps a record
  beside the list (the quick-look button) is not drawn.
- **"Open another".** Opens the search: a record found there (from the resources `setSearchedResources` names, by
  each one's own list search, after two characters and a pause in typing) opens as a new tab; a screen chosen there
  opens, and its rows open as tabs.

A list tells the panel its rows with `usePanel.getState().setSiblings(resource, ids)` and opens one with
`open(resource, id)`.

## 6a. Installing the app (`paths.installApp`)

`/install-app` is a screen for any signed-in person: the browser's own install dialog when the browser has
offered it (Chrome and Edge), and short steps for iPhone and iPad, Android and a computer, the person's own
device first. `main.tsx` calls `watchInstallPrompt()` (`@/lib/pwa/installPrompt`) at start, because the browser
announces the dialog once and early. A product opens the screen from a menu entry (`to: paths.installApp`) and
may hide the entry while `isInstalledApp()` is true. Safari on iPhone and iPad offers no dialog, so the steps are
the only way there.

## 7. Opening another workspace's admin signed in

A product whose workspaces each serve their own admin (another host, so another site to the browser) can move a
person between them without a second sign-in, where the backend hands sign-ins over (the session adapter's
`handover`). `openSignedIn(url, workspaceId)` from `@/auth/handover` asks for a
one-time code at the click and opens `url` with it in the fragment (`#handover=…`); the admin it lands on trades
the code for its own token on start, before the session is checked, and takes it out of the address. Without the
capability, or when the code is refused, the other admin simply asks for a sign-in.

## 8. The search palette, loading and empty

- **Palette** (`SearchPalette`, opened with Mod+K or `openPalette()`): the records found (one section per resource
  `setSearchedResources` names) and the screens, each section headed in small capitals; a footer names the keys.
  Tab moves the selection to the next section's first entry, Shift+Tab to the one before; ↑ ↓ move, ↵ opens, Esc
  closes (the footer is left out on a touch screen, which has no keys to press). Before anything is typed it shows **Recently opened** (the last five screens and records, kept in this
  browser as `bb.recents`) and **Quick actions** (the "New …" of the resources `setQuickCreates` names, else of those
  `setSearchedResources` names, for a caller who may create them), not every screen A to Z; a person with neither
  sees the screens. Typed, it lists the matching screens and the records found. Records lead the screens by default;
  `setSearchedResources(names, { screensFirstBelow: 4 })` lists the screens first while the query is shorter than
  that, where "or" means the Orders screen and not an order.
  The palette follows the caller's permissions like the sidebar: it lists only the screens the menu offers them
  (`itemVisible`: read permission held, module run, `when` true), looks records up only in resources they may read
  and whose module runs (no request goes to one they cannot), leaves a recent entry out once its screen is closed
  to them, and offers a "New …" only to a caller who holds the resource's `create` permission.
- **Loading.** A place whose content is on its way shows `SkeletonLines` (pale bars of varied length, a busy
  status for assistive tech), not a spinner: the record preview, the record screen, child lists.
- **Empty.** `EmptyState` is a small icon tile, a title naming what goes there, a sentence on how it gets there and
  at most one action.

## 9. Rules

- A product's words, routes and counts go through these extension points, never into the shell's files.
- A new kind of shell content gets an extension point here first; a clone never patches the shell.

## 10. The phone's bottom tab bar

A product names the few screens a person goes to all day (`setTabBar`); the bar adds "More" last, which opens the
drawer with the rail and the sidebar. Each tab's live number is its menu count (`setMenuCounts`, the same key), an
amber pill only when it is not zero.

- It shows only under 640px (`TAB_BAR_QUERY`), as a row under the screen, not over it: the screen's scroll area
  ends above it, so no page loses its foot, and a pinned save bar rests on it. It leaves room for the home
  indicator (`env(safe-area-inset-bottom)`), and sets `--bb-tab-bar` to its height while it shows, which the
  toasts and the record panel's button rise by.
- It steps aside while the person types (focus in a field that raises the keyboard, or the visible page shrunk
  under one), and while a screen holds it away with `useHideTabBar(id, hidden)`. `MasterDetail` does so while an
  item fills a phone's screen (an open conversation), whose own composer needs the foot of the screen.
- A tab may carry `permission` and `module` (the same meaning as on a menu item). The bar draws only the tabs the
  caller may use, so a person without chat has no Chat tab and its count (`setMenuCounts`) is never asked; with
  every tab hidden no bar is drawn. `visibleTabs(items, grants)` is the filter. A tab may also carry `when`, a
  function read each time the bar is drawn, for a product whose permissions are not the session's grants.
- A tab may carry `onPress` instead of `to`: it is then a button that does something (opening the search) and is
  never the tab in use.
- The tab of the screen in view is marked (the longest `match` prefix wins; "/" matches home only). On a screen
  under none of them, "More" is marked.

## 11. Layout presets (`setLayout`)

The frame is chosen once at startup, before the first render: `setLayout("sidebar-header")` from `@/shell/layout`.
`AppLayout` draws the chosen frame (`frameOf(preset)`); a name the skeleton does not know keeps the default.

| Preset           | The frame                                                                                                                                                                    |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rail` (default) | sections 1 to 10 above: the icon rail on the ground, one card holding the app's sidebar and the screen, no header                                                            |
| `rail-full`      | the `rail` frame, but the sidebar lists every app and every screen at once, each app under its own heading and open (folded groups kept in `bb.sidebar.groupsCollapsed`); a screen the caller may not open is listed locked (`MenuItem.locked`); on a phone the drawer is that list alone, scrolling, with the person's menu at its foot |
| `sidebar-header` | a labelled sidebar (240px) beside a column holding a header bar (68px) over the screen; the record panel beside that column (`src/components/shell/SidebarHeaderLayout.tsx`) |

The `sidebar-header` frame, from left to right:

- **The labelled sidebar** (`NavSidebar`): the product's wide logo at its head, leading home (`setProductMark({ wordmark,
  darkWordmark })`; without one, the square `src` and the `label`), the way home (`setHomeEntry`), then every app the
  caller may open, by name with its icon. The open app is marked in the selection's colours (`--bb-sel`,
  `--bb-sel-wash`) and, when it has more than one screen the caller may open, lists them under it with a dot, in its
  sections' order; sections are headed only where the app has several. An app with one screen leads straight to it
  and lists nothing. Apps placed with `rail: "foot"` sit at the sidebar's foot. A live number beside an app comes
  from `setMenuCounts` under the **app's id**; beside a screen, under its key, as in the default frame. The open app's
  count is a pill in the selection's colour (`--bb-sel`), the others quiet (`--bb-chip`); a product that wants
  every count as one badge colour sets `--bb-menu-count-bg` and `--bb-menu-count-color`.
- **The header bar** (`HeaderBar`): the search box on the left (it opens the same palette, `GlobalSearch fill`), the
  inbox (`InboxMenu`, opening below the bell) and the person on the right (`UserMenu placement="header"`: the avatar,
  their name, and under it the workspace's name and subtitle from the page's brand).
- **The screen**, padded 28px / 32px, and the record panel, the search palette and the phone's tab bar exactly as in
  the default frame.

On a phone (below 48em) the sidebar folds into a drawer opened from a button at the start of the header bar, the
person shows as their avatar alone, and the screen's padding narrows.

Nothing of a product's look is in a preset: colours, type and logo stay tokens (`tokens.css`) and `set*` calls.

## 12. A role held to one screen (`setFocusedRoles`)

A role that does one job from a phone (a courier on the road, a counter clerk) needs the screen and nothing that leads
away from it. The product names those roles once at startup, with the screen each lives on:

```ts
import { setFocusedRoles } from "@/shell/focus";

setFocusedRoles({ driver: { path: "/my-work" } });
```

A person who holds at least one role, every one of them focused, is held to that screen (`focusFor(roles)`):

- `AppLayout` draws `FocusedFrame` in place of the chosen layout preset: a slim bar with the workspace's mark and name and
  the person's menu (`UserMenu bare`: their language, their look and Log out, with no product entries and no account
  screen), and the screen under it. No rail, sidebar, tab bar, search palette or record panel.
- The protected route sends every other address to the screen (`focusRedirect`), the start page and a deep link
  included, so a sign-in lands there without the product writing a landing rule.
- A person who also holds a working role keeps the whole shell.
- A role given `account: true` may also open the person's own account screen (`setAccountPath`): the menu offers it,
  the route lets it through, and a Back button above it leads to the role's screen.

It is a convenience, never the guard: the service refuses what a role may not do, and the screen's own route still
checks what it needs.

`PhotoCapture` (`@/components/form/PhotoCapture`) is the field such a screen takes a proof with: a large "Take a photo"
button that opens the rear camera (`accept="image/*" capture="environment"`), a smaller way in from the gallery, the
thumbnail with "Take it again" and "Remove", and the picture made smaller (`resizeImage`) before it is handed over.
