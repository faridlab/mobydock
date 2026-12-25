import { teachTone } from "@/components/theme/tone";
import { sentenceCase } from "@/lib/words";
import type { AnyResourceDescriptor } from "./types";

/**
 * Resource registry: the engine reads from here (by route param `$resource`),
 * and the app registers descriptors once at startup (see src/resources/index.ts).
 * This decoupling keeps the engine (src/crud) from importing app config.
 */
const registry = new Map<string, AnyResourceDescriptor>();

/**
 * Schema entity name → the resources generated from it.
 *
 * A generated relation target names the ENTITY it points at (`Company`), while
 * everything else here is keyed by route name (`company`, or
 * `backbone_employee-bank` where two modules share a name). One entity name can
 * therefore belong to more than one resource, and the caller picks.
 */
const byEntity = new Map<string, AnyResourceDescriptor[]>();

export function registerResources(list: AnyResourceDescriptor[]): void {
  for (const given of list) {
    // The schema names an entity in Title Case ("Sales Invoice"); every screen
    // speaks in sentences, so the name is kept the way a sentence writes it.
    const r = given.label
      ? ({
          ...given,
          label: {
            singular: sentenceCase(given.label.singular),
            plural: sentenceCase(given.label.plural),
          },
        } as AnyResourceDescriptor)
      : given;
    registry.set(r.name, r);
    // A state worded in another language keeps the tone of the stored value it stands for.
    for (const byField of Object.values(r.valueLabels ?? {})) {
      for (const byValue of Object.values(byField)) {
        for (const [raw, word] of Object.entries(byValue)) teachTone(word, raw);
      }
    }
    if (!r.entity) continue;
    const same = byEntity.get(r.entity) ?? [];
    same.push(r);
    byEntity.set(r.entity, same);
  }
}

/**
 * The resource generated from a schema entity name.
 *
 * Two modules can define an entity of the same name (`Notification` exists in
 * two), so `preferModule` — the module of whoever is asking — settles the tie in
 * favour of the reference staying inside its own module. With no unambiguous
 * answer this returns undefined rather than guessing, and the caller falls back
 * to reading the field name.
 */
export function getResourceByEntity(
  entity?: string,
  preferModule?: string,
): AnyResourceDescriptor | undefined {
  if (!entity) return undefined;
  const found = byEntity.get(entity);
  if (!found?.length) return undefined;
  if (found.length === 1) return found[0];
  return found.find((r) => r.module === preferModule);
}

export function getResource(name?: string): AnyResourceDescriptor | undefined {
  return name ? registry.get(name) : undefined;
}

export function allResources(): AnyResourceDescriptor[] {
  return [...registry.values()];
}
