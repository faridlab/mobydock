import { Skeleton } from "@mantine/core";
import { type ReactNode, useCallback, useContext, useId, useMemo, useState } from "react";
import { useT } from "@/lib/i18n";
import { useFoldRecordPanel } from "@/shell/useRecordPanel";
import { LoadError } from "../LoadError";
import { Card } from "../page/Card";
import { Page, type PageWidth } from "../page/Page";
import { ReadOnlyScope } from "../page/ReadOnlyScope";
import { FormSkeleton } from "../page/Skeletons";
import { PagedSectionsContext, sectionFromAddress, writeSectionToAddress } from "./pagedSections";
import { SaveBar, type SaveBarSecondary } from "./SaveBar";
import {
  SaveScope,
  SectionContext,
  useGroupSections,
  useSaveScope,
  useSectionAnchor,
} from "./SaveScope";
import { SectionIndex } from "./SectionIndex";
import s from "./settings.module.css";
import { useWidth } from "./useWidth";

/**
 * The content width from which a settings section puts its title beside its card instead of above it: low
 * enough that a laptop (1280px, with the rail and the sidebar open) gets the two columns.
 */
export const SETTINGS_TWO_COLUMNS = 840;

/** The content width under which a section index turns from a side list into a row of chips. */
export const INDEX_CHIPS_BELOW = 760;

/**
 * A settings page, or any page of several cards that saves as one: the page heading, the sections, and one
 * save bar at the foot that appears when something changed. Leaving with unsaved changes asks first.
 *
 * `loading` shows the shape of the sections while the page's data arrives; `error` shows `LoadError` with
 * `onRetry` instead of them. `index` adds a section index beside the sections (a chip row on a narrow page),
 * for a long editor; `index="paged"` shows one section at a time, picked from the index.
 *
 *   <SettingsPage title="Store profile" sub="How buyers see the store.">
 *     <SettingsSection title="Identity" description="Name, tagline and logo.">
 *       <IdentityForm />
 *     </SettingsSection>
 *   </SettingsPage>
 */
export function SettingsPage({
  title,
  sub,
  actions,
  back,
  backButton,
  breadcrumb,
  width = "wide",
  loading = false,
  error,
  what,
  onRetry,
  index = false,
  stopOnError,
  guard,
  saveLabel,
  secondarySave,
  readOnly = false,
  readOnlyMessage,
  children,
}: {
  title: ReactNode;
  sub?: ReactNode;
  actions?: ReactNode;
  back?: ReactNode;
  /** The square back button beside the title (`BackButton`), for a page headed by a trail of places. */
  backButton?: ReactNode;
  breadcrumb?: ReactNode;
  width?: PageWidth;
  loading?: boolean;
  /** The page's data did not load: shown with `LoadError` in place of the sections. */
  error?: unknown;
  /** What was loading, in the screen's words, for `LoadError` ("the store profile"). */
  what?: string;
  onRetry?: () => void;
  index?: boolean | "paged";
  stopOnError?: boolean;
  guard?: boolean;
  saveLabel?: string;
  /** The save bar's second way to save, with a step of its own after the save (`SaveBar`'s `secondary`). */
  secondarySave?: SaveBarSecondary;
  /**
   * The caller may read the page but not change it: one line says so, every control in the sections is off, no
   * section can hold a change, and the save bar is left out. For a part of the page, give a `SettingsSection`
   * its own `readOnly`.
   */
  readOnly?: boolean;
  /** What the read-only line says; the generic one by default, `null` for none. */
  readOnlyMessage?: ReactNode | null;
  children?: ReactNode;
}) {
  const t = useT();
  // A page of cards and a floating save bar needs the whole column: the record panel folds while it is open.
  useFoldRecordPanel();
  let body: ReactNode;
  if (error) {
    body = <LoadError error={error} what={what ?? t("shared.save.thisPage")} onRetry={onRetry} />;
  } else if (loading) {
    body = <SettingsSkeleton />;
  } else if (index) {
    body = <IndexedSections paged={index === "paged"}>{children}</IndexedSections>;
  } else {
    body = <div className={s.sections}>{children}</div>;
  }
  if (readOnly && !error && !loading) {
    body = (
      <ReadOnlyScope readOnly message={readOnlyMessage}>
        {body}
      </ReadOnlyScope>
    );
  }
  return (
    <SaveScope stopOnError={stopOnError} guard={guard}>
      <Page
        title={title}
        sub={sub}
        actions={actions}
        back={back}
        backButton={backButton}
        breadcrumb={breadcrumb}
        width={width}
      >
        {body}
        {readOnly ? null : <SaveBar saveLabel={saveLabel} secondary={secondarySave} />}
      </Page>
    </SaveScope>
  );
}

/**
 * The sections beside their index: a sticky side list, or a sticky chip row above them on a narrow page. A
 * `SettingsPage` with `index` draws it; a page of its own inside a `SaveScope` (one with tabs over its sections,
 * or a preview beside them) places it where its sections go.
 *
 * `paged` shows one section at a time, the one picked in the index. The others stay mounted, only hidden, so
 * what was typed in them is kept and their marks and saves still count. The first section shows until another
 * is picked; `?section=<id>` in the address opens a given one, and picking a section writes its id there, so a
 * link lands on it. `useSelectSection` shows another from inside, for a control that leads to a problem.
 */
export function IndexedSections({
  children,
  paged = false,
}: {
  children?: ReactNode;
  paged?: boolean;
}) {
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const width = useWidth(element);
  // Unmeasured (zero) reads as wide, the common case, rather than flashing chips.
  const mode = width > 0 && width < INDEX_CHIPS_BELOW ? "chips" : "list";
  const { index } = useSaveScope();
  const [asked, setAsked] = useState<string | null>(sectionFromAddress);
  // The section asked for when there is one by that id, else the first.
  const current = paged ? ((index.find((x) => x.id === asked) ?? index[0])?.id ?? null) : null;
  // Stable, so a control that shows a section when something happens is not set off again by a pick.
  const select = useCallback((id: string) => {
    setAsked(id);
    writeSectionToAddress(id);
  }, []);
  const value = useMemo(() => (paged ? { current, select } : null), [paged, current, select]);
  return (
    <PagedSectionsContext.Provider value={value}>
      <div
        ref={setElement}
        className={s.indexed}
        data-index-mode={mode}
        data-paged={paged || undefined}
      >
        <div className={s.indexColumn}>
          <SectionIndex mode={mode} />
        </div>
        <div className={s.sections}>{children}</div>
      </div>
    </PagedSectionsContext.Provider>
  );
}

/** Two section rows standing in for the page while it loads. */
function SettingsSkeleton() {
  const t = useT();
  return (
    <div
      className={s.sections}
      role="status"
      aria-busy="true"
      aria-label={t("inputs.skeleton.loading")}
    >
      {[0, 1].map((i) => (
        <div key={i} className={s.skeletonRow} aria-hidden>
          <div>
            <Skeleton height={12} width="40%" radius="xl" />
            <Skeleton height={9} width="75%" radius="xl" mt={10} />
          </div>
          <Card>
            <FormSkeleton fields={i === 0 ? 3 : 2} />
          </Card>
        </div>
      ))}
    </div>
  );
}

/**
 * One section of a settings page: its title and a one-line explanation on the left (about a third), its card on
 * the right, when the page has at least 840px; title above card below that. `layout="stacked"` puts the title in
 * the card's own header instead, for a long editor's column of cards.
 *
 * A form inside registers with `useFormSaveSection` (or `useSaveSection`) without an id: it takes the
 * section's. When its save fails, the section shows why at the top of its card. `loading` and `error` stand in
 * for a card that loads its own data.
 */
export function SettingsSection({
  id,
  title,
  description,
  aside,
  label,
  indexLabel,
  layout = "split",
  loading = false,
  error,
  what,
  onRetry,
  readOnly = false,
  readOnlyMessage,
  children,
}: {
  /** Unique on the page; one is made when left out. */
  id?: string;
  title: ReactNode;
  /** One line on what the section is for. */
  description?: ReactNode;
  /** More under the explanation: a link to help, a status. */
  aside?: ReactNode;
  /** The section's name in words when `title` is not plain text, for the index and errors. */
  label?: string;
  /**
   * A shorter name for the section index only ("Info" for a card titled "Product information"), so the index's
   * narrow column never cuts a name. The card keeps its full title, and `label` still names it elsewhere.
   */
  indexLabel?: string;
  layout?: "split" | "stacked";
  loading?: boolean;
  error?: unknown;
  what?: string;
  onRetry?: () => void;
  /**
   * The caller may read this section but not change it: its controls are off, it holds no change for the save
   * bar, and a line at the top of the card says so (not when the whole page already does). A page where every
   * section is read-only says it once with `SettingsPage`'s `readOnly`.
   */
  readOnly?: boolean;
  /** What the section's read-only line says; the generic one by default, `null` for none. */
  readOnlyMessage?: ReactNode | null;
  children?: ReactNode;
}) {
  const t = useT();
  const auto = useId();
  const sectionId = id ?? auto;
  const headingId = `${sectionId}-title`;
  const name = label ?? (typeof title === "string" ? title : sectionId);
  const anchorRef = useSectionAnchor(sectionId, indexLabel ?? name);
  const [element, setElement] = useState<HTMLElement | null>(null);
  const width = useWidth(layout === "split" ? element : null);
  const columns = layout === "split" && width >= SETTINGS_TWO_COLUMNS ? 2 : 1;
  const failed = useGroupSections(sectionId).some((x) => x.error);
  // In a paged editor only the section shown is visible; before the sections register none is.
  const paged = useContext(PagedSectionsContext);
  const hidden = paged ? paged.current !== sectionId : undefined;

  // Stable, so the section is not taken off and put back on the index at every render.
  const setRef = useCallback(
    (el: HTMLElement | null) => {
      setElement(el);
      anchorRef(el);
    },
    [anchorRef],
  );

  const body = (
    <>
      <SectionErrors group={sectionId} />
      {children}
    </>
  );
  const content = loading ? (
    <FormSkeleton fields={3} />
  ) : readOnly ? (
    <ReadOnlyScope readOnly message={readOnlyMessage ?? t("shared.readOnly.section")}>
      {body}
    </ReadOnlyScope>
  ) : (
    body
  );
  const failedLoad = error ? (
    <LoadError error={error} what={what ?? name} onRetry={onRetry} />
  ) : null;

  return (
    <SectionContext.Provider value={{ id: sectionId, label: name }}>
      {layout === "stacked" ? (
        <div
          ref={setRef}
          tabIndex={-1}
          className={s.stacked}
          data-settings-section={sectionId}
          data-layout="stacked"
          hidden={hidden}
          data-failed={failed || undefined}
        >
          {failedLoad ?? (
            <Card
              title={title}
              description={
                description || aside ? (
                  <>
                    {description}
                    {aside ? <span className={s.stackedAside}>{aside}</span> : null}
                  </>
                ) : undefined
              }
            >
              {content}
            </Card>
          )}
        </div>
      ) : (
        <section
          ref={setRef}
          tabIndex={-1}
          aria-labelledby={headingId}
          className={s.row}
          data-settings-section={sectionId}
          data-layout="split"
          hidden={hidden}
          data-columns={columns}
          data-failed={failed || undefined}
        >
          <div className={s.rowHead}>
            <h2 id={headingId} className={s.rowTitle}>
              {title}
            </h2>
            {description ? <p className={s.rowDescription}>{description}</p> : null}
            {aside ? <div className={s.rowAside}>{aside}</div> : null}
          </div>
          <div className={s.rowBody}>{failedLoad ?? <Card>{content}</Card>}</div>
        </section>
      )}
    </SectionContext.Provider>
  );
}

/** Why a section's save failed, at the top of its card, in the one status language: a red dot and words. */
function SectionErrors({ group }: { group: string }) {
  const t = useT();
  const failed = useGroupSections(group).filter((x) => x.error);
  if (failed.length === 0) return null;
  return (
    <div role="alert" className={s.sectionError}>
      {failed.map((x) => (
        <p key={x.id} className={s.sectionErrorLine}>
          <span aria-hidden className={s.errorDot} />
          {t("shared.save.notSaved", { message: x.error ?? "" })}
        </p>
      ))}
    </div>
  );
}
