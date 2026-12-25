import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { setLocale } from "@/lib/i18n";
import {
  bankAccountSchema,
  cronSchema,
  emailSchema,
  ensureHttps,
  formatBankAccount,
  formatNPWP,
  formatPlate,
  hexColorSchema,
  ipv4Schema,
  nameSchema,
  nikSchema,
  normalizeHandle,
  npwpSchema,
  parsePercentage,
  passwordStrength,
  percentageSchema,
  plateSchema,
  postalCodeSchema,
  timeSchema,
  urlSchema,
  validateEmail,
  validateIpv4,
  validateNik,
  validateNpwp,
  validatePlate,
  validatePostalCode,
  validateTime,
  weightSchema,
  zodValidator,
} from "./validators";

describe("format helpers", () => {
  it("formatNPWP masks progressively up to 15 digits", () => {
    expect(formatNPWP("012345678901234")).toBe("01.234.567.8-901.234");
    expect(formatNPWP("0123")).toBe("01.23");
    expect(formatNPWP("99.999")).toBe("99.999");
  });

  it("formatPlate uppercases and spaces the parts", () => {
    expect(formatPlate("b1234abc")).toBe("B 1234 ABC");
    expect(formatPlate("AB123XY")).toBe("AB 123 XY");
  });

  it("formatBankAccount groups in 4s", () => {
    expect(formatBankAccount("1234567890")).toBe("1234 5678 90");
  });

  it("ensureHttps only prefixes when scheme is missing", () => {
    expect(ensureHttps("example.com")).toBe("https://example.com");
    expect(ensureHttps("http://x.com")).toBe("http://x.com");
    expect(ensureHttps("")).toBe("");
  });

  it("normalizeHandle lowercases and strips @", () => {
    expect(normalizeHandle("@JohnDoe")).toBe("johndoe");
  });

  it("parsePercentage clamps 0–100 with 2 decimals", () => {
    expect(parsePercentage(150)).toBe(100);
    expect(parsePercentage(-5)).toBe(0);
    expect(parsePercentage(12.345)).toBe(12.35);
  });
});

describe("validators", () => {
  it("email", () => {
    expect(validateEmail("a@b.co")).toBeNull();
    expect(validateEmail("nope")).not.toBeNull();
  });

  it("nik = 16 digits", () => {
    expect(validateNik("3174012345678901")).toBeNull();
    expect(validateNik("123")).not.toBeNull();
  });

  it("npwp = masked 15 digits", () => {
    expect(validateNpwp("01.234.567.8-901.234")).toBeNull();
    expect(validateNpwp("01234567890")).not.toBeNull();
  });

  it("plate", () => {
    expect(validatePlate("B 1234 ABC")).toBeNull();
    expect(validatePlate("1234")).not.toBeNull();
  });

  it("postal = 5 digits", () => {
    expect(validatePostalCode("40123")).toBeNull();
    expect(validatePostalCode("4012")).not.toBeNull();
  });

  it("time = HH:MM 24h", () => {
    expect(validateTime("23:59")).toBeNull();
    expect(validateTime("24:00")).not.toBeNull();
  });

  it("ipv4 with octet range", () => {
    expect(validateIpv4("192.168.0.1")).toBeNull();
    expect(validateIpv4("999.0.0.1")).not.toBeNull();
  });
});

describe("passwordStrength", () => {
  it("tiers by length + character classes", () => {
    expect(passwordStrength("").score).toBe(0);
    expect(passwordStrength("abc").score).toBe(1);
    expect(passwordStrength("abc123").score).toBe(2);
    expect(passwordStrength("Abc12345").score).toBe(3);
    expect(passwordStrength("Abcd1234!@").score).toBe(4);
    expect(passwordStrength("Abcd1234!@").label).toBe("strong");
  });
});

describe("zodValidator's wording", () => {
  afterEach(() => setLocale("en"));

  it("keeps a message the schema wrote itself", () => {
    const own = zodValidator(z.string().min(3, "Too short, friend"));
    setLocale("id");
    expect(own("ab")).toBe("Too short, friend");
  });

  it("words the shared format checks in the language in use when they fail", () => {
    expect(validateEmail("nope")).toBe("Invalid email address");
    setLocale("id");
    expect(validateEmail("nope")).toBe("Alamat email tidak valid");
    setLocale("en");
    expect(validateEmail("nope")).toBe("Invalid email address");
  });

  it("words every shared schema in both languages, by the check that failed", () => {
    const cases: [string, (v: unknown) => string | null, unknown, string, string][] = [
      ["url", zodValidator(urlSchema), "x", "Invalid URL", "URL tidak valid"],
      ["name short", zodValidator(nameSchema), "a", "At least 2 characters", "Minimal 2 karakter"],
      [
        "name chars",
        zodValidator(nameSchema),
        "ab1",
        "Letters, spaces, and . ' - only",
        "Hanya huruf, spasi, dan . ' -",
      ],
      ["nik", zodValidator(nikSchema), "1", "NIK must be 16 digits", "NIK harus 16 digit"],
      ["npwp", zodValidator(npwpSchema), "1", "NPWP must be 15 digits", "NPWP harus 15 digit"],
      ["plate", zodValidator(plateSchema), "1", "Format: B 1234 ABC", "Format: B 1234 ABC"],
      [
        "postal",
        zodValidator(postalCodeSchema),
        "1",
        "Postal code must be 5 digits",
        "Kode pos harus 5 digit",
      ],
      [
        "bank",
        zodValidator(bankAccountSchema),
        "123",
        "Account number must be 10–16 digits",
        "Nomor rekening harus 10–16 digit",
      ],
      ["percent low", zodValidator(percentageSchema), -1, "Min 0", "Minimal 0"],
      ["percent high", zodValidator(percentageSchema), 101, "Max 100", "Maksimal 100"],
      ["weight low", zodValidator(weightSchema), 0, "Min 0.1 kg", "Minimal 0,1 kg"],
      ["weight high", zodValidator(weightSchema), 51, "Max 50 kg", "Maksimal 50 kg"],
      [
        "weight decimals",
        zodValidator(weightSchema),
        1.234,
        "At most 2 decimals",
        "Maksimal 2 desimal",
      ],
      ["time", zodValidator(timeSchema), "99", "Use HH:MM (24-hour)", "Pakai JJ:MM (24 jam)"],
      ["ip", zodValidator(ipv4Schema), "x", "Invalid IP", "IP tidak valid"],
      [
        "ip octet",
        zodValidator(ipv4Schema),
        "999.0.0.1",
        "Each octet must be 0–255",
        "Setiap oktet harus 0–255",
      ],
      ["hex", zodValidator(hexColorSchema), "zz", "Use #RRGGBB", "Pakai #RRGGBB"],
      [
        "cron",
        zodValidator(cronSchema),
        "* *",
        "Cron needs 5 or 6 fields",
        "Cron butuh 5 atau 6 kolom",
      ],
    ];
    for (const [name, check, value, english, indonesian] of cases) {
      setLocale("en");
      expect(check(value), `${name} (en)`).toBe(english);
      setLocale("id");
      expect(check(value), `${name} (id)`).toBe(indonesian);
    }
  });

  it("leaves a value of the wrong type to the table's wording", () => {
    setLocale("id");
    expect(zodValidator(emailSchema)(5)).toBe("Kolom ini harus berupa teks");
  });

  it("words Zod's stock English in the language of the screen", () => {
    const amount = zodValidator(z.number().min(5).max(9));
    setLocale("en");
    expect(amount(2)).toBe("This field must be at least 5");
    expect(amount(undefined)).toBe("Required");
    setLocale("id");
    expect(amount(2)).toBe("Kolom ini minimal 5");
    expect(amount(undefined)).toBe("Wajib diisi");
  });

  it("still lets a blank pass when optional, and a good value always", () => {
    expect(zodValidator(z.number(), true)("")).toBeNull();
    expect(zodValidator(z.number())(3)).toBeNull();
  });
});
