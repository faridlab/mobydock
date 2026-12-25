/**
 * The row shapes the screens render, shared by the live seam (`live.ts`, which
 * turns an API row into a `SeedRecord`) and the design fixtures (`fixtures/`).
 * They began as the canvas's own shapes, which is why a live record still
 * travels as a "seed".
 */

export interface ResourceDef {
  id: string;
  label: string;
  /** Singular noun for "New {noun}" / "Create {noun}". */
  noun: string;
  plural: string;
  /** What the search box says in place of "Search {plural}…", when the product words it. */
  search?: string;
  /** A line under the title; empty for none. */
  blurb: string;
  /** Header for the secondary line under a record's name. */
  subLabel: string;
  /** The list columns between name and status. A resource that authors its own
   *  column choice gets exactly those, in order; one that does not falls back to
   *  a short heuristic set, so the length varies per resource. */
  cols: string[];
  statuses: string[];
}

/** A seed record. Positional, matching the design's row tuples. */
export interface SeedRecord {
  id: string;
  name: string;
  sub: string;
  /** The column values, aligned one-to-one with the resource's `cols`. */
  cells: string[];
  status: string;
  updated: string;
  /**
   * The record as the API returned it, when this row came from one.
   *
   * `cells` are formatted for reading — a date as "9 days ago", a FK as the
   * related record's name — which is everything a list needs until a cell is
   * edited. An editor has to seed itself with the value the field actually
   * holds and PATCH that back, so the row carries the record beside its display
   * strings. Absent on the design fixtures, which have no record behind them.
   */
  raw?: Record<string, unknown>;
  /** What the record is pictured by, when its resource names a picture (`identity.image` or `avatar`). */
  picture?: RecordPictureSpec;
  /** The quiet word beside the name, when its resource names one (`identity.tag`). */
  tag?: string;
}

/** A record's picture: a photo tile (a product, a logo) or a person's round avatar. */
export type RecordPictureSpec =
  | { kind: "image"; src: string | null; shape: "square" | "wide" }
  | { kind: "avatar"; src: string | null };
