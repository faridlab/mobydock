/**
 * Names in sentence case.
 *
 * The schema names things in Title Case ("Sales Invoice", "Is Group", "Utm
 * Source"), and a screen that prints them as they come reads like a form
 * generator rather than a sentence. Every name a screen shows passes through
 * here: the first word capitalised, the rest lower case, and the words that are
 * always written one way (UTM, NPWP, WhatsApp) written that way wherever they
 * fall, so lowering a name never turns "POS" into "pos".
 *
 * Pure and framework-free.
 */

/** Words with one fixed spelling, keyed by their lower-case form. */
const FIXED: Record<string, string> = {
  api: "API",
  bic: "BIC",
  bpjs: "BPJS",
  csv: "CSV",
  ean: "EAN",
  gl: "GL",
  hr: "HR",
  iban: "IBAN",
  id: "ID",
  ip: "IP",
  kpi: "KPI",
  mpn: "MPN",
  nik: "NIK",
  nip: "NIP",
  npwp: "NPWP",
  otp: "OTP",
  pdf: "PDF",
  pkwt: "PKWT",
  pkwtt: "PKWTT",
  pos: "POS",
  pph: "PPh",
  ppn: "PPN",
  ptkp: "PTKP",
  qr: "QR",
  qris: "QRIS",
  sku: "SKU",
  sla: "SLA",
  sms: "SMS",
  sni: "SNI",
  swift: "SWIFT",
  uom: "UoM",
  url: "URL",
  utm: "UTM",
  vat: "VAT",
  whatsapp: "WhatsApp",
};

function words(text: string): string[] {
  const out = text.trim().split(/\s+/).filter(Boolean);
  // "Phone No", "Whatsapp No": the abbreviation reads as a number field.
  if (out.length > 1 && out[out.length - 1].toLowerCase() === "no") out[out.length - 1] = "number";
  return out;
}

/**
 * A word in its fixed spelling, else lower case. A word with a capital past its
 * first letter is an acronym or a name someone wrote on purpose (THR, PPh) and
 * keeps its case.
 */
function word(w: string): string {
  const fixed = FIXED[w.toLowerCase()];
  if (fixed) return fixed;
  return /[A-Z]/.test(w.slice(1)) ? w : w.toLowerCase();
}

/** "Sales Invoice" → "Sales invoice", "Utm Source" → "UTM source", "Pos Invoices" → "POS invoices". */
export function sentenceCase(text: string): string {
  const out = words(text).map(word);
  if (out.length && out[0] === out[0].toLowerCase()) {
    out[0] = out[0].charAt(0).toUpperCase() + out[0].slice(1);
  }
  return out.join(" ");
}

/** The same name inside a sentence: "New sales invoice", "Search POS invoices…". */
export function midSentence(text: string): string {
  return words(text).map(word).join(" ");
}

/** "a" or "an" before a name, by its first sound as spelled: "an expense", "a journal". */
export function article(name: string): "a" | "an" {
  return /^[aeiou]/i.test(name.trim()) ? "an" : "a";
}

/**
 * The one-thing form of an English plural, by its ending: "Categories" → "Category", "Addresses" → "Address",
 * "Pre-orders" → "Pre-order". Only for a name a person wrote as a plural and gave no singular for; a word it
 * cannot read ("Compatibility", "Staff") comes back as it is.
 */
export function singularOf(plural: string): string {
  const s = plural.trim();
  if (/ies$/i.test(s)) return s.replace(/ies$/i, (m) => (m === "IES" ? "Y" : "y"));
  if (/(ss|us|is)$/i.test(s)) return s;
  if (/(sses|xes|ches|shes)$/i.test(s)) return s.slice(0, -2);
  if (/s$/i.test(s)) return s.slice(0, -1);
  return s;
}
