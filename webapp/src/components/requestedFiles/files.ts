/**
 * Files a person asks the service to build and then fetches while they last (a copy of someone's data, a
 * report): the request answers at once, the file is built in the background, and it is kept for a while before it
 * goes. The facts a screen needs are the same wherever it is used, so they live here, free of React.
 */

export type RequestedFileStatus = "pending" | "done" | "failed";

/** One requested file, in the shape the screen reads it (the product maps its service's answer to this). */
export interface RequestedFile {
  id: string;
  status: RequestedFileStatus;
  /** The file's name, once it is built. */
  name?: string | null;
  bytes?: number | null;
  requestedAt?: string | null;
  /** When the file goes; absent for a file that is kept. */
  expiresAt?: string | null;
}

/** How often a list with a file still being built is read again. */
export const REQUESTED_FILES_POLL_MS = 2000;

/** A file still pending after this long is no longer waited for: the screen stops reading and says so. */
export const REQUESTED_FILES_STALL_MS = 10 * 60 * 1000;

const at = (moment: string | null | undefined): number => {
  const ms = moment ? Date.parse(moment) : Number.NaN;
  return Number.isNaN(ms) ? Number.NaN : ms;
};

/** Whether the file has gone: its end is behind us. A file with no end is never expired. */
export function isExpired(file: RequestedFile, now: number = Date.now()): boolean {
  const end = at(file.expiresAt);
  return !Number.isNaN(end) && end <= now;
}

/** Whether a pending file has waited longer than anyone should be asked to. */
export function isStalled(file: RequestedFile, now: number = Date.now()): boolean {
  if (file.status !== "pending") return false;
  const start = at(file.requestedAt);
  return !Number.isNaN(start) && now - start > REQUESTED_FILES_STALL_MS;
}

/** Whether the file can be fetched right now: built, and not yet gone. */
export function canDownload(file: RequestedFile, now: number = Date.now()): boolean {
  return file.status === "done" && !isExpired(file, now);
}

/** The milliseconds until the list is read again, or false when nothing in it is still being built. */
export function pollInterval(
  files: readonly RequestedFile[],
  now: number = Date.now(),
): number | false {
  return files.some((file) => file.status === "pending" && !isStalled(file, now))
    ? REQUESTED_FILES_POLL_MS
    : false;
}

/** A size in the units a person reads: "812 B", "14 KB", "2.3 MB". */
export function formatFileSize(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || Number.isNaN(bytes)) return "";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value < 10 ? value.toFixed(1).replace(/\.0$/, "") : Math.round(value)} ${units[unit]}`;
}
