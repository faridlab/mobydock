# Reference: the conversation list (`ConversationList`)

The list pane of an inbox, the `list` of a `MasterDetail`: a heading, a search over the rows loaded, the status
tabs, and one row per conversation (an avatar, the name, when it last moved, the last message, the unread count),
with loading, failed and empty states and "Load more". `src/components/inbox/ConversationList.tsx`.

```tsx
import { ConversationList, conversationTime, MasterDetail } from "@/components/shared";

<MasterDetail
  list={
    <ConversationList
      items={chats.map((c) => ({
        id: c.id,
        name: c.customer,
        time: conversationTime(c.last_message_at),
        preview: c.last_message,
        unread: c.unread,
      }))}
      selected={openId}
      onSelect={open}
      search={{ value: search, onChange: setSearch }}
      tabs={{ items: [{ id: "waiting", label: "Waiting", count: 4, attention: true }, { id: "all", label: "All" }], value: tab, onChange: setTab }}
      loading={query.isPending}
      failed={query.isError}
      onRetry={() => void query.refetch()}
      hasMore={query.hasNextPage}
      loadingMore={query.isFetchingNextPage}
      onMore={() => void query.fetchNextPage()}
    />
  }
  detail={…}
/>;
```

The list knows nothing of what a conversation is. The product maps its records to `ConversationItem`s, words
them, reads and pages them, and says what each tab filters. The open row is `aria-selected`; the rows are a
listbox of buttons. Unread above 99 reads "99+", with the real number said to assistive technology.

## 1. A row (`ConversationItem`)

| Field         | Meaning                                                                            |
| ------------- | ---------------------------------------------------------------------------------- |
| `id`, `name`  | The row's key, and who it is with (bold; also the avatar's initials)               |
| `avatar`      | A photo; initials when absent                                                      |
| `time`        | When it last moved, already worded. `conversationTime(at)` does the common wording |
| `preview`     | The last message, on one line                                                      |
| `unread`      | Messages not read; nothing is drawn for 0. The row's name and time turn bold       |
| `nameLead`    | Before the name: a pin                                                             |
| `meta`        | A quiet line under the name: a phone number, a tag                                 |
| `previewLead` | Before the preview, quieter: "Closed · "                                           |

`conversationTime`: the time today, "Yesterday", the weekday within the week, else the date (the year only when it
is not this one), in the store's time zone and the language in use.

## 2. The list

| Prop                              | Meaning                                                                                       |
| --------------------------------- | --------------------------------------------------------------------------------------------- |
| `items`, `selected`, `onSelect`   | The rows, the open one's id, and the choice                                                   |
| `search`                          | `{ value, onChange }`: draws a search box. Without it there is none. Filtering is the product's |
| `tabs`                            | `{ items, value, onChange }` for `ListTabs`; one tab or none draws no row                     |
| `loading`, `failed`, `onRetry`    | The rows' shape while loading; a failed state with a "Try again" button                       |
| `everEmpty`, `emptyTab`           | Nothing at all (widest tab, nothing searched); or what this tab says when it is empty         |
| `empty`, `failure`                | Draw these in place of the list's own empty and failed views                                   |
| `hasMore`, `loadingMore`, `onMore`| "Load more" under the rows                                                                    |
| `titleAside`                      | Quietly beside the heading: a count                                                           |
| `labels`                          | The words, per key; left out, the language files' (`shared.conversations.*`, English and Indonesian). `unread` is a function of the count |

An empty list says, in order: what you typed matches nothing (with a "Clear search" button), there is no
conversation at all, or the tab's own line.

## 3. Making it look like the product

The look is the skeleton's tokens. The unread count is near-black; a product that wants it red sets
`--bb-conversation-unread-bg` and `--bb-conversation-unread-fg` on an ancestor. Everything else (rows, hover,
selected wash) follows `--bb-row-hover`, `--bb-row-on`, `--bb-r-ctl`.
