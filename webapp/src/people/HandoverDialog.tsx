import { Alert, Button, Radio, Stack, Text, TextInput } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { type FormEvent, useEffect, useState } from "react";
import {
  NO_PROOF,
  ProofField,
  type ProofState,
  proofOf,
  proofReady,
} from "@/components/proof/ProofField";
import type { OwnershipTransfer, PeopleMember } from "@/lib/api/adapters/types";
import { toApiError } from "@/lib/api/client";
import { useLocale, useT } from "@/lib/i18n";
import { getPeople, localized, roleLabel } from "./config";
import { useAcceptTransfer, useStartTransfer } from "./hooks";
import { PeopleSheet } from "./PeopleSheet";
import { handoverErrorText } from "./rules";

/** Which of the two steps the dialog is: the owner asking a member, or the member asked taking over. */
export type HandoverStep =
  | { kind: "start"; candidates: readonly PeopleMember[] }
  | { kind: "accept"; transfer: OwnershipTransfer };

/**
 * Handing the workspace over, from either side. The owner picks the member and proves it is them; the member asked
 * proves it is them to take over. A wrong password or code is told under the field; any other refusal above the form.
 * `onDone` is called after a success, so the page can refresh what the caller may do.
 */
export function HandoverDialog({
  step,
  onClose,
  onDone,
}: {
  /** Null while the dialog is closed. */
  step: HandoverStep | null;
  onClose: () => void;
  onDone?: (step: HandoverStep) => void | Promise<void>;
}) {
  const t = useT();
  const language = useLocale();
  const start = useStartTransfer();
  const accept = useAcceptTransfer();
  const [memberId, setMemberId] = useState<string | null>(null);
  const [proof, setProof] = useState<ProofState>(NO_PROOF);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [extraErrors, setExtraErrors] = useState<Record<string, string>>({});
  const fields = step?.kind === "accept" ? (getPeople().acceptFields ?? []) : [];
  const opened = step !== null;

  // A fresh dialog starts blank: nobody picked, nothing typed. Only the opening resets it.
  useEffect(() => {
    if (!opened) return;
    setMemberId(null);
    setProof(NO_PROOF);
    setFieldError(null);
    setProblem(null);
    setTyped({});
    setExtraErrors({});
  }, [opened]);

  const busy = start.isPending || accept.isPending;
  const ready = proofReady(proof) && (step?.kind !== "start" || memberId !== null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!step || !ready) return;
    setFieldError(null);
    setProblem(null);
    setExtraErrors({});
    try {
      if (step.kind === "start") {
        const chosen = step.candidates.find((m) => m.id === memberId);
        await start.mutateAsync({ memberId: memberId as string, proof: proofOf(proof) });
        notifications.show({
          color: "teal",
          message: t("people.handover.asked", { name: chosen?.name ?? "" }),
        });
      } else {
        const filled = fields
          .map((f) => [f.key, (typed[f.key] ?? "").trim()] as const)
          .filter(([, value]) => value !== "");
        await accept.mutateAsync({
          transferId: step.transfer.id,
          proof: proofOf(proof),
          ...(filled.length ? { extra: Object.fromEntries(filled) } : {}),
        });
        notifications.show({ color: "teal", message: t("people.handover.accepted") });
      }
      await onDone?.(step);
      onClose();
    } catch (err) {
      const refused = toApiError(err).fieldErrors ?? {};
      const marked = fields
        .map((f) => [f.key, refused[`extra.${f.key}`]] as const)
        .filter((entry): entry is readonly [string, string] => Boolean(entry[1]));
      if (marked.length) {
        setExtraErrors(Object.fromEntries(marked));
        return;
      }
      const text = handoverErrorText(err, t);
      if (text.field) setFieldError(text.message);
      else setProblem(text.message);
    }
  }

  return (
    <PeopleSheet
      opened={opened}
      onClose={onClose}
      title={
        step?.kind === "accept" ? t("people.handover.acceptTitle") : t("people.handover.startTitle")
      }
      footer={
        <>
          <Button variant="subtle" color="gray" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form="people-handover-form" loading={busy} disabled={!ready}>
            {step?.kind === "accept"
              ? t("people.handover.acceptSubmit")
              : t("people.handover.startSubmit")}
          </Button>
        </>
      }
    >
      <form id="people-handover-form" onSubmit={submit} noValidate>
        <Stack gap={16}>
          {problem ? (
            <Alert color="red" role="alert">
              {problem}
            </Alert>
          ) : null}
          {step?.kind === "start" ? (
            <>
              <Text size="sm">{t("people.handover.startBody")}</Text>
              {step.candidates.length === 0 ? (
                <Alert color="gray">{t("people.handover.noCandidates")}</Alert>
              ) : (
                <Radio.Group
                  value={memberId ?? ""}
                  onChange={setMemberId}
                  label={t("people.handover.who")}
                >
                  <Stack gap={8} mt={8}>
                    {step.candidates.map((m) => (
                      <Radio
                        key={m.id}
                        value={m.id}
                        data-candidate={m.userId}
                        label={m.name}
                        description={[m.role ? roleLabel(m.role, language) : null, m.email]
                          .filter(Boolean)
                          .join(" · ")}
                      />
                    ))}
                  </Stack>
                </Radio.Group>
              )}
            </>
          ) : step?.kind === "accept" ? (
            <>
              <Text size="sm">
                {t("people.handover.acceptBody", { name: step.transfer.from.name })}
              </Text>
              {fields.map((f) => (
                <TextInput
                  key={f.key}
                  label={localized(f.label, language)}
                  description={localized(f.description, language)}
                  value={typed[f.key] ?? ""}
                  onChange={(e) => {
                    const value = e.currentTarget.value;
                    setTyped((now) => ({ ...now, [f.key]: value }));
                  }}
                  error={extraErrors[f.key]}
                  autoComplete="off"
                />
              ))}
            </>
          ) : null}
          {step?.kind === "start" && step.candidates.length === 0 ? null : (
            <ProofField value={proof} onChange={setProof} error={fieldError} />
          )}
        </Stack>
      </form>
    </PeopleSheet>
  );
}
