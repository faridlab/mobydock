/**
 * The desk page grammar. A desk screen composes these rather than restating
 * headers, buttons and footnotes, which is what keeps a dozen screens reading
 * as one product.
 */
export { type BandSegment, PeriodBand, PurposeHeader } from "./Band";
export { CountTabs } from "./CountTabs";
export {
  ApproveCta,
  CreateCta,
  LinkCta,
  PrimaryCta,
  RemoveCta,
  RowCta,
  SendBackCta,
} from "./cta";
export { BoardLegend, type BoardRow, DayBoard } from "./DayBoard";
export { Facts, SecTitle, Writes } from "./DrawerParts";
export {
  chipColumn,
  magnitudeColumn,
  personColumn,
  rowToneOf,
  twoLineColumn,
  whenColumn,
} from "./deskColumns";
export { Empty } from "./Empty";
export { type FlowStep, FlowStrip } from "./FlowStrip";
export { Crumbs, laneTabs } from "./Lanes";
export { NextCard, type NextStep } from "./NextCard";
export { Note } from "./Note";
export { PeriodStepper } from "./PeriodStepper";
export { PresenceCell, PresenceGrid } from "./Presence";
export { Queue, QueueRow } from "./QueueRow";
export { ScreenHead } from "./ScreenHead";
export { SectionCard } from "./SectionCard";
export { isStateField, plainWord, stateWord } from "./StateWord";
export { type DeskTone, ToneChip, toneOfState } from "./ToneChip";
export { sinceLabel, WaitCard } from "./WaitCard";
