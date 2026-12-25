import type { Messages } from "../../types";

/** The other ways to read a list: rows in groups, the board, the calendar, the timeline and the tree. */
export const views = {
  "views.group.none": "No {option}",
  "views.group.value": "value",
  "views.group.more": "Show more · {shown} of {count} shown",
  "views.group.openAsList": "Open as its own list →",
  "views.group.count": { one: "{count} group", other: "{count} groups" },
  "views.group.rows": "{count} rows",
  "views.group.truncated": "the largest 50 groups shown",
  "views.board.noState": "No state",

  "views.calendar.capped":
    "Showing the first {shown} of {total} {noun} in this range. Narrow it with Filter to see them all.",
  "views.timeline.empty":
    "Nothing spans this month. Move to another with the arrows above the days.",
  "views.board.empty": "Nothing here.",
  "views.board.none": "none",
  "views.board.tooMany": "{count} is too many for a column. Open them as their own list →",

  "views.tree.empty": "Nothing on record yet.",
  "views.tree.capped": "The first {count} are drawn; search the list for the rest.",
  "views.tree.fold": "Fold {name}",
  "views.tree.unfold": "Open {name}",
  "views.tree.hidden": "Hidden",
  "views.tree.children": "{count} under it",
  "views.tree.roots": "{count} at the top · {total} in all",
  "views.tree.found": { one: "{count} match", other: "{count} matches" },
  "views.tree.noMatch": "Nothing here is named “{search}”.",
  "views.tree.openAll": "Open all",
  "views.tree.foldAll": "Fold all",

  // The words of the calendar and timeline's own controls (month arrows, view switch, "+3 more").
  "views.schedule.today": "Today",
  "views.schedule.next": "Next",
  "views.schedule.previous": "Previous",
  "views.schedule.more": "More",
  "views.schedule.moreEvents": "+{n} more",
  "views.schedule.day": "Day",
  "views.schedule.week": "Week",
  "views.schedule.month": "Month",
  "views.schedule.year": "Year",
  "views.schedule.allDay": "All day",
  "views.schedule.weekday": "Weekday",
  "views.schedule.timeSlot": "Time slot",
  "views.schedule.selectMonth": "Select month",
  "views.schedule.selectYear": "Select year",
  "views.schedule.switchToDayView": "Switch to day view",
  "views.schedule.switchToWeekView": "Switch to week view",
  "views.schedule.switchToMonthView": "Switch to month view",
  "views.schedule.switchToYearView": "Switch to year view",
  "views.schedule.viewSelectLabel": "Calendar view",
  "views.schedule.noEvents": "No events",
  "views.schedule.resource": "Resource",
  "views.schedule.resources": "Resources",
  "views.schedule.resourceSlot": "Resource time slot",
  "views.schedule.agenda": "Agenda",
} satisfies Messages;
