import { Box, Modal, type ModalProps } from "@mantine/core";
import type { ReactNode } from "react";
import { footerBand } from "./primitives";

/**
 * A dialog with the design's three bands: a titled header, the content, and a
 * sunken footer holding the actions.
 *
 * The chrome — radius, shadow, overlay, the hairline under the header — is set
 * once on `Modal` in the theme, so a plain `<Modal>` already looks right and
 * this component exists for the one thing a theme cannot supply: Mantine's
 * Modal has header and body slots but no footer, and the design parks the
 * actions on a tinted band below the content rather than floating them at the
 * end of it. That band is structure, not style, so it has to be composed.
 *
 * `footer` is laid out as a row with its ends pushed apart, which is the shape
 * the design uses everywhere: the quiet half on the left (a caption, a cancel,
 * a keyboard hint) and the committing action on the right.
 */
export function Sheet({
  opened,
  onClose,
  title,
  icon,
  footer,
  children,
  p = 18,
  ...rest
}: {
  opened: boolean;
  onClose: () => void;
  title?: ReactNode;
  /** Small glyph before the title, as the design's dialogs carry. */
  icon?: ReactNode;
  /** Actions band. Two children read as left/right; one sits left. */
  footer?: ReactNode;
  children: ReactNode;
  /** Padding of the content band only — the footer keeps its own. */
  p?: number | string;
} & Omit<ModalProps, "opened" | "onClose" | "title" | "children">) {
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      // The glyph in the corner has no words of its own.
      title={
        title ? (
          // A span rather than a Group: Mantine renders the title inside an
          // <h2>, whose content model is phrasing, and a div there is invalid.
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            {icon}
            {title}
          </span>
        ) : undefined
      }
      styles={{
        // Column layout so the content band absorbs the free space and the
        // footer keeps its height. Without `minHeight: 0` the scroll below
        // cannot shrink, and a long form would push the actions out of a
        // dialog that has already hit its max height.
        content: { display: "flex", flexDirection: "column" },
        body: { padding: 0, flex: 1, minHeight: 0, display: "flex", flexDirection: "column" },
      }}
      {...rest}
    >
      <Box style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: p }}>{children}</Box>
      {footer ? <Box style={{ ...footerBand, flex: "none" }}>{footer}</Box> : null}
    </Modal>
  );
}
