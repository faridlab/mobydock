import { ActionIcon, Button, Group, Paper, Popover, TextInput, Tooltip } from "@mantine/core";
import { IconTrash } from "@tabler/icons-react";
import { type Editor, useEditorState } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import { useState } from "react";
import { useT } from "@/lib/i18n";
import { imageWidthOf, styleWithWidth } from "./richTextImage";

/** The widths a picture can be given, in percent of the text; null is its own size, never wider than the text. */
const WIDTHS = [
  { percent: 33, key: "inputs.richImage.small" },
  { percent: 50, key: "inputs.richImage.medium" },
  { percent: 100, key: "inputs.richImage.full" },
  { percent: null, key: "inputs.richImage.original" },
] as const;

/**
 * What a selected picture offers, beside it: a width (a third, half or the whole of the text, or its own size), the
 * words that stand for it when it cannot be seen, and its removal. A click on a picture selects it.
 */
export function RichTextImageMenu({ editor }: { editor: Editor }) {
  const t = useT();
  const [altOpen, setAltOpen] = useState(false);
  const [alt, setAlt] = useState("");
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const attrs = e.getAttributes("image") as { style?: string | null; alt?: string | null };
      return { width: imageWidthOf(attrs.style), style: attrs.style ?? null, alt: attrs.alt ?? "" };
    },
  });
  const setWidth = (percent: number | null) =>
    editor
      .chain()
      .focus()
      .updateAttributes("image", { style: styleWithWidth(state.style, percent) })
      .run();

  return (
    <BubbleMenu
      editor={editor}
      pluginKey="richTextImageMenu"
      shouldShow={({ editor: e }) => e.isEditable && e.isActive("image")}
    >
      <Paper shadow="sm" radius="md" p={4} withBorder>
        <Group gap={4} wrap="nowrap">
          {WIDTHS.map(({ percent, key }) => (
            <Button
              key={key}
              size="compact-xs"
              variant={state.width === percent ? "light" : "subtle"}
              color={state.width === percent ? "ink" : "gray"}
              aria-pressed={state.width === percent}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setWidth(percent)}
            >
              {t(key)}
            </Button>
          ))}
          <Popover
            opened={altOpen}
            onChange={setAltOpen}
            position="bottom"
            withArrow
            trapFocus
            shadow="md"
          >
            <Popover.Target>
              <Button
                size="compact-xs"
                variant="subtle"
                color="gray"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setAlt(state.alt);
                  setAltOpen((o) => !o);
                }}
              >
                {t("inputs.richImage.alt")}
              </Button>
            </Popover.Target>
            <Popover.Dropdown>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  editor.chain().focus().updateAttributes("image", { alt: alt.trim() }).run();
                  setAltOpen(false);
                }}
              >
                <Group gap="xs" align="flex-end" wrap="nowrap">
                  <TextInput
                    size="xs"
                    w={240}
                    label={t("inputs.richImage.alt")}
                    placeholder={t("inputs.richImage.altPlaceholder")}
                    value={alt}
                    onChange={(e) => setAlt(e.currentTarget.value)}
                    data-autofocus
                  />
                  <Button size="xs" type="submit">
                    {t("inputs.link.apply")}
                  </Button>
                </Group>
              </form>
            </Popover.Dropdown>
          </Popover>
          <Tooltip label={t("inputs.richImage.remove")} openDelay={400}>
            <ActionIcon
              size="sm"
              variant="subtle"
              color="red"
              aria-label={t("inputs.richImage.remove")}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => editor.chain().focus().deleteSelection().run()}
            >
              <IconTrash size={14} />
            </ActionIcon>
          </Tooltip>
        </Group>
      </Paper>
    </BubbleMenu>
  );
}
