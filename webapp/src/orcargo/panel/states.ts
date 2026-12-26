/** The names of stacks, as `orcargo gateway status --json` prints them, and what they mean in words. */

import { isLocal } from "./name";

export interface AddressStack {
  number: number;
  name: string;
  environment: string;
}

/** A record as the form of a DNS provider asks for it. */
export interface DnsRecord {
  type: string;
  name: string;
  /** Left out when the machine does not know its public address. */
  value?: string;
}

export interface Address {
  /** Only one that was added here or in a terminal has a number; one of a settings file has none. */
  id?: number;
  name: string;
  /** The name with its `xn--` parts read. */
  decoded?: string;
  url: string;
  stack: AddressStack;
  service: string;
  port: number;
  from: string;
  /** More states may come than the page knows: see {@link stateOf}. */
  state: string;
  taken_by?: AddressStack;
  detail?: string;
  /** The DNS records to make, for a public name that does not lead here. */
  record?: DnsRecord[];
  /** How long its certificate still holds. */
  certificate?: string;
}

export interface Names {
  gateway: {
    state: string;
    port: number;
    /** Open to everybody, with certificates. */
    public?: boolean;
    https_port?: number;
    current?: boolean;
    refused?: string;
    detail?: string;
  };
  addresses: Address[];
  notes: string[];
  /** How old the list is: it is not looked at anew while a look runs. */
  seen_seconds_ago?: number;
  /** Something was changed after the list was looked at. */
  before_a_change?: boolean;
}

/** A service of a Compose file, to choose for an address. */
export interface Service {
  name: string;
  ports: number[];
  on_host: boolean;
}

export interface Told {
  word: string;
  tone: "good" | "warn" | "crit" | "neutral";
  /** What a person can do about it. */
  todo: string | null;
}

/** A state in plain words. One that the page does not know is shown as it came, and never as good. */
export function stateOf(one: Address): Told {
  switch (one.state) {
    case "works":
      return { word: "Works", tone: "good", todo: null };
    case "not_answering":
      return {
        word: "App does not answer",
        tone: "crit",
        // A detail says what else than silence it is.
        todo: one.detail
          ? null
          : `Nothing answers on port ${one.port} of ${one.service}. Look at the log of the stack.`,
      };
    case "stopped":
      return {
        word: "Stack stopped",
        tone: "warn",
        todo: `No container of ${one.service} runs. Start it, and the name answers again.`,
      };
    case "name_taken": {
      const by = one.taken_by
        ? `${one.taken_by.name} ${one.taken_by.environment}`
        : "Another stack";
      return {
        word: "Name taken",
        tone: "crit",
        todo: `${by} has this name. It moves only when that stack gives it up.`,
      };
    }
    case "name_free":
      return {
        word: "Name free",
        tone: "warn",
        todo: "The name became free. Nobody gets it until somebody says which stack does.",
      };
    case "too_many":
      return {
        word: "Too many names",
        tone: "crit",
        todo: "A stack has at most 20 names, and the machine 100. Remove one.",
      };
    case "no_service":
      return {
        word: "No such service",
        tone: "crit",
        todo: `The Compose file of the stack has no service ${one.service}. Change the address, or the file.`,
      };
    case "not_reachable":
      return { word: "Out of reach", tone: "crit", todo: "Its containers cannot be reached." };
    case "waiting":
      return {
        word: "Waits",
        tone: "warn",
        todo: "orcargo serve gives it to the gateway within a few seconds.",
      };
    case "refused":
      return {
        word: "Refused",
        tone: "crit",
        todo: "The gateway refused the configuration that has it; see the gateway above.",
      };
    case "not_served":
      return {
        word: "Not served",
        tone: "crit",
        todo: isLocal(one.name)
          ? "A public gateway serves no .localhost names. Give the stack a public name instead."
          : "The gateway is for this machine only. A public name needs orcargo gateway install --public, in a terminal.",
      };
    case "waits_for_dns":
      return {
        word: "Waits for DNS",
        tone: "warn",
        todo: "Make the record below where the DNS of the domain is. It can take a while to be seen.",
      };
    case "dns_unknown":
      return {
        word: "DNS not known",
        tone: "warn",
        todo: "Whether the name leads to this server could not be told. If an admin is sure that it does, the terminal can say so.",
      };
    case "waits_for_certificate":
      return {
        word: "Waits for certificate",
        tone: "warn",
        todo: "The name leads here. Wait a little: only 10 new names are asked for in an hour.",
      };
    case "certificate_failed":
      return {
        word: "Certificate failed",
        tone: "crit",
        todo: "The certificate authority gave none. It is asked again by itself, later each time. Check the DNS records, and that ports 80 and 443 are open.",
      };
    case "gateway_down":
      return { word: "Gateway not running", tone: "warn", todo: "See the gateway above." };
    case "unknown":
      return { word: "Not known", tone: "neutral", todo: "It could not be looked at." };
    default: {
      const word = one.state.replaceAll("_", " ");
      return { word: word.charAt(0).toUpperCase() + word.slice(1), tone: "warn", todo: null };
    }
  }
}

const NOT_HELD = ["name_taken", "name_free", "too_many"];

/** Whether the name is this stack's: otherwise following it leads elsewhere or nowhere. */
export const held = (one: Address) => !NOT_HELD.includes(one.state);

/** The addresses that lead to a stack. */
export const addressesOf = (all: Address[] | undefined, stack: number) =>
  (all ?? []).filter((one) => one.stack.number === stack && held(one));

/** The address of a link; nothing for what is not a web address. */
export const href = (one: Address) => (/^https?:\/\//.test(one.url) ? one.url : undefined);
