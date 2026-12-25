import { z } from "zod";
import type { ResourceSources } from "@/crud/buildResources";
import { registerResources } from "@/crud/registry";
import type { AnyResourceDescriptor, FieldMeta } from "@/crud/types";

/**
 * A small, shared set of resources for the engine's tests, under neutral names. The skeleton generates no
 * entities, so a test that needs "a resource with a lifecycle", "a tree" or "a document that points at
 * another" builds it here instead of reading a product's entity universe. They are descriptors in the shape
 * the generated layer produces, nothing more.
 */

/** A descriptor with only what a test names; the label field defaults to `name`. */
export const res = (d: Partial<AnyResourceDescriptor> & { name: string }): AnyResourceDescriptor =>
  ({ labelField: "name", ...d }) as AnyResourceDescriptor;

/** A field that points at another record. */
export const rel = (name: string): FieldMeta => ({ name, kind: "relation", required: false });

/** The zod schema pair a descriptor reads its fields from. */
const schemaOf = (shape: z.ZodRawShape): AnyResourceDescriptor["schema"] =>
  ({
    entity: z.object(shape),
    update: z.object(shape),
  }) as unknown as AnyResourceDescriptor["schema"];

const optionalText = z.string().nullable().optional();

/** A ticket moves draft → submitted → approved → posted, and ends done or refused: a sequence, drawn as a road. */
export const ticket = res({
  name: "ticket",
  entity: "Ticket",
  module: "fixture_support",
  lifecycle: {
    field: "status",
    states: ["draft", "submitted", "approved", "posted", "done", "refused"],
    terminal: ["done", "refused"],
    // Each state follows the last, so the record draws them as a road.
    sequence: true,
  },
  actions: [
    // Conditional: it applies to some rows of its state, so the list does not offer it as the move.
    { id: "approve", label: "Approve", role: "forward", from: ["submitted"], when: () => true },
    { id: "post", label: "Post", role: "forward", from: ["approved"] },
  ],
});

/**
 * A ticket's note points back at its ticket through `ticket_id`: a collection hanging off a record. Not
 * in `registerFixtureResources` (a ticket would then offer it as a collection in every test); a test that
 * needs it registers it with a repository of its own.
 */
export const ticketNote = res({
  name: "ticket-note",
  entity: "TicketNote",
  module: "fixture_support",
  label: { singular: "Note", plural: "Notes" },
  relationTargets: { ticket_id: "Ticket" },
  schema: schemaOf({ id: z.string(), ticket_id: z.string(), body: z.string() }),
});

/** A team hangs under a team through `parent_id`: a tree. */
export const team = res({
  name: "team",
  entity: "Team",
  module: "fixture_org",
  schema: schemaOf({ id: z.string(), name: z.string(), parent_id: optionalText }),
});

/** A goal hangs under a goal through a reference whose name carries the entity: a tree too. */
export const goal = res({
  name: "goal",
  entity: "Goal",
  module: "fixture_org",
  relationTargets: { parent_goal_id: "Goal" },
  schema: schemaOf({ id: z.string(), name: z.string(), parent_goal_id: optionalText }),
});

/** A contract names its previous contract: a chain, not a tree. */
export const contract = res({
  name: "contract",
  entity: "Contract",
  module: "fixture_org",
  relationTargets: { previous_contract_id: "Contract" },
  schema: schemaOf({ id: z.string(), name: z.string(), previous_contract_id: optionalText }),
});

/** A worker has fields only a holder of `worker:read_confidential` may read or write. */
export const worker = res({
  name: "worker",
  entity: "Worker",
  module: "fixture_org",
  fieldPermissions: { salary: "worker:read_confidential", birth_date: "worker:read_confidential" },
  schema: schemaOf({
    id: z.string(),
    name: z.string(),
    grade: z.string(),
    salary: z.number(),
    birth_date: z.string(),
  }),
});

/** The documents a discriminator can name, by their route keys. */
export const documents = [
  "claim",
  "offer",
  "stock-item",
  "ledger",
  "sales-invoice",
  "purchase-invoice",
].map((name) =>
  res({
    name,
    entity: name
      .split("-")
      .map((w) => w[0].toUpperCase() + w.slice(1))
      .join(""),
    module: "fixture_docs",
  }),
);

let registered = false;

/**
 * Registers the fixture resources that tests look up by name. Once per test file: a second registration of
 * the same entity would make it ambiguous.
 */
export function registerFixtureResources(): void {
  if (registered) return;
  registered = true;
  registerResources([ticket, team, goal, contract, worker, ...documents]);
}

/** A ticket's fields, for a screen test that builds the ticket the way the generated layer does. */
export const ticketFields = z.object({
  id: z.string(),
  name: z.string(),
  status: z.enum(["draft", "submitted", "approved", "posted", "done", "refused"]),
});

/** A ticket note's fields: it points back at its ticket, so a ticket lists its notes as related records. */
export const ticketNoteFields = z.object({
  id: z.string(),
  body: z.string(),
  ticket_id: z.string().uuid(),
});

/** One entity as the generated layer would emit it: its schema, its repository and, optionally, its service. */
export interface GeneratedEntity {
  module: string;
  /** The schema's entity name, PascalCase (`TicketNote`). */
  entity: string;
  schema: z.AnyZodObject;
  repository: unknown;
  service?: unknown;
}

/**
 * The files `buildResources` reads, for a few entities: a screen test builds its resources from these, so the
 * engine sees what a generated app would give it.
 */
export function generatedSources(
  entities: GeneratedEntity[],
  configs: ResourceSources["configs"] = new Map(),
): ResourceSources {
  const at = (e: GeneratedEntity, kind: string, file: string) =>
    `/src/generated/${e.module}/${kind}/${file}`;
  const lower = (e: GeneratedEntity) => e.entity[0].toLowerCase() + e.entity.slice(1);
  return {
    schemas: Object.fromEntries(
      entities.map((e) => [
        at(e, "domain/entity", `${e.entity}.schema.ts`),
        {
          [`${lower(e)}Schema`]: e.schema,
          [`create${e.entity}Schema`]: e.schema.omit({ id: true }),
          [`update${e.entity}Schema`]: e.schema.partial(),
        },
      ]),
    ),
    repositories: Object.fromEntries(
      entities.map((e) => [
        at(e, "infrastructure/repository", `${e.entity}RepositoryImpl.ts`),
        { [`get${e.entity}Repository`]: () => e.repository },
      ]),
    ),
    apiClients: Object.fromEntries(
      entities
        .filter((e) => e.service)
        .map((e) => [
          at(e, "infrastructure/api", `${e.entity}ApiClient.ts`),
          { [`get${e.entity}ApiClient`]: () => e.service },
        ]),
    ),
    allSchemaPaths: entities.map((e) => at(e, "domain/entity", `${e.entity}.schema.ts`)),
    configs,
  };
}

/**
 * A parcel, for the list's tabs, filters and sorts: it moves through states, is sent by a carrier on a day,
 * weighs something, may be fragile, and points at the ticket it answers. It also carries the plumbing a
 * screen must not print: a version counter and a morph pair (`owner_type` beside `owner_id`).
 */
export const parcelFields = z.object({
  id: z.string(),
  code: z.string(),
  status: z.enum(["waiting", "packed", "labelled", "sent", "lost"]),
  carrier: z.enum(["post", "courier"]),
  sent_on: z.string().date().nullable().optional(),
  ticket_id: z.string().uuid().nullable().optional(),
  weight: z.number(),
  fragile: z.boolean(),
  version: z.number(),
  owner_type: z.string(),
  owner_id: z.string().uuid(),
});

/** A crate states only what a schema gives: a status, a kind and a day. Its list derives everything. */
export const crateFields = z.object({
  id: z.string(),
  name: z.string(),
  status: z.enum(["open", "closed"]),
  kind: z.enum(["wood", "metal"]),
  opened_on: z.string().date().nullable().optional(),
  note: z.string().nullable().optional(),
});

/** A team's fields, for a screen test that builds the team the way the generated layer does: a tree, no status. */
export const teamFields = z.object({
  id: z.string(),
  name: z.string(),
  parent_id: z.string().nullable().optional(),
});

/**
 * A gadget, for the list's anatomy: it has a photo, a code the line under its name reads, an amount, a count,
 * a state, a maker, a day and a note, so a narrow list has columns of every priority to give up.
 */
export const gadgetFields = z.object({
  id: z.string(),
  name: z.string(),
  sku: z.string(),
  photo_url: z.string().nullable().optional(),
  price_amount: z.number(),
  stock: z.number(),
  status: z.enum(["active", "paused"]),
  maker: z.string(),
  made_on: z.string().date().nullable().optional(),
});

/**
 * A listing whose list cells edit in place: a name, a price, a count, a flag, a rate in basis points, a kind,
 * a start time, a note, a picture and a code no cell should edit. For the cell editors and their policy.
 */
export const listingFields = z.object({
  id: z.string(),
  name: z.string().max(40),
  code: z.string(),
  price_amount: z.number().int().min(0),
  stock: z.number().int().min(0),
  visible: z.boolean(),
  rate_bps: z.number().int().min(0).max(10_000),
  kind: z.enum(["simple", "bundle"]),
  starts_at: z.string().datetime().nullable().optional(),
  note: z.string().nullable().optional(),
  photo_url: z.string().nullable().optional(),
});

export const listing = res({
  name: "listing",
  entity: "Listing",
  module: "fixture_support",
  label: { singular: "Listing", plural: "Listings" },
  schema: {
    entity: listingFields,
    update: listingFields.partial(),
    create: listingFields,
  } as unknown as AnyResourceDescriptor["schema"],
});

/**
 * A shelf keeps its place among the shelves in `position` and hangs under a shelf through `parent_id`: an ordered
 * tree, put in order by dragging (`reorder`). For the ordering mode and the policy that keeps the place out of the
 * forms and cells.
 */
export const shelfFields = z.object({
  id: z.string(),
  name: z.string(),
  parent_id: z.string().nullable().optional(),
  position: z.number().int().min(0),
  is_visible: z.boolean().optional(),
});

export const shelf = res({
  name: "shelf",
  entity: "Shelf",
  module: "fixture_store",
  label: { singular: "Shelf", plural: "Shelves" },
  relationTargets: { parent_id: "Shelf" },
  reorder: { field: "position" },
  schema: {
    entity: shelfFields,
    update: shelfFields.partial(),
    create: shelfFields,
  } as unknown as AnyResourceDescriptor["schema"],
});

/**
 * A window wide enough for the record panel to stand beside the screen, as far as media queries can tell (every
 * `min-width` query matches, every `max-width` one does not). The default stub answers no to every query, which
 * reads as a phone. Returns the way back to the window it replaced.
 */
export function wideWindow(): () => void {
  const before = window.matchMedia;
  window.matchMedia = (q: string) =>
    ({
      matches: q.includes("min-width"),
      media: q,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      onchange: null,
      dispatchEvent: () => false,
    }) as unknown as MediaQueryList;
  return () => {
    window.matchMedia = before;
  };
}

/**
 * An album: a title, a code that names a new album until it is saved, and its photos, kept as files of their own
 * (a list the record carries, not a column). For the photo inputs and the upload session.
 */
export const albumFields = z.object({
  id: z.string(),
  title: z.string(),
  code: z.string().nullable().optional(),
  photos: z.array(z.record(z.unknown())).nullable().optional(),
});

export const album = res({
  name: "album",
  entity: "Album",
  module: "fixture_media",
  label: { singular: "Album", plural: "Albums" },
  schema: {
    entity: albumFields,
    update: albumFields.partial(),
    create: albumFields.omit({ id: true }),
  } as unknown as AnyResourceDescriptor["schema"],
});

/**
 * A campaign runs inside a window of dates and has a switch of its own: a name, when it starts and ends (either
 * can be open) and whether it is shown. For the schedule state and its badge.
 */
export const campaignFields = z.object({
  id: z.string(),
  name: z.string(),
  starts_at: z.string().nullable().optional(),
  ends_at: z.string().nullable().optional(),
  is_visible: z.boolean(),
});

export type CampaignRow = z.infer<typeof campaignFields>;

/** The moment the campaign rows below are judged at: 22 Nov 2026, 10:00 in Jakarta. */
export const CAMPAIGN_NOW = Date.parse("2026-11-22T03:00:00Z");

/** A campaign that runs around `CAMPAIGN_NOW`; a test names what differs. */
export const campaign = (over: Partial<CampaignRow> = {}): CampaignRow => ({
  id: "c1",
  name: "Year-end sale",
  starts_at: "2026-11-01T00:00:00Z",
  ends_at: "2026-12-01T00:00:00Z",
  is_visible: true,
  ...over,
});

/**
 * A chat with a customer, as a list row: who, when it last moved, the last message, how many messages wait and
 * whether it is closed. For the conversation list.
 */
export interface ChatRow {
  id: string;
  customer: string;
  last_message_at: string | null;
  last_message: string;
  unread: number;
  closed?: boolean;
  phone?: string;
}

/** A chat that last moved at `CAMPAIGN_NOW`; a test names what differs. */
export const chat = (over: Partial<ChatRow> = {}): ChatRow => ({
  id: "k1",
  customer: "Ayu Lestari",
  last_message_at: "2026-11-22T03:00:00Z",
  last_message: "Is it still in stock?",
  unread: 0,
  ...over,
});

/** A thing on offer, as a chooser lists it: a name and how many are in stock. For the record chooser. */
export interface OfferRow {
  id: string;
  name: string;
  stock: number;
}

/** Offers numbered `from` to `to`, named "Offer 1", "Offer 2" and so on. */
export const offers = (from: number, to: number): OfferRow[] =>
  Array.from({ length: to - from + 1 }, (_, i) => ({
    id: `o${from + i}`,
    name: `Offer ${from + i}`,
    stock: (from + i) % 3,
  }));
