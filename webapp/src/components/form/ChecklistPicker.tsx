import {
  Button,
  Checkbox,
  Group,
  Popover,
  ScrollArea,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { IconSearch } from "@tabler/icons-react";
import { cloneElement, type ReactElement, useMemo, useState } from "react";
import { useT } from "@/lib/i18n";

/** One choice of a checklist. */
export interface ChecklistOption {
  value: string;
  label: string;
  /** Not choosable here (taken elsewhere); `hint` says why. */
  disabled?: boolean;
  /** A quiet word after the label: where a taken choice went. */
  hint?: string;
}

/** A named set of choices picked at once ("Java"). */
export interface ChecklistPreset {
  label: string;
  values: readonly string[];
}

/** Lower case, accents dropped, so "jawa" finds "Jawa" and "yogya" finds "Yogyakarta". */
const fold = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

/** The options whose label holds every word typed. */
export function matchOptions(
  options: readonly ChecklistOption[],
  query: string,
): ChecklistOption[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...options];
  return options.filter((o) => words.every((w) => fold(o.label).includes(w)));
}

/**
 * A preset pressed: when every choosable value of it is already chosen they are all let go, otherwise they
 * are all added. Values that cannot be chosen are never touched.
 */
export function togglePreset(
  value: readonly string[],
  preset: ChecklistPreset,
  options: readonly ChecklistOption[],
): string[] {
  const open = new Set(options.filter((o) => !o.disabled).map((o) => o.value));
  const own = preset.values.filter((v) => open.has(v));
  const chosen = new Set(value);
  if (own.length > 0 && own.every((v) => chosen.has(v)))
    return value.filter((v) => !own.includes(v));
  return [...value, ...own.filter((v) => !chosen.has(v))];
}

/**
 * Many choices out of a long list, picked in a popover rather than spread over the page: a search box, quick
 * picks for named sets ("Select all Java"), and the list as checkboxes. A choice taken elsewhere stays in the
 * list, disabled, with a word on where it went. The value changes as each box is ticked, so a save bar
 * counts it at once; "Done" only closes.
 *
 *   <ChecklistPicker options={provinces} value={chosen} onChange={setChosen}
 *     presets={[{ label: "Java", values: java }]} target={<Button>Change</Button>} />
 */
export function ChecklistPicker({
  options,
  value,
  onChange,
  presets = [],
  target,
  label,
  disabled,
}: {
  options: readonly ChecklistOption[];
  value: readonly string[];
  onChange: (value: string[]) => void;
  presets?: readonly ChecklistPreset[];
  /** What opens it: one button element (it takes the popover's ref). A plain "Change" button when left out. */
  target?: ReactElement;
  /** What is being chosen, for the list's name ("Provinces"). */
  label: string;
  disabled?: boolean;
}) {
  const t = useT();
  const [opened, setOpened] = useState(false);
  const [query, setQuery] = useState("");
  const shown = useMemo(() => matchOptions(options, query), [options, query]);
  const chosen = new Set(value);
  const open = new Set(options.filter((o) => !o.disabled).map((o) => o.value));

  return (
    <Popover
      opened={opened}
      onDismiss={() => setOpened(false)}
      disabled={disabled}
      position="bottom-start"
      width={340}
      shadow="md"
      trapFocus
      withinPortal
      styles={{ dropdown: { maxWidth: "calc(100vw - 32px)", padding: 0 } }}
    >
      <Popover.Target>
        {cloneElement(
          target ?? (
            <Button variant="default" size="compact-sm" disabled={disabled}>
              {t("shared.pick.change")}
            </Button>
          ),
          { onClick: () => setOpened((o) => !o), "aria-expanded": opened } as Record<
            string,
            unknown
          >,
        )}
      </Popover.Target>
      <Popover.Dropdown>
        <Stack gap={10} p={12} pb={0}>
          <TextInput
            value={query}
            onChange={(e) => setQuery(e.currentTarget.value)}
            placeholder={t("shared.pick.search")}
            aria-label={t("shared.pick.search")}
            leftSection={<IconSearch size={15} />}
            data-autofocus
          />
          {presets.length > 0 ? (
            <Group gap={6}>
              {presets.map((p) => {
                const own = p.values.filter((v) => open.has(v));
                const all = own.length > 0 && own.every((v) => chosen.has(v));
                return (
                  <Button
                    key={p.label}
                    size="compact-sm"
                    variant="default"
                    radius="xl"
                    fw={500}
                    disabled={own.length === 0}
                    aria-pressed={all}
                    onClick={() => onChange(togglePreset(value, p, options))}
                  >
                    {t(all ? "shared.pick.clearGroup" : "shared.pick.selectGroup", {
                      group: p.label,
                    })}
                  </Button>
                );
              })}
            </Group>
          ) : null}
        </Stack>
        <ScrollArea.Autosize mah={300} type="auto" offsetScrollbars>
          <Checkbox.Group value={[...value]} onChange={(next) => onChange(next)}>
            <Stack gap={10} p={12} role="group" aria-label={label}>
              {shown.length === 0 ? (
                <Text fz={13} c="var(--bb-dim)">
                  {t("shared.pick.none")}
                </Text>
              ) : (
                shown.map((o) => (
                  <Checkbox
                    key={o.value}
                    value={o.value}
                    disabled={o.disabled}
                    label={
                      o.hint ? (
                        <>
                          {o.label}{" "}
                          <Text span fz={12} c="var(--bb-dim)">
                            · {o.hint}
                          </Text>
                        </>
                      ) : (
                        o.label
                      )
                    }
                  />
                ))
              )}
            </Stack>
          </Checkbox.Group>
        </ScrollArea.Autosize>
        <Group
          justify="space-between"
          px={12}
          py={10}
          style={{ borderTop: "1px solid var(--bb-rule)" }}
        >
          <Text fz={12.5} c="var(--bb-dim)" role="status">
            {t("shared.pick.chosen", { count: value.length })}
          </Text>
          <Group gap={6}>
            {value.length > 0 ? (
              <Button size="compact-sm" variant="subtle" color="gray" onClick={() => onChange([])}>
                {t("shared.pick.clear")}
              </Button>
            ) : null}
            <Button size="compact-sm" onClick={() => setOpened(false)}>
              {t("shared.pick.done")}
            </Button>
          </Group>
        </Group>
      </Popover.Dropdown>
    </Popover>
  );
}
