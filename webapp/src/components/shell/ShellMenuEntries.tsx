import { Anchor, Badge, Menu, Text } from "@mantine/core";
import { IconCheck } from "@tabler/icons-react";
import { type ToOptions, useNavigate } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useT } from "@/lib/i18n";
import { countLabel } from "@/shell/counts";
import {
  isCard,
  isDivider,
  isHeading,
  type ShellMenuEntry,
  type ShellMenuItem,
  visibleEntries,
} from "@/shell/menus";

/** An entry's live number, read while the menu is open; nothing when there is nothing to count. */
function EntryCount({ useCount }: { useCount: () => number | undefined }) {
  const n = useCount();
  if (!n) return null;
  return (
    <Text fz={12} c="dimmed" ff="var(--bb-mono)" style={{ fontVariantNumeric: "tabular-nums" }}>
      {countLabel(n)}
    </Text>
  );
}

/** A submenu whose entries a hook reads while the menu is open; the item's own children until it answers. */
function LiveSub({ item, icon }: { item: ShellMenuItem; icon: ReactNode }) {
  const live = item.useChildren?.();
  const entries = visibleEntries(live ?? item.children ?? []);
  return (
    <Menu.Sub position="right-start" offset={8}>
      <Menu.Sub.Target>
        <Menu.Sub.Item leftSection={icon}>{item.label}</Menu.Sub.Item>
      </Menu.Sub.Target>
      <Menu.Sub.Dropdown miw={220}>
        <ShellMenuEntries entries={entries} />
      </Menu.Sub.Dropdown>
    </Menu.Sub>
  );
}

/** The label of an entry, with its second line when it has one. */
function EntryLabel({ item }: { item: ShellMenuItem }) {
  if (!item.description) return <>{item.label}</>;
  return (
    <div>
      <Text fz={14} fw={item.checked ? 500 : undefined} lh={1.3}>
        {item.label}
      </Text>
      <Text fz={12} c="dimmed" lh={1.3}>
        {item.description}
      </Text>
    </div>
  );
}

/**
 * The entries of a shell menu, inside a Mantine `Menu.Dropdown`: dividers, headings, cards of facts, submenus,
 * "Soon" entries, routes and outside addresses.
 */
export function ShellMenuEntries({ entries }: { entries: ShellMenuEntry[] }) {
  const navigate = useNavigate();
  const t = useT();
  return (
    <>
      {entries.map((entry) => {
        if (isDivider(entry)) return <Menu.Divider key={entry.key} />;
        if (isHeading(entry)) return <Menu.Label key={entry.key}>{entry.heading}</Menu.Label>;
        if (isCard(entry)) {
          return (
            <div key={entry.key} style={{ padding: "8px 12px 10px" }}>
              <Text fz={14} fw={600} lh={1.35}>
                {entry.card.title}
              </Text>
              {entry.card.lines.map((line) =>
                line.href ? (
                  <Anchor
                    key={line.key}
                    href={line.href}
                    target={line.newTab ? "_blank" : undefined}
                    rel={line.newTab ? "noreferrer" : undefined}
                    fz={12}
                    c="dimmed"
                    underline="hover"
                    display="block"
                    lh={1.45}
                  >
                    {line.text}
                  </Anchor>
                ) : (
                  <Text key={line.key} fz={12} c="dimmed" lh={1.45}>
                    {line.text}
                  </Text>
                ),
              )}
            </div>
          );
        }
        const Icon = entry.icon;
        const icon = Icon ? <Icon size={16} stroke={1.5} /> : undefined;
        if (entry.soon) {
          return (
            <Menu.Item
              key={entry.key}
              leftSection={icon}
              disabled
              rightSection={
                <Badge size="xs" variant="light" color="gray" radius="sm">
                  {t("shell.menu.soon")}
                </Badge>
              }
            >
              {entry.label}
            </Menu.Item>
          );
        }
        if (entry.useChildren) return <LiveSub key={entry.key} item={entry} icon={icon} />;
        if (entry.children) {
          return (
            <Menu.Sub key={entry.key} position="right-start" offset={8}>
              <Menu.Sub.Target>
                <Menu.Sub.Item leftSection={icon}>{entry.label}</Menu.Sub.Item>
              </Menu.Sub.Target>
              <Menu.Sub.Dropdown miw={220}>
                <ShellMenuEntries entries={entry.children} />
              </Menu.Sub.Dropdown>
            </Menu.Sub>
          );
        }
        return (
          <Menu.Item
            key={entry.key}
            leftSection={icon}
            rightSection={
              entry.checked ? (
                <IconCheck size={16} stroke={1.75} />
              ) : entry.useCount ? (
                <EntryCount useCount={entry.useCount} />
              ) : undefined
            }
            aria-current={entry.checked ? "true" : undefined}
            onClick={() => {
              if (entry.action) void entry.action();
              else if (entry.href && entry.newTab) window.open(entry.href, "_blank", "noopener");
              else if (entry.href) window.location.assign(entry.href);
              else if (entry.to)
                navigate({
                  to: entry.to as ToOptions["to"],
                  search: entry.search as ToOptions["search"],
                });
            }}
          >
            <EntryLabel item={entry} />
          </Menu.Item>
        );
      })}
    </>
  );
}
