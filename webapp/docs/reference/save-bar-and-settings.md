# One save per page: save bar, leave warning, settings sections, section index

A page made of several cards (a settings page, a long editor) saves through **one** bar. The bar appears at
the foot of the content column only when something changed ("3 unsaved changes · Discard · Save", in
Indonesian "3 perubahan belum disimpan · Batalkan · Simpan"), and the page warns before the person leaves with
changes unsaved. Cards carry no save button of their own. Drawers and dialogs are not part of this: they keep
their own button and save on their own.

```ts
import {
  SettingsPage,
  SettingsSection,
  SectionIndex,
  SaveScope,
  SaveBar,
  useFormSaveSection,
  useSaveSection,
  useSaveScope,
  useSectionAnchor,
} from "@/components/shared";
```

## 1. Where things are

| Part                                                                                    | Source                                    |
| --------------------------------------------------------------------------------------- | ----------------------------------------- |
| The registry (pure TypeScript): `createSaveStore`, `SectionInvalidError`                | `src/components/save/saveStore.ts`        |
| `SaveScope`, `useSaveSection`, `useFormSaveSection`, `useSaveScope`, `useSectionAnchor` | `src/components/save/SaveScope.tsx`       |
| `SaveBar`, `SaveBarSecondary`, `DISCARD_ASKS_FROM`                                      | `src/components/save/SaveBar.tsx`         |
| `SettingsPage`, `SettingsSection`                                                       | `src/components/save/SettingsPage.tsx`    |
| `SectionIndex`                                                                          | `src/components/save/SectionIndex.tsx`    |
| `askChoice` (the leave dialog's three answers), `openConfirm` (Discard's question)      | `src/components/confirm.tsx`              |
| Words (area `shared`: `shared.save.*`, `shared.leave.*`, `shared.index.*`)              | `src/lib/i18n/messages/{en,id}/shared.ts` |

## 2. A settings page

```tsx
function StoreProfilePage() {
  const store = useStoreProfile(); // the screen's own query
  return (
    <SettingsPage
      title="Store profile"
      sub="How buyers see the store."
      loading={store.isPending}
      error={store.error}
      what="the store profile"
      onRetry={store.refetch}
    >
      <SettingsSection title="Identity" description="Name, tagline, logo and browser icon.">
        <IdentityForm profile={store.data} />
      </SettingsSection>
      <SettingsSection title="Contact" description="How buyers reach the store.">
        <ContactForm profile={store.data} />
      </SettingsSection>
    </SettingsPage>
  );
}

function IdentityForm({ profile }: { profile: StoreProfile }) {
  const form = useForm({ defaultValues: pick(profile, ["name", "tagline"]) });
  useFormSaveSection(form, { onSave: (values) => api.updateStore(values) });
  return <TextInput label="Store name" {...form.register("name")} />;
}
```

`SettingsPage` is `Page` (heading, width `wide` by default) wrapped in a `SaveScope`, with the `SaveBar` last in
its body. `loading` shows the sections' shape (skeleton rows); `error` shows `LoadError` with `onRetry` in place
of the sections.

`SettingsSection({ id?, title, description?, aside?, label?, indexLabel?, layout?, loading?, error?, what?, onRetry? })`:

- **Two columns at 840px of its own width** (`SETTINGS_TWO_COLUMNS`, low enough for a 1280px laptop with the sidebar open): the title and one line of explanation on
  the left (a third), the card on the right. Below that, the title sits above the card. The width is the
  section's, measured before the first paint and on every resize, so the layout follows the room the page has
  (a sidebar, a record panel), not the window. It is exposed as `data-columns="1|2"`.
- `aside` goes under the explanation: a link to help, a status pill.
- `layout="stacked"` puts the title and description in the card's own header instead: a long editor's column
  of cards.
- `indexLabel` is a shorter name for the section index only ("Info" for "Product information"), so the index's
  200px column never cuts a name short. The card keeps its full title, and `label` (or the title) still names the
  section everywhere else.
- `loading` and `error` stand in for one card that loads its own data (a `FormSkeleton`, a `LoadError`).
- `readOnly` (and `readOnlyMessage`) is for a caller who may read the part but not change it: a line at the top of
  the card says so ("You can read this part but not change it"), its controls are off, and what it registers
  never counts as a change. `SettingsPage` takes the same `readOnly` for the whole page: one line over the
  sections (a section inside adds none), no save bar. Both are the shared `ReadOnlyScope`
  ([shared-parts](shared-parts.md)); a `RowsEditor` inside leaves out its Add and Remove buttons.
- A save section inside it registers **without an id**: it takes the section's id and its title as its name.
  Two savers in one section each give their own `id`; they still show under that section.
- When a save in the section fails, the top of its card says why ("Not saved: …", a red dot and words) and the
  section carries `data-failed`.

## 3. Sections: what holds edits

Any part of the page that holds edits registers with the scope. A section says whether it is dirty and how
many changes it holds, and hands over how to save and how to put it back.

### With react-hook-form

```ts
const status = useFormSaveSection(form, {
  id: "contact", // optional inside a SettingsSection
  label: "Contact", // optional inside a SettingsSection
  order: 2, // optional
  completeness: { missing: 1 }, // optional, for the section index
  onSave: (values) => api.updateContact(values), // may return the saved values
});
```

- Dirty comes from `formState.isDirty`; the change count is the number of changed fields (`dirtyFields`).
- Save runs `handleSubmit`. An invalid form does not call `onSave`: the section fails with "Check the
  highlighted fields." and the fields show their own errors.
- On success the form is `reset` to what `onSave` returned, or to the values it sent, so it is clean again.
- A refusal that names fields (`ApiError.fieldErrors`) is put on those fields; the section fails with the
  refusal's message.
- Discard is `form.reset()`.

### With plain state

```ts
const [rows, setRows] = useState(saved.rows);
const status = useSaveSection({
  id: "bank-accounts",
  label: "Bank accounts",
  isDirty: !isEqual(rows, saved.rows),
  changeCount: changedRows(rows, saved.rows), // optional, one when left out
  save: () => api.saveBankAccounts(rows), // throw or reject to fail
  reset: () => setRows(saved.rows),
});
```

`save` and `reset` are read when they run, so they never close over stale values. The hook returns
`{ error, saving, dirty }` for a section that shows its own state.

### Save order and failures

- Save runs the dirty sections **one after another**, by `order` (lower first), then the sections without an
  `order` in the order they mounted. A clean section is skipped.
- Each section saves or fails on its own. A failed section keeps its changes and its error; the sections that
  saved are saved and are not run again.
- `SaveScope stopOnError` (or `SettingsPage stopOnError`) stops at the first failure and leaves the later
  sections unsaved, for steps that build on each other (an option change that renumbers variants before the
  variants save). The retry then runs the failed section and the ones after it.
- While a save runs, a second Save, a Cmd+S or the leave dialog's Save joins it instead of starting another.

## 4. `SaveBar`

Place it last in the scope's page body (`SettingsPage` does). It renders nothing while the page is clean.

| State            | Summary (en / id)                                      | Buttons                                                       |
| ---------------- | ------------------------------------------------------ | ------------------------------------------------------------- |
| Changed          | "3 unsaved changes" / "3 perubahan belum disimpan"     | Discard / Batalkan · Save / Simpan                            |
| Saving           | "Saving…" / "Menyimpan…"                               | both disabled, Save shows its loader                          |
| A section failed | "1 section failed to save" / "1 bagian gagal disimpan" | Discard / Batalkan · Try again / Coba lagi (only what failed) |
| With `secondary` | as above                                               | Discard · the second save (neutral) · Save                    |
| … and `emphasis` | as above                                               | Discard · Save (neutral) · the second save (main)             |

- It is `StickyActionBar` with `pinned`: on a wide screen a rounded strip floating 16px above the foot of the
  content column, as wide as the page; on a phone the full-width bar above the home indicator, the summary on
  its own line, the buttons 48px tall. It rests on `--bb-bottom-inset` (a bottom tab bar) and on the edge of the
  shell's scroll area (`--bb-main-pad-bottom`).
- **It lays out by its own width, not the window's.** Under 560px of room (`BAR_STACKS_BELOW`; a page beside the
  record panel, a narrow window) the summary takes its own line above the buttons, and the buttons wrap onto a
  second row rather than reach past the bar. It is exposed as `data-narrow`. A button is never wider than the bar.
- `SettingsPage` folds the record panel while it is on the page and restores it when it goes
  (`useFoldRecordPanel`, [shell](shell.md)), so the bar normally has the column to itself; the width rule above
  covers a panel opened again from the search while the page is open.
- Save is the near-black pill, Discard the neutral one.
- **Discard asks first only from three changes on** (`DISCARD_ASKS_FROM`). With one or two changes it puts every
  changed or failed section back at once, since they are quick to redo. With three or more it asks "Discard 5
  changes?" / "Buang 5 perubahan?" through `openConfirm`, with **Discard changes** / Buang perubahan (the red
  button, the only red in the flow) and **Cancel** / Batal, which keeps everything. The count is the bar's own.
- `saveLabel` and `discardLabel` reword the buttons ("Save and publish").
- The summary is a polite live region; the bar is a region named "Unsaved changes" / "Perubahan belum
  disimpan".
- **Cmd+S / Ctrl+S** saves while the page is dirty, from inside a field too. While the scope is on the page the
  browser's own "Save page as" is held back. A key press inside a dialog or drawer (`role="dialog"`) is left to
  it. `SaveScope hotkey={false}` turns the shortcut off.

### A second way to save

`secondary={{ label, onSave }}` (`SaveBarSecondary`) adds a second save beside Save, for a page with two ways to
finish, such as a product create page with "Simpan sebagai draf" and "Simpan & tampilkan":

```tsx
<SaveBar
  saveLabel="Simpan sebagai draf"
  secondary={{
    label: "Simpan & tampilkan",
    onSave: async ({ saved }) => {
      await api.publish(productId);
    },
  }}
/>;
```

- It runs **the same save** as Save: every changed section in order, with the same failures, retries and
  `stopOnError`. Only when every section saved does it run `onSave(outcome)` (`{ ok, saved, failed, skipped }`),
  the page's own step (publish, open the new record). When a section fails, the step is skipped and the bar shows
  the failure as usual. The main Save never runs the step.
- While the save and the step run, every button waits and the second button shows its loader. A step that throws
  is shown as a red notification with the error's message; the sections stay saved.
- `disabled` holds it back while the page is not ready for its step (a record that cannot go live yet), and
  `hint` says why, in a quiet line under the summary: "Set a price above 0 to publish." The main Save still
  saves.
- `onBlocked` lets the held button take a press anyway: it stays drawn as disabled (`aria-disabled`,
  `StickyActionBar`'s `held`), and a press on it or on its hint runs `onBlocked` instead of the save, for the page
  to show what is missing (scroll to the first card that lacks something, mark its fields). Nothing is saved.
- `emphasis: "primary"` makes the second way the page's main action: it becomes the near-black pill at the end of
  the bar and Save the neutral one before it ("Discard · Save as draft · **Save and show**"). Use it where the
  second way is the usual one to finish. Cmd+S still runs the plain Save, and a failed save's "Try again" stays on
  Save.

```tsx
<SaveBar
  saveLabel="Save as draft"
  secondary={{
    label: "Save and show",
    emphasis: "primary",
    disabled: missing.length > 0,
    hint: "Add a photo and a category to show it.",
    onBlocked: () => scrollToFirstMissing(),
    onSave: () => api.publish(productId),
  }}
/>;
```

- By default it is a neutral pill placed just before Save (`StickyActionBar`'s `alternate`). On a phone the row has room for
  two buttons only, so Discard moves into the bar's "⋯" menu (More actions / Aksi lainnya); Discard there still
  asks from three changes on.
- `SettingsPage secondarySave={…}` passes it to the page's own bar.

A screen that wants controls of its own instead reads the scope:

```ts
const { dirty, changeCount, saving, failed, save, discard } = useSaveScope();
const out = await save(); // { ok, saved, failed, skipped }
if (out.ok) await api.publish(id);
```

## 5. Warning before leaving

Both are on only while the page holds unsaved changes, and both come with `SaveScope` (`guard={false}` turns
them off):

- **A move inside the app** (a link, the menu, Back) goes through the TanStack Router blocker and asks
  "Leave with unsaved changes?" / "Tinggalkan halaman tanpa menyimpan?" with three answers: **Save** / Simpan
  (save, then go; a failed save keeps the person on the page with the failure showing), **Discard changes** /
  Buang perubahan (put everything back, then go) and **Cancel** / Batal (stay; Escape does the same). The
  dialog is `askChoice` from `confirm.tsx`, the confirm dialog's band with a third answer.
- **A reload, a closed tab or a typed address** shows the browser's own prompt (`beforeunload`).

A screen that navigates on purpose right after its own save (a create page opening the new record) passes
`ignoreBlocker: true` to `navigate`. A scope outside a router (a test, an embedded editor) keeps the unload
prompt and skips the router blocker.

**Without a scope.** A page that saves with a button of its own and cannot save on the way out (the generic
create page, whose save opens the new record) uses `<LeaveGuard when={dirty} />`: the same two warnings, with
two answers, **Leave** / Tinggalkan and **Cancel** / Batal. `CrudForm`'s `onDirtyChange` says when its form has
been typed into.

## 6. `SectionIndex`

A long editor's list of sections, each with how complete it is, in the one status language:

| Mark              | When                                                     | `data-state` |
| ----------------- | -------------------------------------------------------- | ------------ |
| ✓ (green tick)    | nothing missing, nothing failed                          | `done`       |
| amber dot + count | required values missing: "2 required" / "2 wajib"        | `missing`    |
| hollow dot        | every saver in the section says it is optional and empty | `empty`      |
| red dot           | a save in the section failed                             | `error`      |
| grey dash         | nothing in the section reports `completeness`            | `neutral`    |

```tsx
<SettingsPage title="Edit product" index stopOnError>
  <SettingsSection id="photos" layout="stacked" title="Photos">
    <Photos />
  </SettingsSection>
  …
</SettingsPage>

function Photos() {
  const [photos, setPhotos] = useState(saved);
  useSaveSection({
    isDirty: …,
    completeness: { missing: photos.length === 0 ? 1 : 0 },
    save: …,
    reset: …,
  });
}
```

- Sections report their state through the same registry: `completeness: { missing?, empty? }` on
  `useSaveSection` / `useFormSaveSection`. An error mark comes from a failed save on its own. A section where
  nothing reports completeness gets the neutral mark ("No status" / "Tanpa status" for screen readers), never ✓:
  a tick would claim what nobody checked. Neutral sections are left out of the progress line ("5 of 6
  complete" counts only the sections that report), and with no reporting section at all the line is hidden.
- Each `SettingsSection` is a heading of the index. A layout of its own marks a heading with
  `const ref = useSectionAnchor(id, label)` on the element, and its saver registers with that same `id`.
- A click scrolls to the section (smoothly, unless the person asks for less motion) and moves focus to it.
  The section being read is marked (`aria-current="location"`) as the page scrolls: the last one whose top has
  passed 120px below the top of the scroll area, or the last section at the very end.
- A page of its own inside a `SaveScope` (tabs over its sections, a preview beside them) gets the same layout
  by wrapping its sections in `<IndexedSections>` where they go.
- `SettingsPage index` lays it out: a 200px sticky side list with "5 of 6 complete" / "5 dari 6 lengkap" on top,
  or, when the page has less than 760px (`INDEX_CHIPS_BELOW`), a sticky row of chips under the heading that
  scrolls sideways and keeps the current chip in view. Standing alone, `<SectionIndex />` is a list, and chips
  on a phone; `mode="list" | "chips"` forces one.
- **One section at a time.** `SettingsPage index="paged"` (or `<IndexedSections paged>`) shows only the section
  picked in the index, the first until another is picked, and the chip row serves the same on a phone. The other
  sections stay mounted and only `hidden`, so what was typed in them is kept and their marks and saves still count.
  `?section=<id>` in the address opens a given section, and picking one writes its id there (no history entry,
  other parameters kept), so a link lands on it. `useSelectSection()` shows another section from inside the
  editor, for a control that leads the person to a problem (a field a save refused in a hidden section).

## 7. The registry on its own

`createSaveStore({ stopOnError? })` is plain TypeScript, with no React: `register`, `report`, `anchor`, `save`,
`discard`, `getState`, `subscribe`. `SaveScope` makes one per page. A section that saved is treated as clean
until it reports again, so a form that has not re-rendered yet is never saved twice; anything new it reports
(a later edit) counts again.

## 8. Testing a screen that uses it

- Wrap the screen in `MantineProvider` and `ModalsProvider` (the leave dialog is a modal); a router test adds
  `RouterProvider` with `createMemoryHistory`.
- The bar is `getByRole("region", { name: "Unsaved changes" })` and its summary `getByRole("status")`; the leave
  dialog's buttons are found `within` the dialog, since the bar has a Save too.
- jsdom lays nothing out: a test of the two-column layout or the index stubs `getBoundingClientRect` and fires
  a fake `ResizeObserver` (see `src/components/save/settings.test.tsx`).
