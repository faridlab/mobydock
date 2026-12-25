import { describe, expect, it } from "vitest";
import {
  canDownload,
  formatFileSize,
  isExpired,
  isStalled,
  pollInterval,
  REQUESTED_FILES_POLL_MS,
  REQUESTED_FILES_STALL_MS,
  type RequestedFile,
} from "./files";

const NOW = Date.parse("2026-01-10T12:00:00Z");
const file = (over: Partial<RequestedFile> = {}): RequestedFile => ({
  id: "f1",
  status: "done",
  name: "copy.json",
  bytes: 2048,
  requestedAt: "2026-01-10T11:59:00Z",
  expiresAt: "2026-01-13T11:59:00Z",
  ...over,
});

describe("a requested file's life", () => {
  it("can be fetched while it is built and before its end", () => {
    expect(canDownload(file(), NOW)).toBe(true);
  });

  it("cannot be fetched once its end has passed, or while pending or failed", () => {
    expect(canDownload(file({ expiresAt: "2026-01-10T12:00:00Z" }), NOW)).toBe(false);
    expect(canDownload(file({ status: "pending" }), NOW)).toBe(false);
    expect(canDownload(file({ status: "failed" }), NOW)).toBe(false);
  });

  it("is kept for good when it has no end", () => {
    expect(isExpired(file({ expiresAt: null }), NOW)).toBe(false);
    expect(canDownload(file({ expiresAt: undefined }), NOW)).toBe(true);
  });

  it("reads an end it cannot parse as no end rather than as gone", () => {
    expect(isExpired(file({ expiresAt: "soon" }), NOW)).toBe(false);
  });
});

describe("polling", () => {
  it("reads again while a file is pending", () => {
    expect(pollInterval([file({ status: "pending" }), file()], NOW)).toBe(REQUESTED_FILES_POLL_MS);
  });

  it("stops when nothing is pending", () => {
    expect(pollInterval([file(), file({ status: "failed" })], NOW)).toBe(false);
    expect(pollInterval([], NOW)).toBe(false);
  });

  it("stops waiting for a file pending longer than the stall time", () => {
    const old = new Date(NOW - REQUESTED_FILES_STALL_MS - 1000).toISOString();
    const pending = file({ status: "pending", requestedAt: old });
    expect(isStalled(pending, NOW)).toBe(true);
    expect(pollInterval([pending], NOW)).toBe(false);
    expect(isStalled(file({ requestedAt: old }), NOW)).toBe(false);
  });
});

describe("a file's size", () => {
  it("is said in the unit a person reads", () => {
    expect(formatFileSize(812)).toBe("812 B");
    expect(formatFileSize(2048)).toBe("2 KB");
    expect(formatFileSize(14 * 1024)).toBe("14 KB");
    expect(formatFileSize(2.3 * 1024 * 1024)).toBe("2.3 MB");
    expect(formatFileSize(null)).toBe("");
  });
});
