import { Group, Stack, Text } from "@mantine/core";
import { useWatch } from "react-hook-form";
import type { CrudMoleculeProps } from "@/crud/types";
import { type MessageKey, useT } from "@/lib/i18n";
import { shortId } from "./ReferenceValue";

/**
 * Where a request came from: IP, client, device. Twelve security and audit entities
 * record this triple — `AuditLog`, `SecurityEvent`, `Session`, `MFADevice`,
 * `PasswordReset`, `AccessLog` among them.
 *
 * Always read-only. Its job is legibility: a raw user-agent string is 150 unreadable
 * characters in a table cell, so it is reduced to the browser and OS that matter, with
 * the full value on hover.
 *
 * Slots: `ip`, `user_agent`, `device_fingerprint`, `location`.
 */

/** The readable part of a user-agent: the last "Product/Version" token is the actual
 *  browser in almost every real string, since the legacy Mozilla/AppleWebKit prefixes
 *  are shared by everything. */
export function summariseUserAgent(ua: unknown): string | undefined {
  if (typeof ua !== "string" || !ua.trim()) return undefined;
  const os = /Windows NT|Mac OS X|Android|iPhone|iPad|Linux/.exec(ua)?.[0];
  const tokens = [...ua.matchAll(/([A-Za-z]+)\/(\d+)[\d.]*/g)].map((m) => `${m[1]} ${m[2]}`);
  const skip = new Set(["Mozilla", "AppleWebKit", "KHTML", "Gecko", "Safari", "Version"]);
  const browser = [...tokens].reverse().find((t) => !skip.has(t.split(" ")[0])) ?? tokens.at(-1);
  return [browser, os].filter(Boolean).join(" · ") || ua.slice(0, 40);
}

export function RequestContext({ control, bind }: CrudMoleculeProps) {
  const t = useT();
  const [ip, ua, fp, location] = useWatch({
    control,
    name: [
      bind.ip ?? "",
      bind.user_agent ?? "",
      bind.device_fingerprint ?? "",
      bind.location ?? "",
    ],
  }) as unknown[];

  const rows: [MessageKey, string][] = [];
  const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
  const ipStr = str(ip);
  const locStr = str(location);
  if (ipStr) rows.push(["inputs.request.ip", locStr ? `${ipStr} · ${locStr}` : ipStr]);
  else if (locStr) rows.push(["inputs.request.location", locStr]);
  const uaStr = summariseUserAgent(ua);
  if (uaStr) rows.push(["inputs.request.client", uaStr]);
  const fpStr = str(fp);
  if (fpStr) rows.push(["inputs.request.device", shortId(fpStr)]);

  if (!rows.length) return null;
  return (
    <Stack gap={2}>
      {rows.map(([label, value]) => (
        <Group key={label} gap="xs" wrap="nowrap">
          <Text size="xs" c="dimmed" w={56} style={{ flexShrink: 0 }}>
            {t(label)}
          </Text>
          <Text size="xs" title={label === "inputs.request.client" ? String(ua) : value}>
            {value}
          </Text>
        </Group>
      ))}
    </Stack>
  );
}
