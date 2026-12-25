import { Box, ThemeIcon, UnstyledButton } from "@mantine/core";
import { Link, type ToOptions } from "@tanstack/react-router";
import type { ComponentType } from "react";
import classes from "./LinksGroup.module.css";

interface GroupLinkProps {
  icon: ComponentType<{ size?: number | string }>;
  label: string;
  to: string;
}

/** A single, non-nesting group parent in the navbar. Clicking navigates to the
 *  group's focus page (Mantine NavbarNested look, but a plain link). */
export function GroupLink({ icon: Icon, label, to }: GroupLinkProps) {
  return (
    <UnstyledButton component={Link} to={to as ToOptions["to"]} className={classes.control}>
      <Box style={{ display: "flex", alignItems: "center" }}>
        <ThemeIcon variant="light" size={30}>
          <Icon size={18} />
        </ThemeIcon>
        <Box ml="md">{label}</Box>
      </Box>
    </UnstyledButton>
  );
}
