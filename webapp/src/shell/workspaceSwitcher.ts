import { useNavigate } from "@tanstack/react-router";
import { useCurrentWorkspace, workspaceLabel, workspaceOptions } from "@/auth/workspace";
import { useLocale, useT } from "@/lib/i18n";
import type { ShellMenuEntry } from "./menus";

/**
 * The switcher's entries for one place in the shell: a heading, then one entry per workspace, the current one
 * ticked. Empty unless the product turned the context on (`setWorkspaces`), chose this place for the switcher, and
 * the person has more than one workspace: with one there is nothing to switch to.
 *
 * Choosing another opens the home screen first (unless the product asked to stay, `onSwitch: "stay"`), so no screen
 * keeps showing a record of the workspace that was left, then makes it current.
 */
export function useWorkspaceSwitchEntries(place: "person" | "sidebar"): ShellMenuEntry[] {
  const { workspaces, id, switchTo } = useCurrentWorkspace();
  const navigate = useNavigate();
  const t = useT();
  const language = useLocale();
  const options = workspaceOptions();
  if (!options || (options.switcher ?? "person") !== place || workspaces.length < 2) return [];
  return [
    {
      key: "bb-workspace-heading",
      heading: workspaceLabel(language) ?? t("shell.workspace.heading"),
    },
    ...workspaces.map(
      (w): ShellMenuEntry => ({
        key: `bb-workspace-${w.id}`,
        label: w.name,
        description: w.description,
        checked: w.id === id,
        action: async () => {
          if (w.id === id) return;
          if (options.onSwitch !== "stay") await navigate({ to: "/" });
          await switchTo(w.id);
        },
      }),
    ),
  ];
}

/** The open workspace's name, when the context is on and one is open; else undefined (the brand's name applies). */
export function useWorkspaceName(): string | undefined {
  return useCurrentWorkspace().workspace?.name;
}
