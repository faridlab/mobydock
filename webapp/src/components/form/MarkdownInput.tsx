import { ActionIcon, Box, Input, Tooltip } from "@mantine/core";
import {
  IconBold,
  IconH2,
  IconH3,
  IconItalic,
  IconList,
  IconListNumbers,
} from "@tabler/icons-react";
import { Placeholder } from "@tiptap/extensions";
import { Markdown } from "@tiptap/markdown";
import { type Editor, EditorContent, useEditor, useEditorState } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useEffect, useId, useRef, useState } from "react";
import type { FieldValues } from "react-hook-form";
import { CSP_NONCE } from "@/lib/cspNonce";
import { useT } from "@/lib/i18n";
import { editableNamedBy, labelForEditable } from "./editableLabel";
import classes from "./MarkdownInput.module.css";
import { type RHFBaseProps, useRHFField } from "./rhfBase";

/**
 * A text field edited with formatting in view and saved as Markdown: paragraphs, bold, italic, two heading sizes
 * and bulleted and numbered lists. Nothing else: no links, images, code or raw HTML, so what a person writes here
 * can be shown anywhere once rendered safely, and read as plain text where formatting has no place (a feed, a
 * search result).
 *
 * The value is the Markdown text. The field reports a change only when the person edits it: opening a value and
 * leaving it untouched keeps it exactly as it was, whatever the editor would write for it.
 */
export interface MarkdownInputProps {
  value?: string;
  onChange?: (markdown: string) => void;
  onBlur?: () => void;
  label?: string;
  description?: string;
  error?: string;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
}

/** How tall the text may stand before the field folds it, in pixels; the person can expand it. */
export const CAPPED_HEIGHT = 320;

/** The editor's Markdown, without the blank lines it ends with; an empty document is the empty string. */
const markdownOf = (editor: Editor): string =>
  editor.isEmpty ? "" : editor.getMarkdown().replace(/\s+$/, "");

/** The only marks and blocks the field allows. */
const extensions = (placeholder: string) => [
  StarterKit.configure({
    heading: { levels: [2, 3] },
    blockquote: false,
    code: false,
    codeBlock: false,
    horizontalRule: false,
    link: false,
    strike: false,
    underline: false,
  }),
  Placeholder.configure({ placeholder }),
  Markdown,
];

function ToolButton({
  editor,
  label,
  active,
  onClick,
  onTouch,
  children,
}: {
  editor: Editor;
  label: string;
  active: boolean;
  onClick: () => void;
  /** The person is working in the field. */
  onTouch: () => void;
  children: React.ReactNode;
}) {
  return (
    <Tooltip label={label} openDelay={400}>
      <ActionIcon
        size={30}
        radius="md"
        variant={active ? "light" : "subtle"}
        color={active ? "ink" : "gray"}
        aria-label={label}
        aria-pressed={active}
        disabled={!editor.isEditable}
        // Keep the selection: a plain click would blur the text it is about to format.
        onMouseDown={(e) => {
          e.preventDefault();
          onTouch();
        }}
        onClick={onClick}
      >
        {children}
      </ActionIcon>
    </Tooltip>
  );
}

export function MarkdownInput({
  value = "",
  onChange,
  onBlur,
  label,
  description,
  error,
  placeholder,
  disabled,
  required,
}: MarkdownInputProps) {
  const t = useT();
  // Set once the person works in the field (focus, a toolbar button). Loading a value can raise an update of its
  // own; until the field is touched nothing is reported, so an opened value is saved back exactly as it came.
  const touched = useRef(false);
  const labelId = useId();
  const editor = useEditor({
    injectNonce: CSP_NONCE,
    editorProps: { attributes: editableNamedBy(label ? labelId : undefined) },
    extensions: extensions(placeholder ?? t("inputs.markdown.placeholder")),
    content: value,
    contentType: "markdown",
    editable: !disabled,
    onFocus: () => {
      touched.current = true;
    },
    onUpdate: ({ editor: e }) => {
      if (touched.current) onChange?.(markdownOf(e));
    },
    onBlur: () => onBlur?.(),
  });

  // The form can replace the value under us (a reset, a record loaded after first paint). Writing it back on every
  // render would fight the typing, so it is loaded only when it is not what the editor already holds.
  useEffect(() => {
    if (!editor) return;
    const current = markdownOf(editor);
    if (value !== current) {
      editor.commands.setContent(value || "", { contentType: "markdown", emitUpdate: false });
    }
  }, [editor, value]);

  useEffect(() => {
    editor?.setEditable(!disabled);
  }, [editor, disabled]);

  const touch = () => {
    touched.current = true;
  };

  // A long text stands at most `CAPPED_HEIGHT` tall, scrolling within, with Expand under it; a short one is as
  // tall as it is and has no button. Measured on the text itself, so it holds folded or not.
  const body = useRef<HTMLDivElement>(null);
  const [long, setLong] = useState(false);
  const [expanded, setExpanded] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-measured when the text changes
  useEffect(() => {
    const el = body.current;
    if (!el) return;
    const measure = () => setLong(el.scrollHeight > CAPPED_HEIGHT);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    // A narrower field wraps the same words onto more lines.
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [value, editor]);

  const state = useEditorState({
    editor,
    selector: ({ editor: e }) =>
      e
        ? {
            bold: e.isActive("bold"),
            italic: e.isActive("italic"),
            h2: e.isActive("heading", { level: 2 }),
            h3: e.isActive("heading", { level: 3 }),
            bullet: e.isActive("bulletList"),
            ordered: e.isActive("orderedList"),
          }
        : null,
  });

  return (
    <Input.Wrapper
      label={label}
      description={description}
      error={error}
      required={required}
      {...labelForEditable(labelId, () => editor?.commands.focus())}
    >
      <Box
        className={classes.field}
        data-error={error ? true : undefined}
        data-disabled={disabled || undefined}
        mt={label || description ? 6 : 0}
      >
        {editor && state ? (
          <div className={classes.toolbar} role="toolbar" aria-label={t("inputs.format.toolbar")}>
            <ToolButton
              onTouch={touch}
              editor={editor}
              label={t("inputs.format.bold")}
              active={state.bold}
              onClick={() => editor.chain().focus().toggleBold().run()}
            >
              <IconBold size={16} />
            </ToolButton>
            <ToolButton
              onTouch={touch}
              editor={editor}
              label={t("inputs.format.italic")}
              active={state.italic}
              onClick={() => editor.chain().focus().toggleItalic().run()}
            >
              <IconItalic size={16} />
            </ToolButton>
            <span className={classes.divider} aria-hidden />
            <ToolButton
              onTouch={touch}
              editor={editor}
              label={t("inputs.format.heading")}
              active={state.h2}
              onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
            >
              <IconH2 size={16} />
            </ToolButton>
            <ToolButton
              onTouch={touch}
              editor={editor}
              label={t("inputs.format.subheading")}
              active={state.h3}
              onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
            >
              <IconH3 size={16} />
            </ToolButton>
            <span className={classes.divider} aria-hidden />
            <ToolButton
              onTouch={touch}
              editor={editor}
              label={t("inputs.format.bullets")}
              active={state.bullet}
              onClick={() => editor.chain().focus().toggleBulletList().run()}
            >
              <IconList size={16} />
            </ToolButton>
            <ToolButton
              onTouch={touch}
              editor={editor}
              label={t("inputs.format.numbers")}
              active={state.ordered}
              onClick={() => editor.chain().focus().toggleOrderedList().run()}
            >
              <IconListNumbers size={16} />
            </ToolButton>
          </div>
        ) : null}
        <div
          ref={body}
          className={classes.capped}
          data-capped={long && !expanded ? true : undefined}
        >
          <EditorContent editor={editor} className={classes.body} />
        </div>
        {long ? (
          <button
            type="button"
            className={classes.more}
            aria-expanded={expanded}
            onClick={() => setExpanded((open) => !open)}
          >
            {expanded ? t("inputs.markdown.collapse") : t("inputs.markdown.expand")}
          </button>
        ) : null}
      </Box>
    </Input.Wrapper>
  );
}

/** `MarkdownInput` bound to a react-hook-form field. */
export function RHFMarkdownInput<T extends FieldValues>({
  control,
  name,
  ...props
}: RHFBaseProps<T> & Omit<MarkdownInputProps, "value" | "onChange" | "onBlur" | "error">) {
  return <MarkdownInput {...props} {...useRHFField(control, name)} />;
}
