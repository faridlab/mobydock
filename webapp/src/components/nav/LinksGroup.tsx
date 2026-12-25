import { Box, Collapse, Group, ThemeIcon, UnstyledButton } from "@mantine/core";
import { IconChevronRight } from "@tabler/icons-react";
import { Link, type ToOptions } from "@tanstack/react-router";
import { type ComponentType, useState } from "react";
import type { MenuItem } from "@/menu";
import { paths } from "@/paths";
import classes from "./LinksGroup.module.css";

interface LinksGroupProps {
  label: string;
  icon?: ComponentType<{ size?: number | string }>;
  /** The app these items are listed under: it is the first segment of every link. */
  appId: string;
  items: MenuItem[];
  pathname: string;
  initiallyOpened?: boolean;
}

/** Collapsible sub-group (Mantine NavbarNested style): an icon + label + chevron
 *  control toggling a list of links (a resource list, or a screen of the product's own). Used in the scoped app sidebar. */
export function LinksGroup({
  label,
  icon: Icon,
  appId,
  items,
  pathname,
  initiallyOpened,
}: LinksGroupProps) {
  const [opened, setOpened] = useState(initiallyOpened ?? false);

  return (
    <>
      <UnstyledButton onClick={() => setOpened((o) => !o)} className={classes.control}>
        <Group justify="space-between" gap={0}>
          <Group gap="sm" wrap="nowrap">
            {Icon && (
              <ThemeIcon variant="light" size={30}>
                <Icon size={18} />
              </ThemeIcon>
            )}
            <Box>{label}</Box>
          </Group>
          <IconChevronRight
            className={classes.chevron}
            stroke={1.5}
            size={16}
            style={{ transform: opened ? "rotate(90deg)" : "none" }}
          />
        </Group>
      </UnstyledButton>
      <Collapse expanded={opened}>
        {items.map((item) => {
          const to = paths.item(appId, item);
          const active = pathname === to || pathname.startsWith(`${to}/`);
          return (
            <Box
              key={item.key}
              component={Link}
              to={to as ToOptions["to"]}
              className={`${classes.link}${active ? ` ${classes.linkActive}` : ""}`}
            >
              {item.label}
            </Box>
          );
        })}
      </Collapse>
    </>
  );
}
