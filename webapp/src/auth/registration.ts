/**
 * Whether people may sign themselves up on this webapp's own register page.
 *
 * A product whose accounts are made somewhere else (a platform that opens the workspace and its owner) closes it:
 * the sign-in page then offers no "Register" link and `/register` leads to the sign-in page. The answer may be a
 * function, read each time, for a product that learns it from the host it runs on. Open by default.
 */
let open: boolean | (() => boolean) = true;

/** Open or close the register page; a function is read each time it is asked. */
export function setRegistration(next: boolean | (() => boolean)): void {
  open = next;
}

/** Whether the register page is offered now. */
export function registrationOpen(): boolean {
  return typeof open === "function" ? open() : open;
}

/**
 * Where the terms a person accepts on the register page are read: a product's own terms page. Without one the
 * checkbox names the terms in plain words.
 */
let termsUrl: string | null = null;

/** Link the register page's terms to `url`, which opens in a new tab. */
export function setTermsUrl(url: string | null): void {
  termsUrl = url;
}

/** Where the terms are read, if the product said. */
export const getTermsUrl = (): string | null => termsUrl;
