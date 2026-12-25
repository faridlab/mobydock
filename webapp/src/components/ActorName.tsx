import { useActorNames } from "@/crud/actorNames";

/**
 * Who did something, by name: the person an audit stamp or trail recorded as a
 * user id, or "the system". Every screen that names an actor goes through here,
 * so none shows a bare id where a person's name belongs.
 */
export function ActorName({ id }: { id: string }) {
  const nameOf = useActorNames([id]);
  return <>{nameOf(id)}</>;
}
