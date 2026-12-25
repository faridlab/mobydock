import type { Messages } from "../../types";

/**
 * What changes a record says: confirm dialogs, the notices after a write, bulk delete and restore, the
 * selection bar, undo, and a record's own actions and the verbs behind them.
 */
export const actions = {
  "actions.delete.oneTitle": "Delete {noun}?",
  "actions.delete.oneBody": '"{title}" will be moved to trash.',
  "actions.delete.oneDone": "{noun} deleted",
  "actions.delete.manyTitle": {
    one: "Delete {count} {noun}?",
    other: "Delete {count} {plural}?",
  },
  "actions.delete.manyBody": {
    one: "{count} selected item will be moved to trash.",
    other: "{count} selected items will be moved to trash.",
  },
  "actions.delete.manyDone": {
    one: "{count} {noun} deleted",
    other: "{count} {plural} deleted",
  },
  "actions.delete.failed": "Failed to delete",

  "actions.restore.oneDone": "{noun} restored",
  "actions.restore.manyDone": {
    one: "{count} {noun} restored",
    other: "{count} {plural} restored",
  },
  "actions.restore.failed": "Failed to restore",

  "actions.purge.confirm": "Delete permanently",
  "actions.purge.oneTitle": "Permanently delete {noun}?",
  "actions.purge.oneBody": '"{title}" will be permanently deleted. This cannot be undone.',
  "actions.purge.oneDone": "{noun} permanently deleted",
  "actions.purge.manyTitle": {
    one: "Permanently delete {count} {noun}?",
    other: "Permanently delete {count} {plural}?",
  },
  "actions.purge.manyBody": {
    one: "{count} item will be permanently deleted. This cannot be undone.",
    other: "{count} items will be permanently deleted. This cannot be undone.",
  },
  "actions.purge.manyDone": {
    one: "{count} {noun} permanently deleted",
    other: "{count} {plural} permanently deleted",
  },

  "actions.restoreAll.title": "Restore all {plural}?",
  "actions.restoreAll.body": "Every item in the trash will be restored.",
  "actions.restoreAll.confirm": "Restore all",
  "actions.restoreAll.done": "All {plural} restored",

  "actions.emptyTrash.title": "Empty {noun} trash?",
  "actions.emptyTrash.body":
    "Every item in the trash will be permanently deleted. This cannot be undone.",
  "actions.emptyTrash.confirm": "Empty trash",
  "actions.emptyTrash.done": "Trash emptied",
  "actions.emptyTrash.failed": "Failed to empty trash",

  "actions.selection.label": "Selection actions",
  "actions.selection.count": "{count} selected",
  "actions.selection.restore": "Restore selected",
  "actions.selection.edit": "Edit selected",
  "actions.selection.delete": "Delete selected",
  "actions.selection.clear": "Clear selection",
  "actions.selection.pick": "Tap rows to select",

  "actions.record.deleteTitle": "Delete {name}?",
  "actions.record.deleteBody":
    "It moves to the trash and disappears for everyone. A record that points at it cannot find it until it is restored.",
  "actions.record.keep": "Keep it",
  "actions.record.deleted": "{name} deleted",
  "actions.record.deleteFailed": "Could not delete",
  "actions.record.duplicated": "{name} duplicated",
  "actions.record.duplicateFailed": "Could not duplicate",

  "actions.inline.updated": "{fields} updated",
  "actions.inline.updatedCleared": "{fields} updated — {cleared} cleared",
  "actions.inline.cleared": "{fields} cleared",
  "actions.inline.failed": "Could not save that change",

  "actions.undo": "Undo",
  "actions.undo.revert": "Revert",
  "actions.undo.done": "{fields} put back",
  "actions.undo.expired": "That change is over an hour old and can no longer be undone",
  "actions.undo.required":
    "{fields} had no value before this change, and the record can't be saved without one",
  "actions.undo.unreadable": "Could not read the record",
  "actions.undo.refusedTitle": "Can't undo {fields}",
  "actions.undo.gotIt": "Got it",
  "actions.undo.youChanged": "You changed {fields} {when}.",
  "actions.undo.writtenAgainBy": "The record was written again {when} by {by} ({at}).",
  "actions.undo.writtenAgainAt": "The record was written again {when} ({at}).",
  "actions.undo.writtenAgain": "The record has been written again since.",
  "actions.undo.nothingWritten":
    "Putting your value back would undo that newer change, not yours — so nothing was written.",
  "actions.undo.changeIt":
    "The record on screen shows what it holds now. If the newer value is also wrong, change it the ordinary way, so it is your decision that is recorded.",

  "actions.run.notDone": "Not done",
  "actions.run.doneSentence": "Done.",
  "actions.run.failed": "It could not be done.",
  "actions.run.lost": "May have been done",
  "actions.run.lostCheck": "No answer arrived, so check the record before doing it again.",
  "actions.run.inFlight": "Wait a moment, then try again. It will not be done twice.",
  "actions.run.stillRunning": "Still being processed",
  "actions.run.keyReused":
    "This was already sent with different details. Check the record before sending it again.",
  "actions.run.already": "This was already done",
  "actions.run.reason": "Reason",
  "actions.run.reasonRequired": "Required. Sent along with the action.",
  "actions.run.reasonOptional": "Optional. Sent along with the action.",
  "actions.run.keep": "Keep it as it is",
  "actions.run.typeToConfirm": 'Type "{phrase}" to confirm',
  "actions.run.reasonPresets": "Common reasons",
  "actions.run.opensOnce": "Opens once this {noun} is {state}.",
  "actions.brief.whatItDoes": "What this does",

  "actions.verb.refused": "The server refused it",
  "actions.verb.refusedBody": "The server refused it.",
  "actions.verb.findOne": "Type to find one",
  "actions.verb.findPerson": "Type a name or number",
  "actions.verb.searching": "Searching…",
  "actions.verb.loadFailed": "Could not load the list",
  "actions.verb.nothingFound": "Nothing by that name",

  "actions.bulk.applyTo": "Apply to {count}",
  "actions.bulk.nothing": "Nothing to change",
  "actions.bulk.changeSkip": "Change {count}, skip {skip}",
  "actions.bulk.change": "Change {count}",
  "actions.bulk.done": "{count} done.",
  "actions.bulk.failed": "{count} refused.",
  "actions.bulk.skipped": "{count} skipped.",
  "actions.bulk.reaches": "Runs on {count} of the {total} selected.",
  "actions.bulk.skipNote": "{count} will be left out: they are not in a state this applies to.",
  "actions.bulk.none": "None of the selected can have this done.",
  "actions.bulk.progress": "Working… {done} of {total}",
  "actions.bulk.refusedFor": "Not done for these:",
  "actions.selection.more": "More actions",

  "actions.error.noBatch": "{noun} does not support batch operations.",
  "actions.error.noTrash": "{noun} does not support trash/restore.",
} satisfies Messages;
