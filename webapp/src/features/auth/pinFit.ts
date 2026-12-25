import type { PinInputProps } from "@mantine/core";

/**
 * A six-box code row that fits the narrowest phone: each box keeps its size where there is room and gives way
 * evenly where there is not, so the row never runs past its card.
 */
export const PIN_FITS: PinInputProps["styles"] = {
  root: { flexWrap: "nowrap", width: "100%", maxWidth: "100%" },
  pinInput: { width: "auto", flex: "0 1 var(--pin-input-size)", minWidth: 0 },
  input: { width: "100%" },
};
