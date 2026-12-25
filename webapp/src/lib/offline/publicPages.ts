import { paths } from "@/paths";

/**
 * The screens a person reaches before signing in: sign-in, registration, the password and verification
 * screens, and the page an invitation's link opens. A notice about the installed app (it now works offline)
 * means nothing to someone who has not got into the app yet, so it is held back on these.
 */
const PUBLIC_PAGES: readonly string[] = [
  paths.signin,
  paths.acceptInvite,
  "/register",
  "/forgot-password",
  "/reset-password",
  "/verify-email",
];

/**
 * Whether `pathname` is one of the public screens. `base` is the prefix the app is served under (`/admin/`):
 * it is taken off first, and a trailing slash is ignored.
 */
export function isPublicPage(pathname: string, base = "/"): boolean {
  const prefix = base.startsWith("/") ? base.replace(/\/+$/, "") : "";
  const inside = prefix && pathname.startsWith(prefix) ? pathname.slice(prefix.length) : pathname;
  const clean = `/${inside.split("/").filter(Boolean).join("/")}`;
  return PUBLIC_PAGES.includes(clean);
}
