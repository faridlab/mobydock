import { Alert, Anchor, Button, Checkbox, Loader, Stack, Text } from "@mantine/core";
import { IconArrowRight, IconDownload } from "@tabler/icons-react";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { FileDrop } from "@/components/form/FileDrop";
import { keycap } from "@/components/keycap";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/toastStore";
import { resourceLabels } from "@/crud/labels";
import { getErrorMessage } from "@/lib/api/client";
import { useT } from "@/lib/i18n";
import { readSheet, SHEET_MAX_BYTES, type SheetRead, writeSheet } from "@/lib/sheet";
import { midSentence } from "@/lib/words";
import { crudKeys } from "../hooks";
import type { AnyResourceDescriptor } from "../types";
import { applyImport, checkImport, type ImportCheck, importTemplate } from "./importApi";
import s from "./transfer.module.css";

/** How many skipped rows the check lists by name before "and N more". */
const LISTED = 3;

/**
 * "Import" in the list's menu (the Figma's Impor dialog and its "Hasil Cek"): download the template, choose a file,
 * and the service checks every row before anything is written: how many are ready, and which it would skip and why,
 * downloadable as a report. "Update those whose name exists" decides whether a row naming an existing record updates
 * it or is skipped. Importing writes the ready rows in one go.
 */
export function ImportDialog({
  descriptor: d,
  opened,
  onClose,
}: {
  descriptor: AnyResourceDescriptor;
  opened: boolean;
  onClose: () => void;
}) {
  const t = useT();
  const toast = useToast();
  const qc = useQueryClient();
  const labels = resourceLabels(d);
  const plural = midSentence(labels.plural);
  const [file, setFile] = useState<File | null>(null);
  const [sheet, setSheet] = useState<SheetRead | null>(null);
  const [update, setUpdate] = useState(false);
  const [check, setCheck] = useState<ImportCheck | null>(null);
  const [busy, setBusy] = useState<"reading" | "checking" | "importing" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const reset = () => {
    setFile(null);
    setSheet(null);
    setCheck(null);
    setProblem(null);
    setUpdate(false);
  };
  const close = () => {
    reset();
    onClose();
  };

  // A chosen file is read, then checked by the service; the check is asked again when the update option changes.
  useEffect(() => {
    if (!file) return;
    let live = true;
    setProblem(null);
    setCheck(null);
    setBusy("reading");
    readSheet(file)
      .then((read) => {
        if (!live) return;
        if (!read.rows.length) throw new Error(t("list.transfer.import.empty"));
        setSheet(read);
      })
      .catch((err) => {
        if (!live) return;
        setProblem(getErrorMessage(err));
        setBusy(null);
      });
    return () => {
      live = false;
    };
  }, [file, t]);

  useEffect(() => {
    if (!sheet) return;
    let live = true;
    setBusy("checking");
    checkImport(d, sheet.rows, update)
      .then((c) => live && setCheck(c))
      .catch((err) => live && setProblem(getErrorMessage(err)))
      .finally(() => live && setBusy(null));
    return () => {
      live = false;
    };
  }, [sheet, update, d]);

  async function downloadTemplate() {
    try {
      const cols = await importTemplate(d);
      await writeSheet(
        `template-${labels.plural.toLowerCase().replace(/\s+/g, "-")}`,
        "xlsx",
        cols.map((c) => c.label),
        [cols.map((c) => c.example ?? "")],
      );
    } catch (err) {
      toast(`${t("list.transfer.import.failed")}: ${getErrorMessage(err)}`);
    }
  }

  async function downloadReport() {
    if (!sheet || !check) return;
    await writeSheet(
      `${labels.plural.toLowerCase().replace(/\s+/g, "-")}-baris-bermasalah`,
      "xlsx",
      [
        t("list.transfer.import.reportRow"),
        t("list.transfer.import.reportReason"),
        ...sheet.headers,
      ],
      check.skipped.map((sk) => [
        sk.row,
        sk.message,
        ...sheet.headers.map((h) => sheet.rows[sk.row - 2]?.[h] ?? null),
      ]),
    );
  }

  async function run() {
    if (!sheet || !check?.ready) return;
    setBusy("importing");
    try {
      const done = await applyImport(d, sheet.rows, update);
      toast(t("list.transfer.import.done", { count: done.ready }));
      void qc.invalidateQueries({ queryKey: crudKeys(d.name).all });
      close();
    } catch (err) {
      setProblem(getErrorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  const skipped = check?.skipped ?? [];
  return (
    <Sheet
      opened={opened}
      onClose={close}
      title={t("list.transfer.import.title", { label: labels.plural })}
      footer={
        <>
          <Button variant="subtle" size="sm" onClick={close} rightSection={keycap("esc")}>
            {t("common.cancel")}
          </Button>
          <Button
            size="sm"
            onClick={() => void run()}
            loading={busy === "importing"}
            disabled={!check?.ready || busy !== null}
          >
            {check?.ready
              ? t("list.transfer.import.submitCount", { count: check.ready, plural })
              : t("list.transfer.import.submit")}
          </Button>
        </>
      }
    >
      <Stack gap={20}>
        <div className={s.group}>
          <Text fw={600} size="sm">
            {t("list.transfer.import.step1")}
          </Text>
          <Text size="xs" c="dimmed">
            {t("list.transfer.import.step1Body")}
          </Text>
          <Anchor
            component="button"
            type="button"
            size="sm"
            fw={500}
            onClick={() => void downloadTemplate()}
          >
            {t("list.transfer.import.template")} <IconArrowRight size={14} aria-hidden />
          </Anchor>
        </div>

        <div className={s.group}>
          <Text fw={600} size="sm">
            {t("list.transfer.import.step2")}
          </Text>
          <FileDrop
            value={file}
            onChange={(f) => {
              setSheet(null);
              setCheck(null);
              setFile(f);
            }}
            label={t("list.transfer.import.drop")}
            description={
              sheet
                ? t("list.transfer.import.rows", { count: sheet.rows.length })
                : t("list.transfer.import.dropHint")
            }
            extensions={[".xlsx", ".csv"]}
            maxBytes={SHEET_MAX_BYTES}
          />
        </div>

        {busy === "reading" || busy === "checking" ? (
          <Text size="sm" c="dimmed" className={s.busy}>
            <Loader size="xs" /> {t("list.transfer.import.checking")}
          </Text>
        ) : null}

        {problem ? (
          <Alert color="red" title={t("list.transfer.import.failed")}>
            {problem}
          </Alert>
        ) : null}

        {check ? (
          <Alert color={skipped.length ? "yellow" : "teal"} className={s.result}>
            <Text fw={600} size="sm">
              {skipped.length
                ? t("list.transfer.import.result", { ready: check.ready, skipped: skipped.length })
                : t("list.transfer.import.allReady", { ready: check.ready })}
            </Text>
            {skipped.length ? (
              <>
                <Text size="sm">
                  {skipped
                    .slice(0, LISTED)
                    .map((sk) =>
                      t("list.transfer.import.row", { row: sk.row, message: sk.message }),
                    )
                    .join(" ")}
                  {skipped.length > LISTED
                    ? ` ${t("list.transfer.import.more", { count: skipped.length - LISTED })}`
                    : ""}
                </Text>
                <Anchor
                  component="button"
                  type="button"
                  size="sm"
                  onClick={() => void downloadReport()}
                >
                  <IconDownload size={14} aria-hidden /> {t("list.transfer.import.report")}
                </Anchor>
              </>
            ) : null}
          </Alert>
        ) : null}

        <Checkbox
          checked={update}
          onChange={(e) => setUpdate(e.currentTarget.checked)}
          label={t("list.transfer.import.update", { plural })}
          description={t("list.transfer.import.updateHint")}
        />
      </Stack>
    </Sheet>
  );
}
