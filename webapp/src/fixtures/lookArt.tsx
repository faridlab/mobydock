import { STATE_ART_KINDS, type StateArtProps, setStateArt } from "@/components/stateArt";

const SIZE = { compact: 48, area: 72, page: 96 } as const;

/** A sample drawing in tokens: a ring with the kind's first letter, sized by its place. */
function Sample({ kind, place }: StateArtProps) {
  const s = SIZE[place];
  return (
    <svg width={s} height={s} viewBox="0 0 48 48" role="presentation">
      <circle
        cx="24"
        cy="24"
        r="21"
        fill="var(--bb-accent-wash)"
        stroke="var(--bb-accent)"
        strokeWidth="2"
      />
      <text
        x="24"
        y="30"
        textAnchor="middle"
        fontSize="16"
        fontWeight="700"
        fill="var(--bb-accent)"
      >
        {kind.slice(0, 2)}
      </text>
    </svg>
  );
}

/** Gives every whole-area state the sample drawing, as a product's brand layer would. */
export function applySampleArt(): void {
  for (const kind of STATE_ART_KINDS) setStateArt(kind, Sample);
}
