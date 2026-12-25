/**
 * Whether this build offers the list menu's "Import from a file" and "Export to a file". Each opens the engine's
 * dialog over the list (`crud/transfer`): Export reads the rows through the list's own wire and writes .xlsx or
 * .csv in the browser; Import sends the file's rows to the resource's import routes, and is offered only on a
 * resource that says its service takes them (`imports: true`). Both are off until a build turns them on.
 */
export interface TransferPages {
  import: boolean;
  /**
   * `true` for every list, or a rule naming the resources whose rows may leave as a file (a product that keeps
   * people's details off spreadsheets exports only its catalogue).
   */
  export: boolean | ((resource: string) => boolean);
}

let pages: TransferPages = { import: false, export: false };

/** Say which transfer pages this build serves. Call it once, where the routes are added. */
export function setTransferPages(next: Partial<TransferPages>): void {
  pages = { ...pages, ...next };
}

/** The transfer pages this build serves. */
export function transferPages(): Readonly<TransferPages> {
  return pages;
}

/** Whether the list of `resource` offers "Export to a file". */
export function exportsResource(resource: string): boolean {
  const rule = pages.export;
  return typeof rule === "function" ? rule(resource) : rule;
}
