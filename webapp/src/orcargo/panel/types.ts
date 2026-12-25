import type { Attempt } from "../api";
import type { Role } from "./session";

export interface Me {
  id: number;
  name: string;
  role: Role;
  authenticator: boolean;
  must_set_up: boolean;
  /** Until when a link made in the terminal for this person works; null when none does. */
  terminal_link_until: number | null;
  sessions: { id: number; made: number; seen: number; current: boolean }[];
}

export interface Person {
  id: number;
  name: string;
  role: Role;
  authenticator: boolean;
  invited: boolean;
  shut_out: boolean;
  seen: number | null;
}

export interface Key {
  id: number;
  person: number;
  person_name: string;
  name: string;
  role: Role;
  made: number;
  ends: number;
  used: number | null;
}

export type Asker =
  | { kind: "terminal"; user: string }
  | { kind: "web_key" }
  | { kind: "person"; id: number; name: string }
  | { kind: "key"; id: number; name: string; person_id: number; person: string };

export type Entry = { at: number; by: Asker | null } & (
  | { source: "panel"; what: string; about: string; person: string }
  | {
      source: "version";
      stack: number;
      name: string;
      environment: string;
      change: Attempt["kind"];
      from: string;
      to: string;
      finished: number | null;
      ending: Attempt["ending"];
      message: string;
      job: number | null;
    }
  | {
      source: "job";
      stack: number;
      name: string;
      environment: string;
      job: number;
      title: string;
      finished: number | null;
      running: boolean;
      problem: string | null;
    }
);

export interface ActivityPage {
  entries: Entry[];
  next: string | null;
  unread: number[];
}

export interface Watch {
  number: number;
  name: string;
  environment: string;
  watch: "unset" | "off" | "paused" | "behind" | "on";
  why?: string;
  looked: number | null;
  waiting: number;
  problems: { label: string; since: number; detail: string }[];
}
