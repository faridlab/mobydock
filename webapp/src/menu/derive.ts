import {
  groupedResources,
  navLabel,
  navSingular,
  navWhen,
  subgroupedResources,
} from "@/crud/groups";
import type { ScreenRule } from "@/crud/menuGroups.data";
import type { MenuDefinition, MenuItem, MenuSection } from "./types";

/** A screen rule as a menu item. */
const screenItem = (screen: ScreenRule): MenuItem => ({
  key: screen.key,
  label: screen.label,
  to: screen.to,
  permission: screen.permission,
  module: screen.module,
  icon: screen.icon,
  when: screen.when,
});

/**
 * The items in the order the rule's `names` declare: a resource or a screen named there takes its place, and
 * the rest follow in the order they came.
 */
function inDeclaredOrder(items: MenuItem[], order?: readonly string[]): MenuItem[] {
  if (!order?.length) return items;
  const rank = (key: string) => {
    const i = order.indexOf(key);
    return i === -1 ? Number.MAX_SAFE_INTEGER : i;
  };
  return items
    .map((item, i) => ({ item, i }))
    .sort((a, b) => rank(a.item.key) - rank(b.item.key) || a.i - b.i)
    .map(({ item }) => item);
}

/**
 * The menu a clone gets when it authors none: one app per non-empty group of the
 * skeleton's rule-based taxonomy (`crud/menuGroups.data.ts`), with the group's
 * curated sub-groups as sections. Nothing is unmounted and there are no
 * categories. A product that wants more calls `setMenu` with its own definition.
 */
export function deriveMenuFromGroups(): MenuDefinition {
  return {
    apps: groupedResources().map(({ group }) => {
      const buckets = subgroupedResources(group.key);
      const sections: MenuSection[] = buckets.map((s) => ({
        label: s.label,
        items: inDeclaredOrder(
          [
            ...s.items.map((d) => ({
              key: d.name,
              label: navLabel(d),
              singular: navSingular(d),
              when: navWhen(d),
            })),
            ...(s.screens ?? []).map(screenItem),
          ],
          s.order,
        ),
      }));
      const screens = (group.screens ?? []).map(screenItem);

      // A group's own screens sit with its first section, after its resources (or where `names` puts them).
      if (screens.length > 0) {
        if (sections.length > 0)
          sections[0] = {
            ...sections[0],
            items: inDeclaredOrder([...sections[0].items, ...screens], buckets[0]?.order),
          };
        else sections.push({ label: group.label, items: screens });
      }

      return {
        id: group.key,
        name: group.label,
        icon: group.icon,
        rail: group.rail,
        railGroup: group.railGroup,
        landing: group.landing,
        sections,
      };
    }),
  };
}
