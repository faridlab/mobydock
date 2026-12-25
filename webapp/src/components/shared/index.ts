/**
 * The shared parts a hand-written screen is built from, exported from one place so a screen that is not
 * the engine's still looks like the engine's: the page frame and heading, the card, the empty and loading and
 * failed states, the status pill, the sticky action bar, the inputs the generic form does not cover, and the
 * one-save page (save scope, save bar, leave warning, settings sections, section index).
 * See docs/reference/shared-parts.md for when to use each.
 *
 *   import { Page, Card, MoneyInput, StatusPill } from "@/components/shared";
 *
 * For screens that load on demand. Code the first load reaches (the router, the resource configs, a shell part)
 * imports a part from its own file instead: one import of this barrel keeps every module below in the first load
 * (`src/__tests__/firstLoad.graph.test.ts` guards it).
 */

// The one test behind a locked control and a locked menu item
export { lacks, useLacks } from "@/auth/locks";
// The store's time zone, for screens that print a moment
export {
  fromZonedInput,
  getTimezone,
  setTimezone,
  toZonedInput,
  zoneLabel,
} from "@/lib/format";
// Money held as integer minor units (cents, sen), for `MinorMoneyInput` and any screen that writes or reads one
export {
  clampMinor,
  decimalFromMinor,
  formatMinor,
  limitBroken,
  type Minor,
  type MinorLimits,
  type MinorOptions,
  type MoneyUnits,
  minorFromDecimal,
  moneyMarks,
  moneyUnits,
  parseMinor,
  readMinor,
} from "@/lib/minorMoney";
export { useVisualViewport, type ViewportBox, viewportBox } from "@/lib/useVisualViewport";
export { AdaptiveSheet, SHEET_BELOW } from "../AdaptiveSheet";
export { BottomSheet } from "../BottomSheet";
// A table of rows typed in place, and the quick-fill row above it
export {
  applyChanges,
  type BulkChange,
  type BulkColumn,
  BulkEditTable,
  type BulkEditTableProps,
  type BulkGroup,
  type BulkRow,
  type BulkValue,
  bulkCellKey,
  countChangedCells,
  countChangedRows,
  flattenRows,
  type PercentRule,
  planQuickFill,
  QuickFill,
  type QuickFillProps,
  type QuickFillResult,
  STACK_BELOW,
  useBulkEditSection,
} from "../bulk";
// One save per page: the registry, the bar, the settings frame and the section index
export { askChoice, type Choice } from "../confirm";
// Inputs
export {
  type ChecklistOption,
  ChecklistPicker,
  type ChecklistPreset,
  matchOptions,
  togglePreset,
} from "../form/ChecklistPicker";
export { addChips, ChipInput, splitChips } from "../form/ChipInput";
export { CopyField, CopyIconButton, copyText } from "../form/CopyField";
export { addDates, DateListInput } from "../form/DateListInput";
export {
  DateTimeInput,
  type DateTimeInputProps,
  fromZonedPicker,
  toZonedPicker,
} from "../form/DateTimeInput";
export { FileDrop } from "../form/FileDrop";
export { ImagePreview } from "../form/ImagePreview";
export {
  MinorMoneyInput,
  type MinorMoneyInputProps,
} from "../form/MinorMoneyInput";
export { MoneyInput, type MoneyInputProps, roundTo } from "../form/MoneyInput";
export { NumberWithUnit, type NumberWithUnitProps } from "../form/NumberWithUnit";
export { RemoveButton } from "../form/RemoveButton";
export {
  blankRow,
  cellErrorKey,
  type Row,
  type RowCell,
  type RowColumn,
  RowsEditor,
  withCell,
  withoutRow,
} from "../form/RowsEditor";
export { canScanCodes, ScanCodeButton } from "../form/ScanCodeButton";
export { type Slot, SlotPicker } from "../form/SlotPicker";
export { toggleWeekday, WEEKDAYS, WeekdayPicker, weekdayName } from "../form/WeekdayPicker";
export { Composer, ComposerTool, type Suggestion, SuggestionList } from "../inbox/Composer";
export {
  type ConversationItem,
  ConversationList,
  type ConversationListLabels,
  type ConversationListProps,
  type ConversationSearch,
} from "../inbox/ConversationList";
export {
  type ComposerKeyAction,
  composerKey,
  replaceSlash,
  SLASH_QUERY_MAX,
  slashQuery,
  stepActive,
} from "../inbox/composerRules";
export { conversationTime } from "../inbox/conversationTime";
// A list beside the item chosen from it, a thread of messages and the box they are written in
export {
  MASTER_DETAIL_STACK_BELOW,
  MASTER_DETAIL_WIDTHS,
  MasterDetail,
  type MasterDetailLayout,
  type MasterDetailWidths,
  masterDetailLayout,
  PaneHeader,
  PaneScroll,
  type PaneStatusTone,
  PaneTitle,
  useMasterDetail,
} from "../inbox/MasterDetail";
export {
  type BubbleMenu,
  type MessageMenuItem,
  type MessageReactionBar,
  type ReactionOption,
  type ReactionPillData,
  ReactionPills,
} from "../inbox/MessageMenu";
export {
  Bubble,
  type BubbleQuote,
  CollisionBanner,
  DayDivider,
  JumpPill,
  StaffNote,
  ThreadNotice,
  ThreadView,
  Typing,
} from "../inbox/ThreadParts";
export {
  AT_END_SLACK,
  AT_START_SLACK,
  type DayGroup,
  dayKey,
  dayLabel,
  groupByDay,
  isAtEnd,
  isEarlierPage,
  onNewItems,
} from "../inbox/thread";
export {
  type Delivery,
  type DeliveryEvent,
  type DeliveryLine,
  dayDividerLabels,
  dayDividers,
  deliveryLines,
  type GroupPosition,
  groupPositions,
  nextDelivery,
  type SenderKey,
  startsRun,
} from "../inbox/threadRules";
export { useStickToBottom } from "../inbox/useStickToBottom";
export { LoadError } from "../LoadError";
export { NotificationSoundSwitch } from "../nav/NotificationSoundSwitch";
export {
  type OutlineDescription,
  OutlineEditor,
  type OutlineEditorProps,
  type OutlineKind,
} from "../outline/OutlineEditor";
export {
  addChild,
  addGroup,
  addItem,
  canAddChild,
  canAddGroup,
  canAddItem,
  canMoveTo,
  findItem,
  groupCount,
  isGroup,
  moveBy,
  moveTargets,
  moveTo,
  type OutlineFound,
  type OutlineLevel,
  type OutlineLimits,
  type OutlineNode,
  type OutlineTarget,
  removeItem,
  reorderLevel,
  updateItem,
} from "../outline/outline";
// Page frame
export { BackLink, PageHeading } from "../PageHeading";
export { Callout, type CalloutTone } from "../page/Callout";
export { Card } from "../page/Card";
export { Checklist, type ChecklistItem } from "../page/Checklist";
export { COLUMNS_STACK_BELOW, Columns } from "../page/Columns";
export { Lock, Locked, type LockedControl } from "../page/Locked";
export { PAGE_WIDTH, Page, type PageWidth } from "../page/Page";
export { PhotoStrip, type PhotoStripPhoto } from "../page/PhotoStrip";
export { ReadOnlyScope, useReadOnly } from "../page/ReadOnlyScope";
export { CardSkeleton, FormSkeleton, RowSkeleton } from "../page/Skeletons";
export { StepBar, type StepBarStep, type StepState } from "../page/StepBar";
export {
  type BarAction,
  type BarMoreItem,
  PHONE_QUERY,
  StickyActionBar,
} from "../page/StickyActionBar";
export { TextLink } from "../page/TextLink";
export {
  groupTimeline,
  Timeline,
  type TimelineDivider,
  type TimelineEntry,
  type TimelineItem,
  type TimelineState,
} from "../page/Timeline";
// States
export { EmptyState, hasStatus, StatusPill } from "../primitives";
export { RecordCard } from "../RecordCard";
export {
  type AnyRecordPickerTab,
  RECORD_PICKER_SHEET_BELOW,
  type RecordPage,
  RecordPicker,
  type RecordPickerMultiple,
  type RecordPickerSelection,
  type RecordPickerTab,
} from "../RecordPicker";
// A full report page: the frame with the period control, the headline figures, a table, a queued export.
export { type ExportChoice, ReportExport } from "../report/ReportExport";
export { ReportFrame } from "../report/ReportFrame";
export { ReportTable } from "../report/ReportTable";
export { type ReportTile, ReportTiles } from "../report/ReportTiles";
export {
  againstWords,
  type ReportSpans,
  reportSpans,
  useReportPeriod,
} from "../report/reportPeriod";
// Files asked for, built in the background and fetched while they last
export {
  canDownload,
  formatFileSize,
  isExpired,
  isStalled,
  pollInterval,
  REQUESTED_FILES_POLL_MS,
  REQUESTED_FILES_STALL_MS,
  type RequestedFile,
  type RequestedFileStatus,
  RequestedFiles,
  type RequestedFilesProps,
} from "../requestedFiles";
export { SkeletonLines } from "../SkeletonLines";
export { Stars } from "../Stars";
export { usePagedSection, useSelectSection } from "../save/pagedSections";
export { DISCARD_ASKS_FROM, SaveBar, type SaveBarSecondary } from "../save/SaveBar";
export {
  countDirty,
  LeaveGuard,
  SaveScope,
  type SaveSectionInput,
  type SaveSectionStatus,
  useFormSaveSection,
  useSaveScope,
  useSaveSection,
  useSectionAnchor,
} from "../save/SaveScope";
export { SectionIndex } from "../save/SectionIndex";
export {
  INDEX_CHIPS_BELOW,
  IndexedSections,
  SETTINGS_TWO_COLUMNS,
  SettingsPage,
  SettingsSection,
} from "../save/SettingsPage";
export {
  createSaveStore,
  type IndexItem,
  type IndexState,
  type SaveOutcome,
  type SaveStore,
  type ScopeState,
  type SectionCompleteness,
  SectionInvalidError,
  type SectionView,
} from "../save/saveStore";
// Where a window of dates stands, and its badge
export {
  readInstant,
  SCHEDULE_TONES,
  ScheduleBadge,
  type ScheduleOptions,
  type ScheduleState,
  type ScheduleWindow,
  scheduleState,
} from "../schedule";
export { setStatusTones, type Tone, toneOf } from "../theme/tone";
