import { ActionIcon, Button, Text, TextInput, Tooltip, VisuallyHidden } from "@mantine/core";
import { IconCheck, IconCopy } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import { useT } from "@/lib/i18n";
import c from "./copyField.module.css";

/**
 * Copy `text` to the clipboard. Uses the async clipboard where the page may (a secure context), else selects
 * the text in `fallbackTarget` and asks the browser to copy the selection. Resolves to how it went:
 * "copied", or "selected" when the person has to finish with Ctrl+C.
 */
export async function copyText(
  text: string,
  fallbackTarget?: HTMLInputElement | null,
): Promise<"copied" | "selected"> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return "copied";
    }
  } catch {
    // Denied or unavailable: fall through to selecting the text.
  }
  if (fallbackTarget) {
    fallbackTarget.focus();
    fallbackTarget.select();
    try {
      if (typeof document !== "undefined" && document.execCommand?.("copy")) return "copied";
    } catch {
      // Not allowed either; the text stays selected for the person to copy.
    }
  }
  return "selected";
}

/**
 * A value that is read and copied, not edited: an API key, a webhook address, a tracking link. The value sits
 * in a read-only field, one tap selects all of it, and "Copy" puts it on the clipboard and says "Copied" for a
 * moment. Where the clipboard is not available the text is selected instead and the field says to press Ctrl+C.
 */
export function CopyField({
  value,
  label,
  description,
  mono = false,
}: {
  value: string;
  label?: string;
  description?: string;
  /** Keys and ids read better in the mono face; a link does not. */
  mono?: boolean;
}) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<"idle" | "copied" | "selected">("idle");

  useEffect(() => {
    if (state === "idle") return;
    const timer = setTimeout(() => setState("idle"), 2000);
    return () => clearTimeout(timer);
  }, [state]);

  return (
    <div>
      <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
        <TextInput
          ref={input}
          readOnly
          label={label}
          description={description}
          value={value}
          style={{ flex: 1, minWidth: 0 }}
          onFocus={(e) => e.currentTarget.select()}
          styles={mono ? { input: { fontFamily: "var(--bb-mono)", fontSize: 13 } } : undefined}
        />
        <Button
          variant="default"
          leftSection={state === "copied" ? <IconCheck size={15} /> : <IconCopy size={15} />}
          aria-label={label ? t("shared.copy.copy", { what: label }) : undefined}
          onClick={async () => setState(await copyText(value, input.current))}
          style={{ flex: "none", minHeight: 40 }}
        >
          {state === "copied" ? t("common.copied") : t("common.copy")}
        </Button>
      </div>
      {/* One polite line, said after the press: copied, or what to do instead. */}
      <Text role="status" fz={12} c="var(--bb-dim)" mt={state === "selected" ? 4 : 0}>
        {state === "copied" ? <VisuallyHidden>{t("common.copied")}</VisuallyHidden> : null}
        {state === "selected" ? t("shared.copy.select") : null}
      </Text>
    </div>
  );
}

/**
 * A small copy button for a value that is already on screen as text (an order number in a heading, a tracking
 * number in a line): the copy mark, a check for two seconds once copied, and "Copied" said to assistive
 * technology. Named "Copy <label>". Where the clipboard is refused it says to copy by hand.
 */
export function CopyIconButton({
  value,
  label,
  size = 28,
}: {
  value: string;
  /** What is copied, for the button's name: "order number". */
  label: string;
  size?: number;
}) {
  const t = useT();
  const [state, setState] = useState<"idle" | "copied" | "selected">("idle");

  useEffect(() => {
    if (state === "idle") return;
    const timer = setTimeout(() => setState("idle"), 2000);
    return () => clearTimeout(timer);
  }, [state]);

  return (
    <>
      <Tooltip
        label={state === "selected" ? t("shared.copy.manual") : t("common.copied")}
        opened={state !== "idle"}
        withinPortal
      >
        <ActionIcon
          variant="subtle"
          color="gray"
          radius="xl"
          size={size}
          className={c.copyIcon}
          aria-label={t("shared.copy.copy", { what: label })}
          onClick={async () => setState(await copyText(value))}
        >
          {state === "copied" ? <IconCheck size={15} /> : <IconCopy size={15} stroke={1.6} />}
        </ActionIcon>
      </Tooltip>
      <VisuallyHidden role="status">{state === "copied" ? t("common.copied") : ""}</VisuallyHidden>
    </>
  );
}
