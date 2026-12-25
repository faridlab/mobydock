import {
  ActionIcon,
  Button,
  FileButton,
  Group,
  Loader,
  Popover,
  TextInput,
  Tooltip,
} from "@mantine/core";
import {
  IconAlignCenter,
  IconAlignJustified,
  IconAlignLeft,
  IconAlignRight,
  IconArrowBackUp,
  IconArrowForwardUp,
  IconBold,
  IconH2,
  IconH3,
  IconItalic,
  IconLink,
  IconLinkOff,
  IconList,
  IconListNumbers,
  IconPhotoPlus,
  IconQuote,
  IconStrikethrough,
  IconUnderline,
} from "@tabler/icons-react";
import { type Editor, useEditorState } from "@tiptap/react";
import {
  createElement,
  Fragment,
  type KeyboardEvent,
  type ReactNode,
  useRef,
  useState,
} from "react";
import { useT } from "@/lib/i18n";
import { linkHref } from "./linkHref";
import classes from "./RichTextInput.module.css";

/** One button of the toolbar: a label for screen readers and the tooltip, and whether it is on now. */
function ToolButton({
  label,
  active,
  disabled,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip label={label} openDelay={400}>
      <ActionIcon
        size={30}
        radius="md"
        variant={active ? "light" : "subtle"}
        color={active ? "ink" : "gray"}
        aria-label={label}
        aria-pressed={active === undefined ? undefined : active}
        disabled={disabled}
        // Keep the selection: a plain click would blur the text it is about to format.
        onMouseDown={(e) => e.preventDefault()}
        onClick={onClick}
      >
        {children}
      </ActionIcon>
    </Tooltip>
  );
}

/**
 * The link button: a small form under it for the address, which takes a web page (http, https) or an email
 * (mailto) only. On a selection it links the selected words; on an existing link it changes that link; with
 * nothing selected it puts the address in as its own linked text.
 */
function LinkButton({ editor, disabled }: { editor: Editor; disabled: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [address, setAddress] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const active = editor.isActive("link");

  const show = () => {
    setAddress(String(editor.getAttributes("link").href ?? ""));
    setProblem(null);
    setOpen(true);
  };
  const apply = () => {
    const href = linkHref(address);
    if (!href) {
      setProblem(t("inputs.link.invalid"));
      return;
    }
    const chain = editor.chain().focus().extendMarkRange("link");
    if (editor.state.selection.empty && !active) {
      chain
        .insertContent({ type: "text", text: href, marks: [{ type: "link", attrs: { href } }] })
        .run();
    } else {
      chain.setLink({ href }).run();
    }
    setOpen(false);
  };

  return (
    <Popover
      opened={open}
      onChange={setOpen}
      position="bottom-start"
      withArrow
      trapFocus
      shadow="md"
    >
      <Popover.Target>
        <span>
          <ToolButton
            label={t("inputs.format.link")}
            active={active}
            disabled={disabled}
            onClick={() => (open ? setOpen(false) : show())}
          >
            <IconLink size={16} />
          </ToolButton>
        </span>
      </Popover.Target>
      <Popover.Dropdown>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            e.stopPropagation();
            apply();
          }}
        >
          <Group gap="xs" align="flex-end" wrap="nowrap">
            <TextInput
              size="xs"
              w={260}
              label={t("inputs.link.address")}
              placeholder={t("inputs.link.placeholder")}
              value={address}
              onChange={(e) => {
                setAddress(e.currentTarget.value);
                setProblem(null);
              }}
              error={problem}
              data-autofocus
            />
            <Button size="xs" type="submit">
              {t("inputs.link.apply")}
            </Button>
          </Group>
        </form>
      </Popover.Dropdown>
    </Popover>
  );
}

/**
 * A rich-text field's permanent toolbar (`RichTextInput`'s `toolbar`): bold, italic, underline, strike; a heading, a
 * subheading and a quote; the alignments; the two lists; a link and its removal; a picture where the field takes them;
 * undo and redo. Each button says what it does and whether it is on; Tab reaches the toolbar, and the arrow keys,
 * Home and End move along it.
 */
/** A button the toolbar can offer. */
export type RichTextTool =
  | "bold"
  | "italic"
  | "underline"
  | "strike"
  | "heading"
  | "subheading"
  | "quote"
  | "alignLeft"
  | "alignCenter"
  | "alignRight"
  | "alignJustify"
  | "bullets"
  | "numbers"
  | "link"
  | "unlink"
  | "image"
  | "undo"
  | "redo";

/** The toolbar's buttons, in groups split by a rule: what a field gets unless it names its own. */
export const DEFAULT_RICH_TEXT_TOOLS: readonly (readonly RichTextTool[])[] = [
  ["bold", "italic", "underline", "strike"],
  ["heading", "subheading", "quote"],
  ["alignLeft", "alignCenter", "alignRight", "alignJustify"],
  ["bullets", "numbers"],
  ["link", "unlink", "image"],
  ["undo", "redo"],
];

const ALIGN = {
  left: { key: "inputs.format.alignLeft", icon: IconAlignLeft },
  center: { key: "inputs.format.alignCenter", icon: IconAlignCenter },
  right: { key: "inputs.format.alignRight", icon: IconAlignRight },
  justify: { key: "inputs.format.alignJustify", icon: IconAlignJustified },
} as const;

export function RichTextToolbar({
  editor,
  onPickImage,
  uploading = false,
  tools = DEFAULT_RICH_TEXT_TOOLS,
}: {
  editor: Editor;
  /**
   * Which buttons, in which order, in groups split by a rule (`DEFAULT_RICH_TEXT_TOOLS` when absent). A product
   * matching an editor its staff already know names its own; a tool left out is not offered.
   */
  tools?: readonly (readonly RichTextTool[])[];
  /** Given, a picture button: the file picked is handed here to be stored and placed at the cursor. */
  onPickImage?: (file: File) => void;
  /** A picture is being stored: its button waits. */
  uploading?: boolean;
}) {
  const t = useT();
  const bar = useRef<HTMLDivElement>(null);
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      editable: e.isEditable,
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      underline: e.isActive("underline"),
      strike: e.isActive("strike"),
      h2: e.isActive("heading", { level: 2 }),
      h3: e.isActive("heading", { level: 3 }),
      quote: e.isActive("blockquote"),
      align: (["left", "center", "right", "justify"] as const).find((a) =>
        e.isActive({ textAlign: a }),
      ),
      bullet: e.isActive("bulletList"),
      ordered: e.isActive("orderedList"),
      link: e.isActive("link"),
      undo: e.can().undo(),
      redo: e.can().redo(),
    }),
  });
  const off = !state.editable;

  // Arrow keys along the toolbar, as a toolbar is expected to move.
  const move = (e: KeyboardEvent<HTMLDivElement>) => {
    const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
    if (!keys.includes(e.key) || !bar.current) return;
    const buttons = Array.from(
      bar.current.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"),
    );
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    e.preventDefault();
    const next =
      e.key === "Home"
        ? 0
        : e.key === "End"
          ? buttons.length - 1
          : (at + (e.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length;
    buttons[next]?.focus();
  };

  const align = (value: "left" | "center" | "right" | "justify") => (
    <ToolButton
      key={value}
      label={t(ALIGN[value].key)}
      active={state.align === value}
      disabled={off}
      onClick={() => editor.chain().focus().setTextAlign(value).run()}
    >
      {createElement(ALIGN[value].icon, { size: 16 })}
    </ToolButton>
  );

  /** One tool's button, or nothing for a tool the field does not offer (a picture without an uploader). */
  const tool = (id: RichTextTool): ReactNode => {
    switch (id) {
      case "bold":
        return (
          <ToolButton
            key={id}
            label={t("inputs.format.bold")}
            active={state.bold}
            disabled={off}
            onClick={() => editor.chain().focus().toggleBold().run()}
          >
            <IconBold size={16} />
          </ToolButton>
        );
      case "italic":
        return (
          <ToolButton
            key={id}
            label={t("inputs.format.italic")}
            active={state.italic}
            disabled={off}
            onClick={() => editor.chain().focus().toggleItalic().run()}
          >
            <IconItalic size={16} />
          </ToolButton>
        );
      case "underline":
        return (
          <ToolButton
            key={id}
            label={t("inputs.format.underline")}
            active={state.underline}
            disabled={off}
            onClick={() => editor.chain().focus().toggleUnderline().run()}
          >
            <IconUnderline size={16} />
          </ToolButton>
        );
      case "strike":
        return (
          <ToolButton
            key={id}
            label={t("inputs.format.strike")}
            active={state.strike}
            disabled={off}
            onClick={() => editor.chain().focus().toggleStrike().run()}
          >
            <IconStrikethrough size={16} />
          </ToolButton>
        );
      case "heading":
        return (
          <ToolButton
            key={id}
            label={t("inputs.format.heading")}
            active={state.h2}
            disabled={off}
            onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
          >
            <IconH2 size={16} />
          </ToolButton>
        );
      case "subheading":
        return (
          <ToolButton
            key={id}
            label={t("inputs.format.subheading")}
            active={state.h3}
            disabled={off}
            onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
          >
            <IconH3 size={16} />
          </ToolButton>
        );
      case "quote":
        return (
          <ToolButton
            key={id}
            label={t("inputs.format.quote")}
            active={state.quote}
            disabled={off}
            onClick={() => editor.chain().focus().toggleBlockquote().run()}
          >
            <IconQuote size={16} />
          </ToolButton>
        );
      case "alignLeft":
        return align("left");
      case "alignCenter":
        return align("center");
      case "alignRight":
        return align("right");
      case "alignJustify":
        return align("justify");
      case "bullets":
        return (
          <ToolButton
            key={id}
            label={t("inputs.format.bullets")}
            active={state.bullet}
            disabled={off}
            onClick={() => editor.chain().focus().toggleBulletList().run()}
          >
            <IconList size={16} />
          </ToolButton>
        );
      case "numbers":
        return (
          <ToolButton
            key={id}
            label={t("inputs.format.numbers")}
            active={state.ordered}
            disabled={off}
            onClick={() => editor.chain().focus().toggleOrderedList().run()}
          >
            <IconListNumbers size={16} />
          </ToolButton>
        );
      case "link":
        return <LinkButton key={id} editor={editor} disabled={off} />;
      case "unlink":
        return (
          <ToolButton
            key={id}
            label={t("inputs.format.unlink")}
            disabled={off || !state.link}
            onClick={() => editor.chain().focus().extendMarkRange("link").unsetLink().run()}
          >
            <IconLinkOff size={16} />
          </ToolButton>
        );
      case "image":
        return onPickImage ? (
          <FileButton
            key={id}
            onChange={(f) => f && onPickImage(f)}
            accept="image/*"
            disabled={off || uploading}
          >
            {(props) => (
              <ToolButton
                label={t("inputs.richImage.insert")}
                disabled={off || uploading}
                onClick={props.onClick}
              >
                {uploading ? <Loader size={14} /> : <IconPhotoPlus size={16} />}
              </ToolButton>
            )}
          </FileButton>
        ) : null;
      case "undo":
        return (
          <ToolButton
            key={id}
            label={t("inputs.format.undo")}
            disabled={off || !state.undo}
            onClick={() => editor.chain().focus().undo().run()}
          >
            <IconArrowBackUp size={16} />
          </ToolButton>
        );
      case "redo":
        return (
          <ToolButton
            key={id}
            label={t("inputs.format.redo")}
            disabled={off || !state.redo}
            onClick={() => editor.chain().focus().redo().run()}
          >
            <IconArrowForwardUp size={16} />
          </ToolButton>
        );
    }
  };

  // Each group's buttons, a rule between groups; a group with nothing to offer leaves no rule behind.
  const groups = tools.map((g) => g.map(tool).filter(Boolean)).filter((g) => g.length > 0);

  return (
    <div
      ref={bar}
      className={classes.toolbar}
      role="toolbar"
      aria-label={t("inputs.format.toolbar")}
      tabIndex={-1}
      onKeyDown={move}
    >
      {groups.map((g, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the groups are fixed for the toolbar's life
        <Fragment key={i}>
          {i > 0 ? <span className={classes.divider} aria-hidden /> : null}
          {g}
        </Fragment>
      ))}
    </div>
  );
}
