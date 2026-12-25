import { afterEach, describe, expect, it } from "vitest";
import { readCspNonce } from "./cspNonce";

const tag = (nonce: string) => {
  const m = document.createElement("meta");
  m.setAttribute("property", "csp-nonce");
  m.nonce = nonce;
  document.head.appendChild(m);
  return m;
};

describe("readCspNonce", () => {
  afterEach(() => {
    for (const m of document.head.querySelectorAll('meta[property="csp-nonce"]')) m.remove();
  });

  it("is undefined when the page carries no nonce tag", () => {
    expect(readCspNonce()).toBeUndefined();
  });

  it("reads the nonce the host wrote into the page", () => {
    tag("abc123==");
    expect(readCspNonce()).toBe("abc123==");
  });

  it("treats an unreplaced build placeholder as no nonce", () => {
    tag("__CSP_NONCE__");
    expect(readCspNonce()).toBeUndefined();
  });
});
