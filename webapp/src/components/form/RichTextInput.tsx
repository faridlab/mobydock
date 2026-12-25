import { ActionIcon, Box, Input, Paper } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import {
  IconBold,
  IconCode,
  IconH1,
  IconH2,
  IconItalic,
  IconList,
  IconListNumbers,
  IconQuote,
  IconStrikethrough,
} from "@tabler/icons-react";
import TextAlign from "@tiptap/extension-text-align";
import { Placeholder } from "@tiptap/extensions";
import { type Editor, EditorContent, useEditor } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import StarterKit from "@tiptap/starter-kit";
import { useEffect, useId, useRef, useState } from "react";
import type { FieldValues } from "react-hook-form";
import { getErrorMessage } from "@/lib/api/client";
import { CSP_NONCE } from "@/lib/cspNonce";
import { useT } from "@/lib/i18n";
import { editableNamedBy, labelForEditable } from "./editableLabel";
import { RichTextImageMenu } from "./RichTextImageMenu";
import classes from "./RichTextInput.module.css";
import { type RichTextTool, RichTextToolbar } from "./RichTextToolbar";
import { type RHFBaseProps, useRHFField } from "./rhfBase";
import {
  hasHeldImages,
  NEW_IMAGE_STYLE,
  RichTextImage,
  storeHeldImages,
  withReachableImages,
} from "./richTextImage";
import { tablesAsLines } from "./richTextPaste";

/**
 * Long-form rich text, edited the way a document is rather than the way a form
 * field is.
 *
 * There is no toolbar. Structure comes from what you type — `# ` opens a
 * heading, `- ` a list, `> ` a quote, ``` a code block, `**bold**` bold — which
 * StarterKit's input rules already provide; formatting an EXISTING passage is
 * what the selection bubble below is for. A permanent toolbar would spend the
 * top of every field on buttons that are wrong for most of the writing done
 * under them.
 *
 * `toolbar` is for a field whose writers expect buttons (a shop's staff editing
 * a product description): a small permanent toolbar over the text, with bold,
 * italic, the two lists, a link (web or email only) and undo/redo, in place of
 * the selection bubble.
 *
 * The value is an HTML string, which is what the fields this serves already
 * hold (`body_html` and the long `body` / `content` columns). It is deliberately
 * NOT wired to the hundreds of short `description` fields: they are capped
 * plain-text columns, and markup in one is corrupt data, not formatting.
 */
export interface RichTextInputProps {
  value?: string;
  onChange?: (html: string) => void;
  onBlur?: () => void;
  label?: string;
  description?: string;
  error?: string;
  placeholder?: string;
  disabled?: boolean;
  /** A permanent toolbar over the text instead of the selection bubble (see above). */
  toolbar?: boolean;
  /**
   * Stores a picture and answers its address. Given, the field takes pictures: a toolbar button, a paste or a drop
   * puts them where the text is, shown as they will read, and a click on one sizes it, words it or removes it.
   * A rejected promise is said in a notice and leaves the text as it was.
   */
  uploadImage?: (file: File) => Promise<string>;
  /** The toolbar's buttons and their order, in groups (`DEFAULT_RICH_TEXT_TOOLS` when absent). */
  toolbarTools?: readonly (readonly RichTextTool[])[];
  /**
   * The product's own say over pasted HTML, after a table has become lines and before the editor reads it: a field
   * whose writers expect an older editor's paste (only bold and italic kept, every block a line) shapes it here.
   */
  transformPastedHtml?: (html: string) => string;
}

/**
 * The editor's formatting, in one place: StarterKit (with underline and strike) and paragraph and heading
 * alignment, and pictures where the field takes them (`images`). A screen that checks whether a stored page fits the
 * editor reads it with these same extensions, so a page made here always fits.
 */
export function richTextExtensions(options: { images?: boolean } = {}) {
  return [
    StarterKit,
    TextAlign.configure({ types: ["heading", "paragraph"] }),
    ...(options.images ? [RichTextImage] : []),
  ];
}

/** One formatting button in the selection bubble. */
function BubbleButton({
  editor,
  active,
  onClick,
  label,
  children,
}: {
  editor: Editor;
  active: boolean;
  onClick: () => void;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <ActionIcon
      size="sm"
      variant={active ? "light" : "subtle"}
      color={active ? "brand" : "gray"}
      aria-label={label}
      title={label}
      // The bubble lives outside the editor's DOM, so a plain click would blur
      // the selection it is about to format — and format nothing.
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        onClick();
        editor.commands.focus();
      }}
    >
      {children}
    </ActionIcon>
  );
}

export function RichTextInput({
  value = "",
  onChange,
  onBlur,
  label,
  description,
  error,
  placeholder,
  disabled,
  toolbar = false,
  uploadImage,
  toolbarTools,
  transformPastedHtml,
}: RichTextInputProps) {
  const t = useT();
  const labelId = useId();
  const images = Boolean(uploadImage);
  // Read by the editor's paste and drop handlers, which are set once when it is made.
  const upload = useRef(uploadImage);
  upload.current = uploadImage;
  const ownPaste = useRef(transformPastedHtml);
  ownPaste.current = transformPastedHtml;
  /** Pasted HTML as the editor takes it: tables as lines, the product's own shaping, unreachable pictures left out. */
  const shapePasted = (html: string) => {
    const lines = tablesAsLines(html);
    const own = ownPaste.current ? ownPaste.current(lines) : lines;
    return images ? withReachableImages(own) : own;
  };
  const editorRef = useRef<Editor | null>(null);
  const [uploading, setUploading] = useState(0);

  /** Stores each picture in turn and puts it at `at` (the cursor when absent), one after another. */
  const placeImages = async (files: readonly File[], at?: number) => {
    const store = upload.current;
    let pos = at;
    for (const file of files) {
      if (!store) return;
      setUploading((n) => n + 1);
      try {
        const src = await store(file);
        const e = editorRef.current;
        if (!e) return;
        const where = pos ?? e.state.selection.to;
        e.chain()
          .focus()
          .insertContentAt(where, {
            type: "image",
            attrs: { src, alt: "", style: NEW_IMAGE_STYLE },
          })
          .run();
        pos = where + 1;
      } catch (err) {
        notifications.show({
          color: "red",
          title: t("inputs.richImage.failed"),
          message: getErrorMessage(err),
        });
      } finally {
        setUploading((n) => n - 1);
      }
    }
  };
  /** Pasted HTML holding pictures inside itself: each stored as a file first, then the whole pasted at the cursor. */
  const pasteWithHeldImages = async (html: string) => {
    const store = upload.current;
    if (!store) return;
    setUploading((n) => n + 1);
    try {
      const done = await storeHeldImages(html, store, t("inputs.richImage.pastedName"));
      editorRef.current?.chain().focus().insertContent(shapePasted(done.html)).run();
      if (done.failed)
        notifications.show({
          color: "red",
          title: t("inputs.richImage.failed"),
          message: t("inputs.richImage.someLeftOut", { count: done.failed }),
        });
    } finally {
      setUploading((n) => n - 1);
    }
  };
  const imageFiles = (list: FileList | null | undefined) =>
    Array.from(list ?? []).filter((f) => f.type.startsWith("image/"));

  const editor = useEditor({
    // Create the editor after React commits. A suspended render can leave a render-time editor alive long enough
    // for Tiptap to dispose it, before the value-sync effect reads its document.
    immediatelyRender: false,
    injectNonce: CSP_NONCE,
    editorProps: {
      attributes: editableNamedBy(label ? labelId : undefined),
      // Formatted text pastes as the editor's own formatting (bold, italic, headings, lists, links…), each source's
      // classes and styles left behind; a picture in it that no reader could open is left out.
      // A table, which the editor holds none of, becomes one line per row ("label : value") instead of running together.
      transformPastedHTML: (html) => shapePasted(html),
      // A picture pasted or dropped in is stored and placed; anything else (text, formatted text) pastes as usual.
      handlePaste: (_view, event) => {
        const files = imageFiles(event.clipboardData?.files);
        const html = event.clipboardData?.getData("text/html") ?? "";
        // Formatted text holding pictures inside itself (`data:`): the pictures become stored files, never bytes.
        if (images && !files.length && hasHeldImages(html)) {
          event.preventDefault();
          void pasteWithHeldImages(html);
          return true;
        }
        if (!images || !files.length) return false;
        event.preventDefault();
        void placeImages(files);
        return true;
      },
      handleDrop: (view, event, _slice, moved) => {
        const files = imageFiles((event as DragEvent).dataTransfer?.files);
        if (!images || moved || !files.length) return false;
        event.preventDefault();
        const at = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
        void placeImages(files, at);
        return true;
      },
    },
    extensions: [
      ...richTextExtensions({ images }),
      Placeholder.configure({ placeholder: placeholder ?? t("inputs.richText.placeholder") }),
    ],
    content: value,
    editable: !disabled,
    onUpdate: ({ editor: e }) => {
      // An empty document serialises to "<p></p>", which is not empty as far as
      // a required check or a diff is concerned — report it as the empty string
      // the field started as.
      onChange?.(e.isEmpty ? "" : e.getHTML());
    },
    onBlur: () => onBlur?.(),
  });
  editorRef.current = editor;

  // The form can replace the value under us — a reset, a record loaded after
  // first paint. Writing it back unconditionally would fight the user's typing,
  // so this only runs when the incoming value is not what the editor holds.
  useEffect(() => {
    if (!editor) return;
    const current = editor.isEmpty ? "" : editor.getHTML();
    // Loading a value is not an edit either: kept out of the undo history, so Undo never offers to take it back.
    if (value !== current)
      editor
        .chain()
        .setMeta("addToHistory", false)
        .setContent(value || "", { emitUpdate: false })
        .run();
  }, [editor, value]);

  // Not an edit: tiptap reports an update from `setEditable` unless told not to, and the field would then
  // hand back its value, normalised, as a change the person never made.
  useEffect(() => {
    editor?.setEditable(!disabled, false);
  }, [editor, disabled]);

  return (
    <Input.Wrapper
      label={label}
      description={description}
      error={error}
      {...labelForEditable(labelId, () => editor?.commands.focus())}
    >
      <Box
        className={classes.editor}
        data-toolbar={toolbar || undefined}
        data-error={toolbar && error ? true : undefined}
        mt={label || description ? 6 : 0}
      >
        {editor && toolbar ? (
          <RichTextToolbar
            editor={editor}
            tools={toolbarTools}
            onPickImage={images ? (file) => void placeImages([file]) : undefined}
            uploading={uploading > 0}
          />
        ) : null}
        {editor && images ? <RichTextImageMenu editor={editor} /> : null}
        {editor && !toolbar && (
          <BubbleMenu
            editor={editor}
            // A selected picture has its own menu.
            shouldShow={({ editor: e, state }) =>
              !state.selection.empty && !e.isActive("image") && e.isEditable
            }
          >
            <Paper
              shadow="sm"
              radius="md"
              p={4}
              withBorder
              style={{ display: "flex", gap: 2 }}
              // Formatting an existing passage, which typing rules cannot reach.
            >
              <BubbleButton
                editor={editor}
                label={t("inputs.format.bold")}
                active={editor.isActive("bold")}
                onClick={() => editor.chain().focus().toggleBold().run()}
              >
                <IconBold size={14} />
              </BubbleButton>
              <BubbleButton
                editor={editor}
                label={t("inputs.format.italic")}
                active={editor.isActive("italic")}
                onClick={() => editor.chain().focus().toggleItalic().run()}
              >
                <IconItalic size={14} />
              </BubbleButton>
              <BubbleButton
                editor={editor}
                label={t("inputs.format.strike")}
                active={editor.isActive("strike")}
                onClick={() => editor.chain().focus().toggleStrike().run()}
              >
                <IconStrikethrough size={14} />
              </BubbleButton>
              <BubbleButton
                editor={editor}
                label={t("inputs.format.code")}
                active={editor.isActive("code")}
                onClick={() => editor.chain().focus().toggleCode().run()}
              >
                <IconCode size={14} />
              </BubbleButton>
              <BubbleButton
                editor={editor}
                label={t("inputs.format.h1")}
                active={editor.isActive("heading", { level: 1 })}
                onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
              >
                <IconH1 size={14} />
              </BubbleButton>
              <BubbleButton
                editor={editor}
                label={t("inputs.format.h2")}
                active={editor.isActive("heading", { level: 2 })}
                onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
              >
                <IconH2 size={14} />
              </BubbleButton>
              <BubbleButton
                editor={editor}
                label={t("inputs.format.bullets")}
                active={editor.isActive("bulletList")}
                onClick={() => editor.chain().focus().toggleBulletList().run()}
              >
                <IconList size={14} />
              </BubbleButton>
              <BubbleButton
                editor={editor}
                label={t("inputs.format.numbers")}
                active={editor.isActive("orderedList")}
                onClick={() => editor.chain().focus().toggleOrderedList().run()}
              >
                <IconListNumbers size={14} />
              </BubbleButton>
              <BubbleButton
                editor={editor}
                label={t("inputs.format.quote")}
                active={editor.isActive("blockquote")}
                onClick={() => editor.chain().focus().toggleBlockquote().run()}
              >
                <IconQuote size={14} />
              </BubbleButton>
            </Paper>
          </BubbleMenu>
        )}
        <EditorContent editor={editor} />
      </Box>
    </Input.Wrapper>
  );
}

export function RHFRichTextInput<T extends FieldValues>({
  control,
  name,
  ...props
}: RHFBaseProps<T> & Omit<RichTextInputProps, "value" | "onChange" | "error">) {
  return <RichTextInput {...props} {...useRHFField(control, name)} />;
}
