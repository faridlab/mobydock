import { useMemo } from "react";
import { t } from "@/lib/i18n/core";
import { useResourceList } from "./hooks";
import { getResource } from "./registry";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** What an actor the trail recorded is called, from the people and accounts already read. */
export function actorName(
  id: string,
  people: ReadonlyMap<string, string>,
  accounts: ReadonlyMap<string, string>,
): string {
  if (!id || id === "system") return t("record.actor.system");
  return people.get(id) ?? accounts.get(id) ?? id.slice(0, 8);
}

type Row = Record<string, unknown>;
const rowsOf = (data: unknown): Row[] => {
  const d = data as { data?: unknown } | Row[] | undefined;
  return (Array.isArray(d) ? d : Array.isArray(d?.data) ? d?.data : []) as Row[];
};
const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

/**
 * Names for the people an audit trail recorded, which it keeps as user ids.
 *
 * A person is named the way the rest of the app names them, by the employee
 * their account belongs to; an account with no employee (an administrator) by
 * its username. Two reads at most, both by id, whatever the number of changes.
 */
export function useActorNames(ids: readonly string[]): (id: string) => string {
  const wanted = useMemo(() => [...new Set(ids.filter((id) => UUID.test(id)))].sort(), [ids]);
  const employee = getResource("employee");
  const user = getResource("user");
  const filter = (field: string) =>
    wanted.length ? [{ field, op: "in" as const, value: wanted.join(",") }] : [];
  const people = useResourceList(wanted.length ? employee : null, {
    page: 1,
    pageSize: Math.max(wanted.length, 1),
    filters: filter("user_id"),
    fields: ["user_id", "first_name", "last_name"],
  });
  const accounts = useResourceList(wanted.length ? user : null, {
    page: 1,
    pageSize: Math.max(wanted.length, 1),
    filters: filter("id"),
    fields: ["id", "username", "email"],
  });
  return useMemo(() => {
    const byPerson = new Map<string, string>();
    for (const r of rowsOf(people.data)) {
      const uid = text(r.user_id ?? r.userId);
      const name = [text(r.first_name ?? r.firstName), text(r.last_name ?? r.lastName)]
        .filter(Boolean)
        .join(" ");
      if (uid && name) byPerson.set(uid, name);
    }
    const byAccount = new Map<string, string>();
    for (const r of rowsOf(accounts.data)) {
      const id = text(r.id);
      const name = text(r.username) ?? text(r.email);
      if (id && name) byAccount.set(id, name);
    }
    return (id: string) => actorName(id, byPerson, byAccount);
  }, [people.data, accounts.data]);
}
