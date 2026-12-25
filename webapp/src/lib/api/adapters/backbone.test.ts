import ky from "ky";
import { describe, expect, it } from "vitest";
import {
  backboneSession,
  backboneWire,
  convertKeys,
  setBackboneCasing,
  setBackbonePasswordReset,
  setBackboneProfilePath,
  setBackboneSignInBase,
  setBackboneTwoFactorBase,
} from "./backbone";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("backbone wire", () => {
  it("sends bodies camelCase and leaves the URL alone", () => {
    const out = backboneWire.request({
      url: "http://x/api/v1/shop/widgets",
      init: { method: "POST", body: JSON.stringify({ unit_price: 3, nested_blob: { a_b: 1 } }) },
    });
    expect(out.url).toBe("http://x/api/v1/shop/widgets");
    // Shallow: the entity's own keys change, the contents of a value do not.
    expect(JSON.parse(String(out.init.body))).toEqual({ unitPrice: 3, nestedBlob: { a_b: 1 } });
  });

  it("sends a body that is not JSON as it is", () => {
    const out = backboneWire.request({ url: "u", init: { method: "POST", body: "not json" } });
    expect(out.init.body).toBe("not json");
  });

  it("reads entity data back as snake_case and leaves the envelope", async () => {
    const res = await backboneWire.response(
      json({ success: true, data: [{ unitPrice: 3 }], meta: { totalPages: 1 } }),
      { url: "u", init: {} },
    );
    expect(await res.json()).toEqual({
      success: true,
      data: [{ unit_price: 3 }],
      meta: { totalPages: 1 },
    });
  });

  it("hands an empty 204 back without a body", async () => {
    const res = await backboneWire.response(new Response(null, { status: 204 }), {
      url: "u",
      init: {},
    });
    expect(res.status).toBe(204);
    expect(await res.text()).toBe("");
  });

  it("converts only plain objects", () => {
    expect(convertKeys(new Date(0), (k) => k.toUpperCase())).toBeInstanceOf(Date);
    expect(convertKeys("a_b", (k) => k.toUpperCase())).toBe("a_b");
  });
});

describe("backbone session", () => {
  it("signs in with remember_me and reads the access token", async () => {
    let sent: unknown;
    const http = {
      post: (url: string, opts: { json: unknown }) => {
        sent = { url, json: opts.json };
        return { json: async () => ({ accessToken: "tok" }) };
      },
    };
    // biome-ignore lint/suspicious/noExplicitAny: a stand-in for the ky instance
    const token = await backboneSession.login(http as any, "a@b.c", "pw", true);
    expect(token).toBe("tok");
    expect(sent).toEqual({
      url: "api/v1/auth/login",
      json: { email: "a@b.c", password: "pw", remember_me: true },
    });
  });

  it("reduces the profile to the shared shape", async () => {
    const http = {
      get: () => ({
        json: async () => ({
          id: "u1",
          username: "ann",
          email: "a@b.c",
          full_name: null,
          roles: ["ADMIN"],
          permissions: ["user:read"],
          scopes: ["self"],
          default_scope: "self",
        }),
      }),
    };
    // biome-ignore lint/suspicious/noExplicitAny: a stand-in for the ky instance
    expect(await backboneSession.profile(http as any)).toEqual({
      id: "u1",
      name: "ann",
      email: "a@b.c",
      roles: ["ADMIN"],
      permissions: ["user:read"],
      scopes: ["self"],
      defaultScope: "self",
    });
  });
});

/** A ky instance over a fetch that answers each call in turn and records what was sent. */
function sapiens(...answers: Response[]) {
  const sent: { url: string; body: unknown }[] = [];
  const http = ky.create({
    prefix: "http://svc",
    retry: 0,
    fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = input instanceof Request ? input : new Request(input, init);
      sent.push({
        url: new URL(request.url).pathname,
        body: await request.json().catch(() => null),
      });
      const next = answers.shift();
      if (!next) throw new Error("no answer left");
      return next;
    },
  });
  return { http, sent };
}

describe("backbone two-factor sign-in (backbone-sapiens 0.19)", () => {
  it("reads the access token the gated router writes snake_case", async () => {
    const { http } = sapiens(json({ access_token: "tok", expires_in: 900 }));
    expect(await backboneSession.login(http, "a@b.c", "pw", false)).toBe("tok");
  });

  it("turns mfa_required into the code step, with no token", async () => {
    const { http } = sapiens(
      json({
        mfa_required: true,
        mfa_token: "mt-1",
        expires_in: 300,
        methods: ["totp", "backup_code"],
      }),
    );
    const out = await backboneSession.login(http, "a@b.c", "pw", false);
    expect(out).toMatchObject({ kind: "two-factor", challenge: "mt-1" });
    expect(typeof (out as { expiresAt?: string }).expiresAt).toBe("string");
  });

  it("turns 403 MFA_ENROLMENT_REQUIRED into an enrolment step", async () => {
    const { http } = sapiens(
      json(
        {
          error: "Two-factor sign-in must be set up before signing in",
          code: "MFA_ENROLMENT_REQUIRED",
          enrolment_required: true,
          mfa_token: "mt-2",
          expires_in: 600,
        },
        403,
      ),
    );
    expect(await backboneSession.login(http, "a@b.c", "pw", false)).toMatchObject({
      kind: "enrolment",
      challenge: "mt-2",
    });
  });

  it("keeps any other 403 a refusal", async () => {
    const { http } = sapiens(json({ error: "no", code: "FORBIDDEN" }, 403));
    await expect(backboneSession.login(http, "a@b.c", "pw", false)).rejects.toThrow();
  });

  it("signs in inside the grace and says when two-factor becomes required", async () => {
    const { http } = sapiens(
      json({ access_token: "tok", expires_in: 900, mfa_enrolment_due_at: "2027-01-06T00:00:00Z" }),
    );
    expect(await backboneSession.login(http, "a@b.c", "pw", false)).toEqual({
      kind: "signed-in",
      token: "tok",
      twoFactorDueAt: "2027-01-06T00:00:00Z",
    });
  });

  it("answers the code step with a code or a backup code", async () => {
    const { http, sent } = sapiens(json({ access_token: "t1" }), json({ access_token: "t2" }));
    const challenge = { kind: "two-factor", challenge: "mt-1" } as const;
    expect(await backboneSession.completeSignIn?.(http, challenge, { code: "123456" }, false)).toBe(
      "t1",
    );
    expect(
      await backboneSession.completeSignIn?.(
        http,
        challenge,
        { recoveryCode: "ABCDE-FGHJK" },
        false,
      ),
    ).toBe("t2");
    expect(sent).toEqual([
      { url: "/api/v1/auth/login/mfa", body: { mfa_token: "mt-1", code: "123456" } },
      { url: "/api/v1/auth/login/mfa", body: { mfa_token: "mt-1", backup_code: "ABCDE-FGHJK" } },
    ]);
  });

  it("enrols at sign-in: the secret, then a code confirms it and answers the backup codes once", async () => {
    const { http, sent } = sapiens(
      json({
        device_id: "d1",
        secret: "SECRET",
        otpauth_url: "otpauth://totp/Acme:a?secret=SECRET",
      }),
      json({ access_token: "t3", expires_in: 900, backup_codes: ["A1", "B2"] }),
    );
    const challenge = { kind: "enrolment", challenge: "mt-2" } as const;
    expect(await backboneSession.enrolAtSignIn?.start(http, challenge)).toEqual({
      secret: "SECRET",
      otpauthUrl: "otpauth://totp/Acme:a?secret=SECRET",
    });
    expect(await backboneSession.enrolAtSignIn?.confirm(http, challenge, "123456")).toEqual({
      token: "t3",
      recoveryCodes: ["A1", "B2"],
    });
    expect(sent).toEqual([
      { url: "/api/v1/auth/login/mfa/enrolment", body: { mfa_token: "mt-2" } },
      {
        url: "/api/v1/auth/login/mfa/enrolment/confirm",
        body: { mfa_token: "mt-2", code: "123456" },
      },
    ]);
  });

  it("sends the sign-in steps where the host mounts the gated auth router", async () => {
    setBackboneSignInBase("/auth/");
    try {
      const { http, sent } = sapiens(
        json({ mfa_required: true, mfa_token: "mt-9", expires_in: 300 }),
        json({ access_token: "t9" }),
      );
      const challenge = await backboneSession.login(http, "a@b.c", "pw", false);
      await backboneSession.completeSignIn?.(http, challenge as never, { code: "123456" }, false);
      expect(sent.map((call) => call.url)).toEqual(["/auth/login", "/auth/login/mfa"]);
    } finally {
      setBackboneSignInBase("api/v1/auth");
    }
  });

  it("names sapiens' refusal codes for the sign-in steps", () => {
    expect(backboneSession.twoFactorCodes).toEqual({
      invalid: "MFA_CODE_INVALID",
      locked: "MFA_DEVICE_LOCKED",
      expired: "MFA_CHALLENGE_INVALID",
      enrollmentRequired: "MFA_ENROLMENT_REQUIRED",
    });
  });
});

describe("backbone session on a host's own paths", () => {
  it("refreshes and signs out under the auth router's base too", async () => {
    expect(backboneSession.refreshPath?.()).toBe("api/v1/auth/refresh");
    setBackboneSignInBase("auth");
    try {
      expect(backboneSession.refreshPath?.()).toBe("auth/refresh");
      const { http, sent } = sapiens(new Response(null, { status: 202 }));
      await backboneSession.logout(http);
      expect(sent.map((call) => call.url)).toEqual(["/auth/logout"]);
    } finally {
      setBackboneSignInBase("api/v1/auth");
    }
  });

  it("reads a slim profile of its own: the display name and the masked address, roles and permissions absent", async () => {
    setBackboneProfilePath("/v1/me");
    try {
      const { http, sent } = sapiens(
        json({ id: "u-1", display_name: "Rina Staf", email_masked: "r***@example.test" }),
      );
      const profile = await backboneSession.profile(http);
      expect(sent.map((call) => call.url)).toEqual(["/v1/me"]);
      expect(profile).toEqual({
        id: "u-1",
        name: "Rina Staf",
        email: "r***@example.test",
        roles: [],
        permissions: undefined,
        scopes: undefined,
        defaultScope: undefined,
      });
    } finally {
      setBackboneProfilePath("api/v1/auth/me");
    }
  });

  it("offers no two-factor settings until the host names where they are", () => {
    expect(backboneSession.twoFactor).toBeUndefined();
  });

  it("answers the same adapter on every read of one base, and a new one for another base", () => {
    setBackboneTwoFactorBase("v1/me");
    try {
      const first = backboneSession.twoFactor;
      expect(first).toBeDefined();
      // A screen that lists the adapter among an effect's inputs must see it unchanged from one render to the next.
      expect(backboneSession.twoFactor).toBe(first);
      setBackboneTwoFactorBase("v1/other");
      const other = backboneSession.twoFactor;
      expect(other).not.toBe(first);
      expect(backboneSession.twoFactor).toBe(other);
    } finally {
      setBackboneTwoFactorBase(null);
    }
  });

  it("drives sapiens' self-service two-factor router, asking no password", async () => {
    setBackboneTwoFactorBase("v1/me");
    try {
      const adapter = backboneSession.twoFactor;
      expect(adapter?.passwordFree).toBe(true);
      expect(adapter?.codes?.invalid).toBe("MFA_CODE_INVALID");
      const { http, sent } = sapiens(
        json({ enrolled: false, enrolment_pending: false, backup_codes_remaining: 0 }),
        json({ device_id: "d", secret: "SECRET", otpauth_url: "otpauth://totp/x" }),
        json({ enrolled: true, backup_codes: ["A", "B"] }),
        json({ enrolled: true, enrolment_pending: false, backup_codes_remaining: 2 }),
        json({ backup_codes: ["C"] }),
        json({ enrolled: false }),
        json({ enrolled: false }),
      );
      if (!adapter) throw new Error("no adapter");
      expect(await adapter.status(http)).toEqual({
        enabled: false,
        confirmedAt: null,
        recoveryCodesLeft: 0,
      });
      expect(await adapter.enable(http, "")).toEqual({
        secret: "SECRET",
        otpauthUrl: "otpauth://totp/x",
      });
      expect(await adapter.confirm(http, "123456")).toEqual(["A", "B"]);
      expect((await adapter.status(http)).recoveryCodesLeft).toBe(2);
      expect(await adapter.regenerateRecoveryCodes(http, { password: "", code: "654321" })).toEqual(
        ["C"],
      );
      await adapter.disable(http, { password: "", code: "111111" });
      await adapter.disable(http, { password: "", recoveryCode: "ABCDE-FGHJK" });
      expect(sent).toEqual([
        { url: "/v1/me/mfa", body: null },
        { url: "/v1/me/mfa/enrolment", body: {} },
        { url: "/v1/me/mfa/enrolment/confirm", body: { code: "123456" } },
        { url: "/v1/me/mfa", body: null },
        { url: "/v1/me/mfa/backup-codes/regenerate", body: { code: "654321" } },
        { url: "/v1/me/mfa/disable", body: { code: "111111" } },
        { url: "/v1/me/mfa/disable", body: { backup_code: "ABCDE-FGHJK" } },
      ]);
    } finally {
      setBackboneTwoFactorBase(null);
    }
  });
});

describe("backbone wire with no casing bridge", () => {
  it("sends a request body and reads a response exactly as written", async () => {
    setBackboneCasing("none");
    try {
      const body = JSON.stringify({ unit_price: 3, nested_blob: { a_b: 1 }, camelKey: true });
      const out = backboneWire.request({
        url: "http://x/v1/scopes/s-1/widgets",
        init: { method: "PUT", body },
      });
      expect(out.url).toBe("http://x/v1/scopes/s-1/widgets");
      expect(out.init.body).toBe(body);

      const answered = json({ success: true, data: [{ unit_price: 3, camelKey: 1 }] });
      const res = await backboneWire.response(answered, out);
      expect(res).toBe(answered);
      expect(await res.json()).toEqual({ success: true, data: [{ unit_price: 3, camelKey: 1 }] });
    } finally {
      setBackboneCasing("bridge");
    }
    // Back on, the bridge converts again.
    const again = backboneWire.request({
      url: "u",
      init: { method: "POST", body: JSON.stringify({ unit_price: 1 }) },
    });
    expect(JSON.parse(String(again.init.body))).toEqual({ unitPrice: 1 });
  });
});

describe("backbone forgotten password (sapiens' public auth router)", () => {
  it("offers nothing until the host turns it on", () => {
    expect(backboneSession.forgotPassword).toBeUndefined();
    expect(backboneSession.resetPassword).toBeUndefined();
    expect(backboneSession.passwordReset).toBeUndefined();
  });

  it("asks for a mailed code and redeems it for the address, under the sign-in base", async () => {
    setBackbonePasswordReset(true);
    setBackboneSignInBase("auth");
    try {
      expect(backboneSession.passwordReset).toBe("code");
      const { http, sent } = sapiens(
        json({ message: "sent" }),
        new Response(null, { status: 202 }),
      );
      await backboneSession.forgotPassword?.(http, " ana@example.test ");
      await backboneSession.resetPassword?.(http, {
        token: "042917",
        email: "ana@example.test",
        password: "Baru12345",
        passwordConfirmation: "Baru12345",
      });
      expect(sent).toEqual([
        { url: "/auth/forgot-password", body: { email: "ana@example.test" } },
        {
          url: "/auth/reset-password",
          body: {
            email: "ana@example.test",
            token: "042917",
            new_password: "Baru12345",
            confirm_password: "Baru12345",
          },
        },
      ]);
    } finally {
      setBackbonePasswordReset(false);
      setBackboneSignInBase("api/v1/auth");
    }
  });
});
