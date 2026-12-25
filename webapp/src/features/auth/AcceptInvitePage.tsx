import { Alert, Anchor, Button, PasswordInput, TextInput } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { useAuth } from "@/auth/AuthProvider";
import { LoadError } from "@/components/LoadError";
import type { InvitationPreview } from "@/lib/api/adapters/types";
import { api, toApiError } from "@/lib/api/client";
import { formatDate } from "@/lib/format";
import { type MessageKey, useLocale, useT } from "@/lib/i18n";
import { acceptingPeopleAdapter, roleLabel } from "@/people/config";
import { codeOf } from "@/people/rules";
import { AuthCard } from "./AuthCard";

/** Why a link cannot be used, each with its own words. */
type GoneKind = "gone" | "sender" | "expired" | "used" | "full" | "slow";

/** The reason an answer to the link means it cannot be used, or null when it is some other failure. */
export function whyGone(error: unknown): GoneKind | null {
  const e = toApiError(error);
  const code = codeOf(error);
  if (code === "invitation_expired") return "expired";
  if (code === "invitation_already_used") return "used";
  if (code === "invitation_sender_not_allowed") return "sender";
  if (code === "limit_reached" || e.status === 402) return "full";
  if (code === "invitation_not_found" || e.status === 404) return "gone";
  if (e.status === 429) return "slow";
  return null;
}

/**
 * The one page this app shows before sign-in that is not about signing in: the invited person lands here from the
 * link in their email. It reads what the link names, then takes one of three paths: signed in as the invited
 * account (one button), an account that exists (its password), no account yet (a name and a password). Every way
 * the link can fail has its own words.
 *
 * The token is the only secret in the address. The page reads it once, takes it out of the address bar and the
 * history entry, asks browsers not to send a Referer from here, and keeps it in memory for the two calls it makes.
 */
export function AcceptInvitePage() {
  const search = useSearch({ strict: false }) as { token?: string };
  const [token] = useState<string | null>(() =>
    typeof search.token === "string" && search.token ? search.token : null,
  );
  useReadOnce(token);
  return <AcceptInvite token={token} />;
}

/** Take the token out of the address, and tell browsers to send no Referer while this page is open. */
function useReadOnce(token: string | null) {
  useEffect(() => {
    if (token === null) return;
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has("token")) {
        url.searchParams.delete("token");
        window.history.replaceState(window.history.state, "", url);
      }
    } catch {
      /* an address the page cannot rewrite: leave it */
    }
  }, [token]);
  useEffect(() => {
    const meta = document.createElement("meta");
    meta.name = "referrer";
    meta.content = "no-referrer";
    document.head.appendChild(meta);
    return () => {
      meta.remove();
    };
  }, []);
}

/** The page below the address handling: given the token (or none), it does the rest. */
export function AcceptInvite({ token }: { token: string | null }) {
  const t = useT();
  const language = useLocale();
  const { user, status, adopt, logout } = useAuth();
  const navigate = useNavigate();
  const adapter = acceptingPeopleAdapter();
  const [preview, setPreview] = useState<InvitationPreview | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const [reload, setReload] = useState(0);
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The invitation is taken: the link is spent now, so it is not read again while the session starts.
  const [joined, setJoined] = useState(false);

  // Read what the link names once the session is known, because a signed-in caller is told whether it is theirs.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `reload` re-reads after a sign-out
  useEffect(() => {
    if (token === null || !adapter || status === "loading" || joined) return;
    let live = true;
    setPreview(null);
    setFailure(null);
    adapter
      .preview(api, token)
      .then((p) => live && setPreview(p))
      .catch((err) => live && setFailure(err));
    return () => {
      live = false;
    };
  }, [token, status, reload, joined]);

  const signedIn = status === "authenticated" && user !== null;
  const done = useCallback(
    async (storeName: string) => {
      notifications.show({
        color: "teal",
        message: t("people.accept.joined", { store: storeName }),
      });
      await navigate({ to: "/", replace: true });
    },
    [navigate, t],
  );

  if (!adapter) return <Gone kind="gone" />;
  if (token === null) {
    return (
      <AuthCard title={t("people.accept.titleBare")}>
        <p>{t("people.accept.noToken")}</p>
      </AuthCard>
    );
  }
  if (failure) {
    const kind = whyGone(failure);
    if (kind) return <Gone kind={kind} />;
    return (
      <AuthCard title={t("people.accept.titleBare")}>
        <LoadError
          error={failure}
          what={t("people.accept.titleBare")}
          onRetry={() => setReload((n) => n + 1)}
        />
      </AuthCard>
    );
  }
  if (joined) {
    return (
      <AuthCard title={t("people.accept.titleBare")}>
        <p role="status">{t("people.accept.joining")}</p>
      </AuthCard>
    );
  }
  if (!preview) {
    return (
      <AuthCard title={t("people.accept.titleBare")}>
        <p role="status">{t("people.accept.checking")}</p>
      </AuthCard>
    );
  }

  const role = roleLabel(preview.role, language);
  const mismatch = signedIn && !preview.signedInMatches;
  const mode: "signedIn" | "existing" | "new" =
    signedIn && preview.signedInMatches ? "signedIn" : preview.accountExists ? "existing" : "new";

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!adapter || !preview || token === null) return;
    setProblem(null);
    const wrong: Record<string, string> = {};
    if (mode === "new") {
      if (!name.trim()) wrong.name = t("auth.nameRequired");
      if (password.length < 8) wrong.password = t("auth.passwordMin", { min: 8 });
      else if (password !== confirm) wrong.confirm = t("people.accept.mismatch");
    } else if (mode === "existing" && password === "") {
      wrong.password = t("auth.passwordMin", { min: 1 });
    }
    setFields(wrong);
    if (Object.keys(wrong).length > 0) return;
    setBusy(true);
    try {
      const result = await adapter.accept(
        api,
        token,
        mode === "signedIn"
          ? {}
          : mode === "existing"
            ? { password }
            : { name: name.trim(), password, passwordConfirmation: confirm },
      );
      setJoined(true);
      try {
        await adopt(result.token);
      } catch (err) {
        // Joined, but the session could not be read: the link is spent, so the page says so and offers sign-in.
        setJoined(false);
        throw err;
      }
      await done(result.store?.name ?? preview.store.name);
    } catch (err) {
      const kind = whyGone(err);
      const code = codeOf(err);
      const api2 = toApiError(err);
      if (kind && kind !== "slow") setFailure(err);
      else if (code === "invalid_credentials")
        setFields({ password: t("people.accept.badPassword") });
      else if (api2.status === 422 && api2.fieldErrors?.password)
        setFields({ password: api2.fieldErrors.password });
      else if (api2.status === 422 && api2.fieldErrors?.name)
        setFields({ name: api2.fieldErrors.name });
      else setProblem(api2.status === 429 ? t("people.error.rate_limited") : api2.message);
    } finally {
      setBusy(false);
    }
  }

  async function switchAccount() {
    await logout();
    setReload((n) => n + 1);
  }

  const inviter = preview.inviterName;
  const title = preview.store.name
    ? t("people.accept.title", { store: preview.store.name })
    : t("people.accept.titleBare");
  const subtitle = inviter
    ? t("people.accept.sub", { inviter, role })
    : t("people.accept.subBare", { role });

  return (
    <AuthCard title={title} subtitle={subtitle}>
      <form onSubmit={submit} noValidate style={{ display: "grid", gap: 14 }}>
        <TextInput label={t("people.accept.email")} value={preview.email} readOnly />
        {mismatch ? (
          <Alert color="yellow" role="alert">
            <p style={{ margin: "0 0 10px" }}>
              {t("people.accept.wrongAccount", {
                current: user?.email ?? "",
                email: preview.email,
              })}
            </p>
            <Button variant="default" size="xs" onClick={switchAccount} type="button">
              {t("people.accept.signOut")}
            </Button>
          </Alert>
        ) : (
          <>
            {problem ? (
              <Alert color="red" role="alert">
                {problem}
              </Alert>
            ) : null}
            {mode === "signedIn" ? (
              <p style={{ margin: 0 }}>
                {t("people.accept.signedIn", { email: user?.email ?? "" })}
              </p>
            ) : mode === "existing" ? (
              <>
                <p style={{ margin: 0 }}>{t("people.accept.existing", { email: preview.email })}</p>
                <PasswordInput
                  label={t("people.accept.password")}
                  value={password}
                  onChange={(e) => setPassword(e.currentTarget.value)}
                  error={fields.password}
                  autoComplete="current-password"
                  data-autofocus
                />
                <Anchor component={Link} to="/forgot-password" size="sm">
                  {t("auth.login.forgot")}
                </Anchor>
              </>
            ) : (
              <>
                <p style={{ margin: 0 }}>{t("people.accept.new")}</p>
                <TextInput
                  label={t("people.accept.name")}
                  value={name}
                  onChange={(e) => setName(e.currentTarget.value)}
                  error={fields.name}
                  autoComplete="name"
                  data-autofocus
                />
                <PasswordInput
                  label={t("people.accept.passwordNew")}
                  value={password}
                  onChange={(e) => setPassword(e.currentTarget.value)}
                  error={fields.password}
                  autoComplete="new-password"
                />
                <PasswordInput
                  label={t("people.accept.confirm")}
                  value={confirm}
                  onChange={(e) => setConfirm(e.currentTarget.value)}
                  error={fields.confirm}
                  autoComplete="new-password"
                />
              </>
            )}
            <Button type="submit" fullWidth loading={busy}>
              {mode === "signedIn"
                ? t("people.accept.submit")
                : mode === "existing"
                  ? t("people.accept.submitExisting")
                  : t("people.accept.submitNew")}
            </Button>
            <small style={{ color: "var(--bb-dim)" }}>
              {t("people.accept.validUntil", { date: formatDate(preview.expiresAt) })}
            </small>
          </>
        )}
      </form>
    </AuthCard>
  );
}

/** A link that cannot be used, said in its own words, with the way on where there is one. */
function Gone({ kind }: { kind: GoneKind }) {
  const t = useT();
  return (
    <AuthCard
      title={t(`people.accept.${kind}.title` as MessageKey)}
      footer={
        kind === "used" ? (
          <Anchor component={Link} to="/login" fw={600}>
            {t("auth.login.title")}
          </Anchor>
        ) : undefined
      }
    >
      <p role="alert" data-gone={kind}>
        {t(`people.accept.${kind}.body` as MessageKey)}
      </p>
    </AuthCard>
  );
}
