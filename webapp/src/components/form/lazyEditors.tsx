import { lazy, Suspense } from "react";
import type { FieldValues } from "react-hook-form";
import { FormSkeleton } from "../page/Skeletons";
import type { MarkdownInputProps } from "./MarkdownInput";
import type { RichTextInputProps } from "./RichTextInput";
import type { RHFBaseProps } from "./rhfBase";

/**
 * The rich-text and markdown editors, loaded when a form first draws one. The editor library is the heaviest
 * part of the app and most screens have no such field, so the engine's input registries point here and the
 * first load stays small. Use these (not `RichTextInput` / `MarkdownInput` directly) wherever a screen may
 * show an editor without always needing it.
 */
const RichText = lazy(async () => ({
  default: (await import("./RichTextInput")).RHFRichTextInput,
}));
const Markdown = lazy(async () => ({
  default: (await import("./MarkdownInput")).RHFMarkdownInput,
}));
const Plain = lazy(async () => ({ default: (await import("./MarkdownInput")).MarkdownInput }));

type RichTextProps<T extends FieldValues> = RHFBaseProps<T> &
  Omit<RichTextInputProps, "value" | "onChange" | "error">;
type MarkdownProps<T extends FieldValues> = RHFBaseProps<T> &
  Omit<MarkdownInputProps, "value" | "onChange" | "onBlur" | "error">;

/** `RHFRichTextInput`, fetched on first use. */
export function LazyRHFRichTextInput<T extends FieldValues>(props: RichTextProps<T>) {
  return (
    <Suspense fallback={<FormSkeleton fields={1} />}>
      <RichText {...(props as RichTextProps<FieldValues>)} />
    </Suspense>
  );
}

/** `RHFMarkdownInput`, fetched on first use. */
export function LazyRHFMarkdownInput<T extends FieldValues>(props: MarkdownProps<T>) {
  return (
    <Suspense fallback={<FormSkeleton fields={1} />}>
      <Markdown {...(props as MarkdownProps<FieldValues>)} />
    </Suspense>
  );
}

/** `MarkdownInput` (a controlled value, no form binding), fetched on first use. */
export function LazyMarkdownInput(props: MarkdownInputProps) {
  return (
    <Suspense fallback={<FormSkeleton fields={1} />}>
      <Plain {...props} />
    </Suspense>
  );
}
