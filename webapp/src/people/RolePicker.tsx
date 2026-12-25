import { Group, Radio, Stack } from "@mantine/core";
import { useLocale } from "@/lib/i18n";
import { orderRoles, roleDescription, roleLabel } from "./config";
import s from "./people.module.css";

/** The roles a person may be given, in the product's order, each with its one line on what it is for. */
export function RolePicker({
  roles,
  value,
  onChange,
  label,
  disabled,
}: {
  roles: readonly string[];
  value: string | null;
  onChange: (role: string) => void;
  label: string;
  disabled?: boolean;
}) {
  const language = useLocale();
  return (
    <Radio.Group value={value ?? ""} onChange={onChange} label={label}>
      <Stack gap={8} mt={8}>
        {orderRoles(roles).map((key) => {
          const hint = roleDescription(key, language);
          return (
            <Radio.Card
              key={key}
              value={key}
              className={s.roleOption}
              data-checked={value === key}
              disabled={disabled}
              radius={10}
              p={0}
            >
              <Group wrap="nowrap" align="flex-start" gap={12} p="10px 12px">
                <Radio.Indicator mt={2} />
                <div>
                  <div className={s.roleOptionName}>{roleLabel(key, language)}</div>
                  {hint ? <div className={s.roleOptionHint}>{hint}</div> : null}
                </div>
              </Group>
            </Radio.Card>
          );
        })}
      </Stack>
    </Radio.Group>
  );
}
