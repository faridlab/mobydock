import type { ComponentType } from "react";
import { AddressField } from "@/components/form/molecules/AddressField";
import { ApprovalState } from "@/components/form/molecules/ApprovalState";
import { AuditPanel } from "@/components/form/molecules/AuditPanel";
import { BalanceMeter } from "@/components/form/molecules/BalanceMeter";
import { BankAccountField } from "@/components/form/molecules/BankAccountField";
import { ByteSize } from "@/components/form/molecules/ByteSize";
import { ContactChannel } from "@/components/form/molecules/ContactChannel";
import { DebitCredit } from "@/components/form/molecules/DebitCredit";
import { EarlyDiscount } from "@/components/form/molecules/EarlyDiscount";
import { GeoPin } from "@/components/form/molecules/GeoPin";
import { GeoPoint } from "@/components/form/molecules/GeoPoint";
import { GlLink } from "@/components/form/molecules/GlLink";
import { GrantState } from "@/components/form/molecules/GrantState";
import { JobProgress } from "@/components/form/molecules/JobProgress";
import { LifecycleTimeline } from "@/components/form/molecules/LifecycleTimeline";
import { LockoutState } from "@/components/form/molecules/LockoutState";
import { MoneyField } from "@/components/form/molecules/MoneyField";
import { OrgAssignment } from "@/components/form/molecules/OrgAssignment";
import { OrgTransition } from "@/components/form/molecules/OrgTransition";
import { PeriodField } from "@/components/form/molecules/PeriodField";
import { PeriodKey } from "@/components/form/molecules/PeriodKey";
import { PersonIdentity } from "@/components/form/molecules/PersonIdentity";
import { PolymorphicRef } from "@/components/form/molecules/PolymorphicRef";
import { RequestContext } from "@/components/form/molecules/RequestContext";
import { RetryState } from "@/components/form/molecules/RetryState";
import { ReversalLink } from "@/components/form/molecules/ReversalLink";
import { RiskScore } from "@/components/form/molecules/RiskScore";
import { TaxIdentityId } from "@/components/form/molecules/TaxIdentityId";
import { TreeNode } from "@/components/form/molecules/TreeNode";
import type { CrudMoleculeProps } from "./types";

/**
 * STRING TOKEN → composite section component ("molecule") registry.
 *
 * Sibling of `inputTokens.tsx`, one level up: an input token owns ONE field, a
 * molecule token owns a whole `FieldGroup`. Tokens rather than component references
 * for the same reason — the grouping config is pure data (`src/resources/<name>/
 * index.ts`, or a generated schema's CUSTOM block) and must not import React.
 *
 * Molecules exist where a cluster of fields recurs across entities and is meaningless
 * split apart: an amount without its currency, a start without its end, a debit
 * without its credit. They are counted before they are written — see
 * `docs/plan/ui/90-molecules.md` for the usage ranking each entry earns its place by.
 *
 * A molecule receives `bind` (logical slot → real field name) instead of a single
 * `name`, because the same concept is spelled differently across entities. It must
 * render only the slots actually bound.
 */

const MOLECULE_TOKENS: Record<string, ComponentType<CrudMoleculeProps>> = {
  "audit-panel": AuditPanel,
  money: MoneyField,
  "gl-link": GlLink,
  "polymorphic-ref": PolymorphicRef,
  period: PeriodField,
  "period-key": PeriodKey,
  "tree-node": TreeNode,
  "debit-credit": DebitCredit,
  "contact-channel": ContactChannel,
  "lifecycle-timeline": LifecycleTimeline,
  "job-progress": JobProgress,
  "approval-state": ApprovalState,
  "grant-state": GrantState,
  "retry-state": RetryState,
  "request-context": RequestContext,
  "byte-size": ByteSize,
  "tax-identity-id": TaxIdentityId,
  "risk-score": RiskScore,
  "lockout-state": LockoutState,
  "person-identity": PersonIdentity,
  "org-assignment": OrgAssignment,
  "org-transition": OrgTransition,
  "early-discount": EarlyDiscount,
  "balance-meter": BalanceMeter,
  "geo-point": GeoPoint,
  "geo-pin": GeoPin,
  address: AddressField,
  "reversal-link": ReversalLink,
  "bank-account": BankAccountField,
};

/** Resolve a group-authored molecule token to its component (undefined if unknown). */
export function resolveMoleculeToken(token?: string): ComponentType<CrudMoleculeProps> | undefined {
  return token ? MOLECULE_TOKENS[token] : undefined;
}

/**
 * Molecules that are only a set of inputs laid out together — a name, a phone
 * and an email, an address, a bank account. On a record screen, where a value
 * is read and edited in place, such a group is drawn as the plain fields
 * instead: drawn as its molecule it came out as a block of greyed, disabled
 * inputs that was hard to read and could not be edited, beside groups that
 * could. Molecules that SHOW something (a balance meter, an approval state, a
 * money total) are not in this set and keep their own face everywhere.
 */
const FORM_ONLY_MOLECULES = new Set([
  "person-identity",
  "contact-channel",
  "address",
  "bank-account",
  "tax-identity-id",
  "org-assignment",
  "period-key",
  "early-discount",
]);

/** Whether a group with this molecule reads, on a record screen, as its fields. */
export const drawsAsFieldsInline = (token?: string): boolean =>
  !!token && FORM_ONLY_MOLECULES.has(token);

/**
 * Molecules that edit on a record screen too. On it each value is saved by itself as it is changed, which a
 * molecule that owns a whole group has no moment for; these draw their own way to say "this is the value" (a
 * button that saves the pin) and hand the engine the names to write (`CrudMoleculeProps.commit`). Every other
 * molecule shows its values there and offers no edit.
 */
const EDITS_INLINE = new Set(["geo-pin"]);

/** Whether a group with this molecule edits on a record screen. */
export const editsInline = (token?: string): boolean => !!token && EDITS_INLINE.has(token);

/** Every valid molecule token — used by the field-groups guard test. */
export const MOLECULE_TOKEN_NAMES = Object.keys(MOLECULE_TOKENS);
