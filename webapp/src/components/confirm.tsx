import { Box, Button } from "@mantine/core";
import { modals } from "@mantine/modals";
import { t } from "@/lib/i18n/core";
import { keycap } from "./keycap";
import { footerBand } from "./primitives";

type ConfirmSettings = Parameters<typeof modals.openConfirmModal>[0];

/**
 * `modals.openConfirmModal` with the design's dialog bands.
 *
 * The theme dresses the modal's chrome, but a confirm dialog's actions are
 * rendered by `@mantine/modals` itself — a plain right-aligned Group at the end
 * of the body — so the footer band has to be arranged from the outside. Two
 * props do it: the modal's own padding is dropped so the band can run to the
 * content's edges, and the content is given that padding back here, leaving the
 * action row free to paint itself as the band. The header pads itself again for
 * the same reason, since Mantine drives header and body from the one value.
 *
 * The alternative — pulling the row out to the edges with negative margins —
 * fights the `mt` the modal manager puts on it, and lands on whether an inline
 * style or a style prop wins. This composes instead.
 *
 * Wrapping is what makes this worth having at all: the app opens these from
 * several screens, and a band restated at each call site is one paste away from
 * drifting.
 */
export function openConfirm(settings: ConfirmSettings) {
  const { children, ...rest } = settings;
  return modals.openConfirmModal({
    padding: 0,
    styles: { header: { paddingInline: 18 } },
    // Bottom spacing comes from the `mb` the modal manager already wraps
    // children in, so padding it here too would double the gap above the band.
    children: children ? (
      <Box pt={16} px={18}>
        {children}
      </Box>
    ) : undefined,
    groupProps: {
      // Overriding the manager's own `mt`, which it spreads these props after.
      mt: 0,
      // The quiet way out on the left, the committing action on the right —
      // the same split `Sheet` uses, so both kinds of dialog read alike.
      justify: "space-between",
      style: footerBand,
    },
    // The way out is dressed exactly as the edit sheet's: a quiet text button
    // carrying the key that does the same thing. Escape is the only shortcut
    // advertised because it is the only one wired — Mantine closes on it —
    // and both kinds of dialog now read alike.
    cancelProps: { variant: "subtle", rightSection: keycap("esc") },
    ...rest,
  });
}

/**
 * A dialog that only has something to say — no choice to make.
 *
 * `modals.open` gives such a modal a header and a body and stops there, so the
 * one action it does have (leaving) is left to the close glyph in the corner.
 * That reads as a dialog missing its footer next to the two kinds that have
 * one, and it leaves Escape working but unadvertised. This adds the band with
 * the same way out the others carry.
 */
export function openNotice({
  closeLabel = t("common.close"),
  ...settings
}: Parameters<typeof modals.open>[0] & {
  /** Wording of the way out, when acknowledging reads better than dismissing. */
  closeLabel?: string;
}) {
  const { children, ...rest } = settings;
  const id = modals.open({
    padding: 0,
    styles: { header: { paddingInline: 18 } },
    children: (
      <>
        <Box pt={16} px={18} pb={16}>
          {children}
        </Box>
        <Box style={footerBand}>
          <Button
            variant="subtle"
            size="sm"
            rightSection={keycap("esc")}
            onClick={() => modals.close(id)}
          >
            {closeLabel}
          </Button>
        </Box>
      </>
    ),
    ...rest,
  });
  return id;
}

export interface Choice<T extends string> {
  value: T;
  label: string;
  /** The committing choice: the dark pill on the right. The others are neutral. */
  primary?: boolean;
}

/**
 * A dialog that asks for one of a few answers, with the same band as a confirm: the quiet way out on the left
 * (Escape does the same), the answers on the right, the main one last. It resolves with the chosen value, or
 * `"cancel"` when the person leaves the dialog any other way.
 *
 *   const answer = await askChoice({
 *     title: "Leave with unsaved changes?",
 *     choices: [{ value: "discard", label: "Discard changes" }, { value: "save", label: "Save", primary: true }],
 *   });
 */
export function askChoice<T extends string>({
  title,
  body,
  choices,
  cancelLabel = t("common.cancel"),
}: {
  title: React.ReactNode;
  body?: React.ReactNode;
  choices: Choice<T>[];
  cancelLabel?: string;
}): Promise<T | "cancel"> {
  return new Promise((resolve) => {
    let settled = false;
    const settle = (answer: T | "cancel") => {
      if (settled) return;
      settled = true;
      resolve(answer);
    };
    const id = modals.open({
      title,
      padding: 0,
      styles: { header: { paddingInline: 18 } },
      onClose: () => settle("cancel"),
      children: (
        <>
          {body ? (
            <Box pt={16} px={18} pb={16}>
              {body}
            </Box>
          ) : null}
          <Box style={footerBand}>
            <Button
              variant="subtle"
              size="sm"
              rightSection={keycap("esc")}
              onClick={() => modals.close(id)}
            >
              {cancelLabel}
            </Button>
            <Box style={{ display: "flex", gap: 8 }}>
              {choices.map((choice) => (
                <Button
                  key={choice.value}
                  size="sm"
                  variant={choice.primary ? "filled" : "default"}
                  data-autofocus={choice.primary || undefined}
                  onClick={() => {
                    settle(choice.value);
                    modals.close(id);
                  }}
                >
                  {choice.label}
                </Button>
              ))}
            </Box>
          </Box>
        </>
      ),
    });
  });
}
