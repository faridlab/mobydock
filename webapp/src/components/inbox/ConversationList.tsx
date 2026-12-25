import { Button, CloseButton, TextInput, VisuallyHidden } from "@mantine/core";
import { IconMessageCircle, IconSearch } from "@tabler/icons-react";
import type { ReactNode } from "react";
import { useT } from "@/lib/i18n";
import { type ListTabItem, ListTabs } from "../datatable/ListTabs";
import { RowSkeleton } from "../page/Skeletons";
import { EmptyState } from "../primitives";
import { RecordPicture } from "../RecordPicture";
import s from "./conversationList.module.css";
import { PaneScroll } from "./MasterDetail";

/** One conversation as a row of the list. The product words everything on it; the list only lays it out. */
export interface ConversationItem {
  id: string;
  /** Who it is with: the row's bold line, and the avatar's initials. */
  name: string;
  /** A photo for the avatar; initials when absent. */
  avatar?: string | null;
  /** When it last moved, already worded ("10:05", "Yesterday"); see `conversationTime`. */
  time?: string;
  /** The last message, on one line. */
  preview: string;
  /** Said before the preview in a quieter tone ("Closed · "). */
  previewLead?: ReactNode;
  /** Before the name (a pin). */
  nameLead?: ReactNode;
  /** A quiet line under the name (a phone number, a tag). */
  meta?: ReactNode;
  /** Messages not yet read; nothing is drawn for 0, and "99+" above 99. */
  unread?: number;
}

/**
 * The words the list says. Each has an English and an Indonesian default in the skeleton's own language files
 * (`shared.conversations.*`); a product gives the ones it words differently.
 */
export interface ConversationListLabels {
  /** The list's heading. */
  title?: string;
  /** What the rows are, for assistive technology ("Conversations"). */
  list?: string;
  search?: string;
  clearSearch?: string;
  /** What the tabs choose between, for assistive technology. */
  tabs?: string;
  loading?: string;
  failed?: string;
  retry?: string;
  /** Nothing matches what was typed. */
  noMatch?: string;
  noMatchBody?: string;
  /** There is no conversation at all. */
  none?: string;
  noneBody?: string;
  more?: string;
  /** Said to assistive technology beside the unread number. */
  unread?: (count: number) => string;
}

/** The list's search box: what was typed, and the wish to change it. Without it, the list draws no box. */
export interface ConversationSearch {
  value: string;
  onChange: (value: string) => void;
}

export interface ConversationListProps {
  items: readonly ConversationItem[];
  /** The id of the conversation that is open. */
  selected?: string;
  onSelect: (id: string) => void;
  labels?: ConversationListLabels;
  /** Beside the heading, quietly: how many there are. */
  titleAside?: ReactNode;
  /** The search box over the loaded rows. */
  search?: ConversationSearch;
  /** The tabs under the heading; one tab (or none) draws no row. */
  tabs?: { items: readonly ListTabItem[]; value: string; onChange: (id: string) => void };
  loading?: boolean;
  failed?: boolean;
  onRetry?: () => void;
  /** The list has no conversation at all (the widest tab, with nothing searched, is empty). */
  everEmpty?: boolean;
  /** Said when this tab, with nothing searched, is empty ("Nothing waits for your answer"). */
  emptyTab?: string;
  /** Draws what the list shows in place of its own empty states, when the product has its own. */
  empty?: ReactNode;
  /** Draws what the list shows in place of its own failed state. */
  failure?: ReactNode;
  hasMore?: boolean;
  loadingMore?: boolean;
  onMore?: () => void;
}

/**
 * The list pane of an inbox, for `MasterDetail`'s `list`: a heading, a search over the rows loaded, the tabs, and
 * one row per conversation (an avatar, the name, when it moved, the last message and the unread count), with
 * loading, failed and empty states and "Load more". The rows are a listbox: the open one is `aria-selected`.
 *
 * It knows nothing of what a conversation is. The product maps its own records to `ConversationItem`s, words them,
 * and hands over the tabs, the search and the paging; where it differs it fills in `nameLead`, `meta` and
 * `previewLead` on a row, `titleAside`, `labels`, `empty` and `failure`, and recolours the unread count with the
 * `--bb-conversation-unread-bg` and `--bb-conversation-unread-fg` custom properties.
 */
export function ConversationList(props: ConversationListProps) {
  const t = useT();
  const { items, selected, onSelect, search, tabs, labels = {} } = props;
  const word = (key: Exclude<keyof ConversationListLabels, "unread">, fallback: string): string =>
    labels[key] ?? fallback;

  const body = () => {
    if (props.loading)
      return <RowSkeleton rows={6} label={word("loading", t("shared.conversations.loading"))} />;
    if (props.failed)
      return (
        props.failure ?? (
          <EmptyState
            compact
            title={word("failed", t("shared.conversations.failed"))}
            action={
              props.onRetry ? (
                <Button variant="default" onClick={props.onRetry}>
                  {word("retry", t("shared.conversations.retry"))}
                </Button>
              ) : undefined
            }
          />
        )
      );
    if (items.length === 0) {
      if (props.empty) return props.empty;
      if (search && search.value.trim() !== "")
        return (
          <EmptyState
            compact
            title={word("noMatch", t("shared.conversations.noMatch"))}
            body={word("noMatchBody", t("shared.conversations.noMatchBody"))}
            action={
              <Button variant="default" onClick={() => search.onChange("")}>
                {word("clearSearch", t("shared.conversations.clearSearch"))}
              </Button>
            }
          />
        );
      if (props.everEmpty || !props.emptyTab)
        return (
          <EmptyState
            compact
            icon={IconMessageCircle}
            title={word("none", t("shared.conversations.none"))}
            body={word("noneBody", t("shared.conversations.noneBody"))}
          />
        );
      return <EmptyState compact title={props.emptyTab} />;
    }
    return (
      <div
        className={s.rows}
        role="listbox"
        aria-label={word("list", t("shared.conversations.list"))}
      >
        {items.map((item) => {
          const unread = item.unread ?? 0;
          return (
            <button
              key={item.id}
              type="button"
              role="option"
              aria-selected={item.id === selected}
              className={s.row}
              data-unread={unread > 0 || undefined}
              onClick={() => onSelect(item.id)}
            >
              <RecordPicture
                picture={{ kind: "avatar", src: item.avatar ?? null }}
                name={item.name}
                size={40}
              />
              <span className={s.rowText}>
                <span className={s.rowTop}>
                  <span className={s.rowName}>
                    {item.nameLead ? <span className={s.rowNameLead}>{item.nameLead}</span> : null}
                    {item.name}
                  </span>
                  <span className={s.rowTime}>{item.time}</span>
                </span>
                {item.meta ? <span className={s.rowMeta}>{item.meta}</span> : null}
                <span className={s.rowBottom}>
                  <span className={s.rowPreview}>
                    {item.previewLead ? (
                      <span className={s.rowLead}>{item.previewLead}</span>
                    ) : null}
                    {item.preview}
                  </span>
                  {unread > 0 ? (
                    <span className={s.unread}>
                      <span aria-hidden>{unread > 99 ? "99+" : unread}</span>
                      <VisuallyHidden>
                        {(
                          labels.unread ??
                          ((count: number) => t("shared.conversations.unread", { count }))
                        )(unread)}
                      </VisuallyHidden>
                    </span>
                  ) : null}
                </span>
              </span>
            </button>
          );
        })}
        {props.hasMore ? (
          <Button
            variant="subtle"
            color="gray"
            className={s.more}
            loading={props.loadingMore}
            onClick={props.onMore}
          >
            {word("more", t("shared.conversations.more"))}
          </Button>
        ) : null}
      </div>
    );
  };

  const searchLabel = word("search", t("shared.conversations.search"));
  return (
    <>
      <div className={s.listHead}>
        <h1 className={s.listTitle}>
          {word("title", t("shared.conversations.title"))}
          {props.titleAside ? <span className={s.listAside}>{props.titleAside}</span> : null}
        </h1>
        {search ? (
          <TextInput
            aria-label={searchLabel}
            placeholder={searchLabel}
            leftSection={<IconSearch size={16} stroke={1.6} />}
            rightSection={
              search.value ? (
                <CloseButton
                  size="sm"
                  aria-label={word("clearSearch", t("shared.conversations.clearSearch"))}
                  onClick={() => search.onChange("")}
                />
              ) : null
            }
            value={search.value}
            onChange={(e) => search.onChange(e.currentTarget.value)}
          />
        ) : null}
      </div>
      {tabs ? (
        <div className={s.listTabs}>
          <ListTabs
            label={word("tabs", t("shared.conversations.tabs"))}
            value={tabs.value}
            onChange={tabs.onChange}
            items={tabs.items}
          />
        </div>
      ) : null}
      <PaneScroll>{body()}</PaneScroll>
    </>
  );
}
