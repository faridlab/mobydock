import { Textarea } from "@mantine/core";
import { useT } from "@/lib/i18n";
import s from "./reasonField.module.css";

/**
 * The reason box a verb dialog asks for, with the action's ready-made reasons (`reasons`) as chips over it: picking
 * one fills the box, and the box can still be edited. Shared by a record's dialog and the selection bar's.
 */
export function ReasonField({
  value,
  onChange,
  required,
  presets,
  id = "record-action-reason",
}: {
  value: string;
  onChange: (v: string) => void;
  required: boolean;
  /** Message keys or plain text. */
  presets?: readonly string[];
  id?: string;
}) {
  const tr = useT();
  const words = (p: string) => tr(p as Parameters<typeof tr>[0]);
  return (
    <div className={s.field}>
      <Textarea
        id={id}
        label={tr("actions.run.reason")}
        withAsterisk={required}
        description={required ? tr("actions.run.reasonRequired") : tr("actions.run.reasonOptional")}
        autosize
        minRows={3}
        value={value}
        onChange={(e) => onChange(e.currentTarget.value)}
      />
      {presets?.length ? (
        <div className={s.presets}>
          {presets.map((p) => {
            const text = words(p);
            return (
              <button
                key={p}
                type="button"
                className={s.preset}
                data-on={value.trim() === text || undefined}
                onClick={() => onChange(text)}
              >
                {text}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
