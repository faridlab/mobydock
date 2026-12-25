import { backboneSession, backboneWire } from "./backbone";
import { saltSession, saltWire } from "./salt";
import { saltFiles } from "./saltFiles";
import type { PeopleAdapter, RecordFilesAdapter, SessionAdapter, WireAdapter } from "./types";

/**
 * The backend this build talks to, chosen by `VITE_API_FLAVOR` (default `backbone`).
 * Generated code is the same for both; only the wire and the session differ.
 */
const FLAVORS: Record<
  string,
  { wire: WireAdapter; session: SessionAdapter; people?: PeopleAdapter; files?: RecordFilesAdapter }
> = {
  backbone: { wire: backboneWire, session: backboneSession },
  salt: { wire: saltWire, session: saltSession, files: saltFiles },
};

const name = import.meta.env.VITE_API_FLAVOR || "backbone";
const chosen = FLAVORS[name];
if (!chosen) {
  throw new Error(
    `Unknown VITE_API_FLAVOR "${name}". Use one of: ${Object.keys(FLAVORS).join(", ")}.`,
  );
}

export const wire: WireAdapter = chosen.wire;
export const session: SessionAdapter = chosen.session;
/**
 * The team API the flavour brings, when it keeps a team. Any flavour can be given one with
 * `setPeople({ adapter })` from `@/people`; the screens read `peopleAdapter()`, which prefers that one.
 */
export const people: PeopleAdapter | undefined = chosen.people;
/** The backend's files linked to a record, when it keeps them; without it the photo inputs say uploads are off. */
export const recordFiles: RecordFilesAdapter | undefined = chosen.files;
export {
  type BackboneCasing,
  setBackboneCasing,
  setBackbonePasswordReset,
  setBackboneProfilePath,
  setBackboneSignInBase,
  setBackboneTwoFactorBase,
} from "./backbone";
export { setSaltFilesReorder } from "./saltFiles";
export type { RecordFile, RecordFileOwner, RecordFilesAdapter, SessionProfile } from "./types";
export { UnsupportedOperation } from "./types";
