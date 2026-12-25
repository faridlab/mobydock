import { Box, Group, Progress, Stack, Text, UnstyledButton } from "@mantine/core";
import { IconCircle, IconCircleCheckFilled } from "@tabler/icons-react";
import { fieldNameOf, groupFields } from "@/crud/sections";
import type { AnyResourceDescriptor } from "@/crud/types";
import { useT } from "@/lib/i18n";
import s from "./completenessRail.module.css";
import { isBlank, requiredFieldsOf } from "./introspect";

/** Where one section of a form stands. */
export type SectionState = "done" | "partial" | "required" | "optional";

export interface SectionProgress {
  title: string;
  state: SectionState;
  /** Whether the section holds a required field, and so counts toward "n of m required sections". */
  required: boolean;
}

/**
 * Where each section (`fieldGroups`) of a form stands, from the values filled in: `done` when every required
 * field holds a value (or, with none required, when any field does), `partial` when some are filled but a required
 * one is still empty, `required` when nothing is filled and something is required, `optional` when nothing is
 * filled and nothing is required. A section's own `complete` check, when given, decides instead (a list of rows, a
 * picture that is not a field). A field left out of the form (`fields: [{ hidden }]`) is not counted, nor is an
 * empty list. Given the form's opening values (`initial`), a field still holding its default does not count as filled
 * in, so a new form's defaults do not mark its sections as started.
 */
export function sectionProgress(
  descriptor: Pick<AnyResourceDescriptor, "groups" | "schema" | "fields">,
  values: Record<string, unknown>,
  complete?: Record<
    string,
    (values: Record<string, unknown>) => { state: SectionState; required: boolean } | undefined
  >,
  initial?: Record<string, unknown>,
): SectionProgress[] {
  const required = requiredFieldsOf(descriptor);
  const hidden = new Set((descriptor.fields ?? []).filter((f) => f.hidden).map((f) => f.field));
  return (descriptor.groups ?? []).map((g) => {
    const own = complete?.[g.title]?.(values);
    if (own) return { title: g.title, ...own };
    const names = groupFields(g.fields)
      .map(fieldNameOf)
      .filter((n) => !hidden.has(n));
    const req = names.filter((n) => required.has(n));
    const holds = (n: string) =>
      !isBlank(values[n]) &&
      values[n] !== false &&
      !(Array.isArray(values[n]) && (values[n] as unknown[]).length === 0);
    const changed = (n: string) =>
      !initial || JSON.stringify(values[n] ?? null) !== JSON.stringify(initial[n] ?? null);
    const filled = names.filter((n) => holds(n) && changed(n));
    const reqFilled = req.filter(holds);
    const state: SectionState =
      req.length === 0
        ? filled.length
          ? "done"
          : "optional"
        : reqFilled.length === req.length
          ? "done"
          : filled.length
            ? "partial"
            : "required";
    return { title: g.title, state, required: req.length > 0 };
  });
}

/**
 * A form's completeness beside it: how many of the sections that need something are complete, a bar, and each
 * section with where it stands; clicking one scrolls to it. Drawn by a page next to a long label-left form
 * (`CrudForm onValuesChange` feeds it the values).
 */
export function CompletenessRail({
  sections,
  title,
}: {
  sections: readonly SectionProgress[];
  /** The card's heading; absent, "Completeness". */
  title?: string;
}) {
  const t = useT();
  const mandatory = sections.filter((x) => x.required);
  const done = mandatory.filter((x) => x.state === "done").length;
  const words: Record<SectionState, string> = {
    done: t("form.completeness.done"),
    partial: t("form.completeness.partial"),
    required: t("form.completeness.required"),
    optional: t("form.completeness.optional"),
  };
  const go = (name: string) => {
    const el = document.querySelector<HTMLElement>(`section[aria-label="${CSS.escape(name)}"]`);
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  return (
    <Box className={s.rail} data-completeness>
      <Text className={s.title}>{title ?? t("form.completeness.title")}</Text>
      <Text className={s.sub}>
        {t("form.completeness.count", { done, total: mandatory.length })}
      </Text>
      <Progress
        value={mandatory.length ? (done / mandatory.length) * 100 : 100}
        size={4}
        color="var(--bb-good)"
        radius="xl"
        mt={8}
        mb={8}
        aria-hidden
      />
      <Stack gap={0}>
        {sections.map((x) => (
          <UnstyledButton
            key={x.title}
            className={s.row}
            data-state={x.state}
            onClick={() => go(x.title)}
          >
            <Group gap={10} wrap="nowrap">
              {x.state === "done" ? (
                <IconCircleCheckFilled size={20} className={s.done} aria-hidden />
              ) : (
                <IconCircle size={20} stroke={1.5} className={s.open} aria-hidden />
              )}
              <span className={s.name}>{x.title}</span>
            </Group>
            <span className={s.state}>{words[x.state]}</span>
          </UnstyledButton>
        ))}
      </Stack>
    </Box>
  );
}
