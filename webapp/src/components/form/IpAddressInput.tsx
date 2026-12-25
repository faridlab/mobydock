import { TextInput, type TextInputProps } from "@mantine/core";
import type { FieldValues } from "react-hook-form";
import { type RHFBaseProps, useRHFField } from "./rhfBase";

/** IP address field (mobile IPAddressTextField). Validation via `ipv4Schema`. */
export type IpAddressInputProps = TextInputProps;

export function IpAddressInput(props: IpAddressInputProps) {
  return <TextInput placeholder="192.168.0.1" {...props} />;
}

export function RHFIpAddressInput<T extends FieldValues>({
  control,
  name,
  ...props
}: RHFBaseProps<T> & Omit<IpAddressInputProps, "value" | "onChange" | "error">) {
  return <IpAddressInput {...props} {...useRHFField(control, name)} />;
}
