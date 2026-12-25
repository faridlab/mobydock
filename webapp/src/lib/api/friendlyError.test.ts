import { describe, expect, it } from "vitest";
import { ApiError } from "./client";
import { friendlyError } from "./friendlyError";

describe("friendlyError", () => {
  it("never puts a raw database message in the headline, but keeps it as detail", () => {
    const raw = "repository error: Database error: operator does not exist: date <= text";
    const f = friendlyError(new ApiError(400, raw), "leave requests");
    expect(f.title).toBe("We couldn't load leave requests");
    expect(f.title + f.body).not.toContain("Database");
    expect(f.detail).toBe(raw);
  });

  it("reads a dropped connection as the server being unreachable", () => {
    const f = friendlyError(new Error("Request failed due to a network error"), "claims");
    expect(f.title).toBe("We couldn't reach the server");
  });

  it("reads a status code buried in the message", () => {
    const f = friendlyError(
      new Error("Request failed with status code 403 Forbidden: GET /api/v1/x"),
      "payslips",
    );
    expect(f.title).toBe("You can't see payslips");
  });

  it("says a record that is gone is gone, and that asking again will not bring it back", () => {
    const f = friendlyError(
      new ApiError(404, "No query results for model [Product]"),
      "this product",
    );
    expect(f.title).toBe("This was deleted or never existed");
    expect(f.title + f.body).not.toContain("this product");
    expect(f.retryable).toBe(false);
    expect(friendlyError(new ApiError(500, "boom"), "this product").retryable).toBe(true);
    expect(friendlyError(new ApiError(403, "no"), "this product").retryable).toBe(true);
  });
});
