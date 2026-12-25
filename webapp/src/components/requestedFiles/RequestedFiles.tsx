import { Button, Group, Loader, Stack, Text, TextInput } from "@mantine/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { getErrorMessage } from "@/lib/api/client";
import { formatDateTime } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { Eyebrow, Panel } from "../primitives";
import { useToast } from "../toastStore";
import {
  canDownload,
  formatFileSize,
  isExpired,
  isStalled,
  pollInterval,
  type RequestedFile,
} from "./files";

export interface RequestedFilesProps {
  /** Names this list in the query cache; put in it whatever the files belong to (the record's id). */
  queryKey: readonly unknown[];
  /** The files asked for so far, newest first. */
  list: () => Promise<RequestedFile[]>;
  /** Asks for a new one; `note` is what the person typed, when the panel asks for one. */
  request: (note: string | undefined) => Promise<unknown>;
  /** Hands the file to the person (the product knows where it lives and how the call is signed). */
  download: (file: RequestedFile) => Promise<void>;
  /** The panel's heading and the button's words, written by the product. */
  title: string;
  requestLabel: string;
  /** A calm line under the heading: what the file holds, how long it lives. */
  hint?: string;
  /** Present: the panel asks for a short note (a reason) before the request, kept optional. */
  noteLabel?: string;
  /** The most files drawn. */
  limit?: number;
}

/**
 * Ask for a file, wait while it is built, fetch it while it lives.
 *
 * The list is read again every couple of seconds while a file is still being built, and stops once none is (or
 * once one has waited past `REQUESTED_FILES_STALL_MS`). A built file shows when it goes and a button to fetch
 * it; one past its end shows nothing to fetch, and the person asks again. Needs a `QueryClientProvider`.
 */
export function RequestedFiles({
  queryKey,
  list,
  request,
  download,
  title,
  requestLabel,
  hint,
  noteLabel,
  limit = 5,
}: RequestedFilesProps) {
  const t = useT();
  const toast = useToast();
  const client = useQueryClient();
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [fetching, setFetching] = useState<string | null>(null);

  const files = useQuery({
    queryKey,
    queryFn: list,
    refetchInterval: (query) => pollInterval(query.state.data ?? []),
  });

  const ask = useMutation({
    mutationFn: () => request(note.trim() || undefined),
    onSuccess: async () => {
      setProblem(null);
      setNote("");
      toast(t("shared.requestedFiles.requested"));
      await client.invalidateQueries({ queryKey });
    },
    onError: (error) =>
      setProblem(getErrorMessage(error, t("shared.requestedFiles.requestFailed"))),
  });

  const fetchFile = async (file: RequestedFile) => {
    setProblem(null);
    setFetching(file.id);
    try {
      await download(file);
    } catch (error) {
      setProblem(getErrorMessage(error, t("shared.requestedFiles.downloadFailed")));
    } finally {
      setFetching(null);
    }
  };

  const rows = (files.data ?? []).slice(0, limit);
  const building = rows.some((file) => file.status === "pending" && !isStalled(file));

  return (
    <Panel p={18} data-requested-files>
      <Eyebrow mb={8}>{title}</Eyebrow>
      {hint ? (
        <Text fz={12.5} c="var(--bb-dim)" mb={10}>
          {hint}
        </Text>
      ) : null}
      <Stack gap={8}>
        {noteLabel ? (
          <TextInput
            size="xs"
            aria-label={noteLabel}
            placeholder={noteLabel}
            value={note}
            maxLength={255}
            onChange={(event) => setNote(event.currentTarget.value)}
          />
        ) : null}
        <Button
          variant="default"
          size="xs"
          loading={ask.isPending}
          disabled={building}
          onClick={() => ask.mutate()}
        >
          {requestLabel}
        </Button>
      </Stack>
      {problem ? (
        <Text fz={12.5} c="var(--bb-bad-strong)" mt={8} role="alert">
          {problem}
        </Text>
      ) : null}
      <Stack gap={10} mt={rows.length > 0 ? 14 : 0}>
        {rows.map((file) => (
          <RequestedFileRow
            key={file.id}
            file={file}
            busy={fetching === file.id}
            onDownload={() => void fetchFile(file)}
          />
        ))}
      </Stack>
    </Panel>
  );
}

function RequestedFileRow({
  file,
  busy,
  onDownload,
}: {
  file: RequestedFile;
  busy: boolean;
  onDownload: () => void;
}) {
  const t = useT();
  const live = canDownload(file);
  const size = formatFileSize(file.bytes);

  let state: string;
  if (file.status === "failed") state = t("shared.requestedFiles.failed");
  else if (file.status === "pending")
    state = isStalled(file)
      ? t("shared.requestedFiles.stalled")
      : t("shared.requestedFiles.pending");
  else if (isExpired(file)) state = t("shared.requestedFiles.expired");
  else state = t("shared.requestedFiles.ready");

  return (
    <Group
      justify="space-between"
      align="center"
      wrap="nowrap"
      gap={10}
      data-requested-file={file.status}
    >
      <div style={{ minWidth: 0 }}>
        <Group gap={6} wrap="nowrap">
          {file.status === "pending" && !isStalled(file) ? <Loader size={12} /> : null}
          <Text fz={13} fw={500}>
            {state}
            {size && live ? ` · ${size}` : ""}
          </Text>
        </Group>
        {live && file.expiresAt ? (
          <Text fz={12} c="var(--bb-dim)">
            {t("shared.requestedFiles.until", { date: formatDateTime(file.expiresAt) })}
          </Text>
        ) : null}
      </div>
      {live ? (
        <Button size="xs" variant="default" loading={busy} onClick={onDownload}>
          {t("shared.requestedFiles.download")}
        </Button>
      ) : null}
    </Group>
  );
}
