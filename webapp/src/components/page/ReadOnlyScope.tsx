import { createContext, type ReactNode, useContext } from "react";
import { useT } from "@/lib/i18n";
import { Callout } from "./Callout";

const ReadOnlyContext = createContext(false);

/**
 * Whether the nearest `ReadOnlyScope` is read-only. A part that a disabled fieldset cannot switch off (a file
 * drop zone, a drag handle, a menu of changes, an add or remove button that is not a form control) asks this
 * and leaves itself out.
 */
export function useReadOnly(): boolean {
  return useContext(ReadOnlyContext);
}

/**
 * A screen opened by a role that may read it but not change it: one line says so, and every control below is
 * off (a disabled fieldset, which draws no box of its own). The screen leaves out what a disabled field cannot
 * express: its Save, Delete and other verbs, a drop zone, a menu of changes. A `SettingsPage` and a
 * `SettingsSection` take `readOnly` themselves; this is for a screen of its own.
 *
 * ```tsx
 * const { can } = useAuth();
 * const readOnly = !can("banner.update");
 * <ReadOnlyScope readOnly={readOnly}> …the cards… </ReadOnlyScope>
 * {readOnly ? null : <SaveRow />}
 * ```
 *
 * Scopes nest: a part inside a read-only scope is read-only whatever it says itself, and says nothing more
 * (one line per screen). UX only: the service refuses a change from a role without the permission. The
 * fieldset stays in the tree whatever the role, so a role gained mid-session does not remount the form.
 */
export function ReadOnlyScope({
  readOnly,
  message,
  children,
}: {
  readOnly: boolean;
  /** What the line says; "You can read this page but not change it" by default, `null` for none. */
  message?: ReactNode | null;
  children: ReactNode;
}) {
  const t = useT();
  const outer = useReadOnly();
  const off = readOnly || outer;
  return (
    <ReadOnlyContext.Provider value={off}>
      {readOnly && !outer && message !== null ? (
        <Callout tone="neutral" data-readonly>
          {message ?? t("shared.readOnly.screen")}
        </Callout>
      ) : null}
      <fieldset
        disabled={off}
        data-readonly-scope={off || undefined}
        style={{ display: "contents", border: 0, margin: 0, padding: 0, minWidth: 0 }}
      >
        {children}
      </fieldset>
    </ReadOnlyContext.Provider>
  );
}
