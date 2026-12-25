import { type Tone, toneOf } from "@/components/theme/tone";
import { permitted } from "./recordActions";
import type { AnyResourceDescriptor } from "./types";

/** One state of a list, counted. */
export interface ScopeState {
  /** The words the state is shown in ("Waiting for approval"). */
  label: string;
  /** The stored value ("submitted"). */
  value: string;
  count: number;
  tone: Tone;
}

/**
 * What a list holds, read from its status counts: the states in the order a
 * record moves through them, the ones work is waiting in, and the move that
 * clears the first of them.
 */
export interface ListScope {
  total: number;
  /** States holding rows, in the order a record moves through them. */
  held: ScopeState[];
  /** Labels of the states nothing is in. */
  empty: string[];
  /** States past a record's start and short of its end that hold rows: where work waits. */
  underWay: ScopeState[];
  /** The one state every row is in, when they all are. */
  allIn?: ScopeState;
  /** The first state work waits in that a move clears, and that move's label. */
  next?: { state: ScopeState; action: string };
}

/**
 * The scope of a list, or undefined while any count is still unknown — a
 * sentence built on half the counts would state something false.
 *
 * `statuses` come in the schema's order, which is the order a record moves
 * through them. A state counts as under way only for a resource that declares
 * its lifecycle; for one that does not, nothing says which states are work in
 * progress, so the sentence names none rather than guess.
 */
export function listScope(
  d: Pick<AnyResourceDescriptor, "lifecycle" | "actions">,
  statuses: readonly { label: string; value: string }[],
  count: (value: string) => number | undefined,
  total?: number,
): ListScope | undefined {
  const counted = statuses.map((s) => ({ ...s, count: count(s.value) }));
  if (!counted.length || counted.some((s) => s.count === undefined)) return undefined;
  const all: ScopeState[] = counted.map((s) => ({
    label: s.label,
    value: s.value,
    count: s.count as number,
    // By the stored value, not by the words it is shown in, which change with the language.
    tone: toneOf(s.value),
  }));
  const sum = total ?? all.reduce((n, s) => n + s.count, 0);
  const held = all.filter((s) => s.count > 0);
  const empty = all.filter((s) => s.count === 0).map((s) => s.label);

  const lc = d.lifecycle;
  const terminal = new Set<string>(lc?.terminal ?? []);
  const line = (lc?.states ?? []).filter((s) => !terminal.has(s));
  const middle = new Set(line.slice(1, -1));
  const underWay = held.filter((s) => middle.has(s.value));

  const allIn = held.length === 1 && held[0].count === sum ? held[0] : undefined;

  // A move with a `when` applies to some rows of its state and not others, so
  // the state's count would overstate it; only an unconditional move is offered.
  let next: ListScope["next"];
  for (const st of underWay) {
    const move = (d.actions ?? []).find(
      (a) => a.from?.includes(st.value) && !a.when && permitted(a),
    );
    if (move) {
      next = { state: st, action: move.label };
      break;
    }
  }

  return { total: sum, held, empty, underWay, allIn, next };
}
