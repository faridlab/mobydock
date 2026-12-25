import { ActionIcon, Input, Tabs, Textarea, Tooltip } from "@mantine/core";
import {
  IconBold,
  IconH2,
  IconH3,
  IconItalic,
  IconLink,
  IconList,
  IconListNumbers,
} from "@tabler/icons-react";
import { type ReactNode, useId, useRef, useState } from "react";
import type { FieldValues } from "react-hook-form";
import { MarkdownView } from "@/components/markdown/MarkdownView";
import { useT } from "@/lib/i18n";
import classes from "./MarkdownSourceInput.module.css";
import { type RHFBaseProps, useRHFField } from "./rhfBase";

/** A formatting a toolbar button writes into Markdown text. */
export type MarkdownMark = "bold" | "italic" | "h2" | "h3" | "bullets" | "numbers" | "link";

/** Text with a selection in it, as a textarea holds it. */
export interface TextSelection {
  value: string;
  start: number;
  end: number;
}

const wrap = (sel: TextSelection, before: string, after: string, blank: string): TextSelection => {
  const picked = sel.value.slice(sel.start, sel.end) || blank;
  const value = sel.value.slice(0, sel.start) + before + picked + after + sel.value.slice(sel.end);
  const start = sel.start + before.length;
  return { value, start, end: start + picked.length };
};

/** Prefix every line the selection touches; a line already carrying the prefix loses it. */
const prefixLines = (sel: TextSelection, prefix: (n: number) => string): TextSelection => {
  const from = sel.value.lastIndexOf("\n", sel.start - 1) + 1;
  const lineEnd = sel.value.indexOf("\n", sel.end);
  const to = lineEnd < 0 ? sel.value.length : lineEnd;
  const lines = sel.value.slice(from, to).split("\n");
  const marker = /^(#{1,6}\s+|[-*+]\s+|\d+[.)]\s+)/;
  const first = prefix(1);
  const allHave = lines.every((l, i) => l.startsWith(prefix(i + 1)));
  const next = lines
    .map((l, i) =>
      allHave ? l.slice(prefix(i + 1).length) : prefix(i + 1) + l.replace(marker, ""),
    )
    .join("\n");
  const value = sel.value.slice(0, from) + next + sel.value.slice(to);
  return { value, start: from + (allHave ? 0 : first.length), end: from + next.length };
};

/**
 * The Markdown a toolbar button writes: bold and italic around the selection (or a word to replace), a heading or
 * a list marker at the start of each line it touches (pressed again, taken off), a link around the selection.
 */
export function applyMark(sel: TextSelection, mark: MarkdownMark, word: string): TextSelection {
  switch (mark) {
    case "bold":
      return wrap(sel, "**", "**", word);
    case "italic":
      return wrap(sel, "_", "_", word);
    case "h2":
      return prefixLines(sel, () => "## ");
    case "h3":
      return prefixLines(sel, () => "### ");
    case "bullets":
      return prefixLines(sel, () => "- ");
    case "numbers":
      return prefixLines(sel, (n) => `${n}. `);
    case "link":
      return wrap(sel, "[", "](https://)", word);
  }
}

export interface MarkdownSourceInputProps {
  value?: string;
  onChange?: (markdown: string) => void;
  onBlur?: () => void;
  label?: string;
  description?: string;
  error?: string;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  /** The least rows the writing box shows. */
  minRows?: number;
}

/**
 * A long text written in Markdown, as it is stored: a tall box to write in, a small toolbar that writes the
 * formatting (bold, italic, two heading sizes, lists, a link), and a "Preview" tab that shows how it reads. The text
 * is kept exactly as typed, so everything Markdown can say (a table, a quote) survives an edit even where the
 * toolbar has no button for it. For a page's body; a short description takes `MarkdownInput`, which shows the
 * formatting while it is written.
 */
export function MarkdownSourceInput({
  value = "",
  onChange,
  onBlur,
  label,
  description,
  error,
  placeholder,
  disabled,
  required,
  minRows = 16,
}: MarkdownSourceInputProps) {
  const t = useT();
  const [tab, setTab] = useState<string | null>("write");
  const box = useRef<HTMLTextAreaElement>(null);
  const fieldId = useId();

  const mark = (m: MarkdownMark) => {
    const el = box.current;
    const sel = el
      ? { value, start: el.selectionStart, end: el.selectionEnd }
      : { value, start: value.length, end: value.length };
    const next = applyMark(sel, m, t("inputs.markdownSource.word"));
    onChange?.(next.value);
    // Put the selection on what was written, once the new text is in the box.
    requestAnimationFrame(() => {
      box.current?.focus();
      box.current?.setSelectionRange(next.start, next.end);
    });
  };

  const tool = (m: MarkdownMark, name: string, icon: ReactNode) => (
    <Tooltip label={name} openDelay={400}>
      <ActionIcon
        size={30}
        radius="md"
        variant="subtle"
        color="gray"
        aria-label={name}
        disabled={disabled || tab !== "write"}
        // Keep the selection: a plain click would move focus off the text it is about to format.
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => mark(m)}
      >
        {icon}
      </ActionIcon>
    </Tooltip>
  );

  return (
    <Input.Wrapper
      id={fieldId}
      label={label}
      description={description}
      error={error}
      required={required}
    >
      <div
        className={classes.field}
        data-error={error ? true : undefined}
        data-disabled={disabled || undefined}
      >
        <Tabs value={tab} onChange={setTab} classNames={{ list: classes.tabs }}>
          <div className={classes.head}>
            <Tabs.List>
              <Tabs.Tab value="write">{t("inputs.markdownSource.write")}</Tabs.Tab>
              <Tabs.Tab value="preview">{t("inputs.markdownSource.preview")}</Tabs.Tab>
            </Tabs.List>
            <div className={classes.toolbar} role="toolbar" aria-label={t("inputs.format.toolbar")}>
              {tool("bold", t("inputs.format.bold"), <IconBold size={16} />)}
              {tool("italic", t("inputs.format.italic"), <IconItalic size={16} />)}
              <span className={classes.divider} aria-hidden />
              {tool("h2", t("inputs.format.heading"), <IconH2 size={16} />)}
              {tool("h3", t("inputs.format.subheading"), <IconH3 size={16} />)}
              <span className={classes.divider} aria-hidden />
              {tool("bullets", t("inputs.format.bullets"), <IconList size={16} />)}
              {tool("numbers", t("inputs.format.numbers"), <IconListNumbers size={16} />)}
              {tool("link", t("inputs.markdownSource.link"), <IconLink size={16} />)}
            </div>
          </div>
          <Tabs.Panel value="write">
            <Textarea
              ref={box}
              id={fieldId}
              variant="unstyled"
              autosize
              minRows={minRows}
              maxRows={40}
              value={value}
              disabled={disabled}
              placeholder={placeholder ?? t("inputs.markdownSource.placeholder")}
              classNames={{ input: classes.text }}
              onChange={(e) => onChange?.(e.currentTarget.value)}
              onBlur={onBlur}
            />
          </Tabs.Panel>
          <Tabs.Panel value="preview">
            <div className={classes.preview}>
              <MarkdownView source={value} empty={t("inputs.markdownSource.nothing")} />
            </div>
          </Tabs.Panel>
        </Tabs>
      </div>
      <p className={classes.foot}>{t("inputs.markdownSource.help")}</p>
    </Input.Wrapper>
  );
}

/** `MarkdownSourceInput` bound to a react-hook-form field. */
export function RHFMarkdownSourceInput<T extends FieldValues>({
  control,
  name,
  ...props
}: RHFBaseProps<T> & Omit<MarkdownSourceInputProps, "value" | "onChange" | "onBlur" | "error">) {
  return <MarkdownSourceInput {...props} {...useRHFField(control, name)} />;
}
