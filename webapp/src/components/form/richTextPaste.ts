/**
 * Pasted HTML with each table turned into lines, since the rich text holds no tables: one paragraph per row, so a
 * spec sheet copied from a page or a search answer never runs together into one line. A row of a label and its value
 * reads "**label** : value" (more cells follow, split by " | "); a heading row is bold; a row of one cell is that cell.
 */
export function tablesAsLines(html: string): string {
  if (!/<table/i.test(html)) return html;
  const doc = new DOMParser().parseFromString(html, "text/html");
  // Innermost first, so a table inside a cell is already lines when its cell is read.
  const tables = Array.from(doc.querySelectorAll("table")).reverse();
  for (const table of tables) {
    const lines: HTMLElement[] = [];
    for (const row of Array.from(table.querySelectorAll("tr"))) {
      if (row.closest("table") !== table) continue;
      const cells = Array.from(row.children).filter((c) => /^(TD|TH)$/.test(c.tagName));
      const parts = cells
        .map((c) => c.innerHTML.trim())
        .filter((h) => h.replace(/<[^>]*>|&nbsp;|\s/g, "") !== "");
      if (!parts.length) continue;
      const p = doc.createElement("p");
      const heading = cells.every((c) => c.tagName === "TH");
      if (heading || parts.length === 1) {
        p.innerHTML = heading ? `<strong>${parts.join(" | ")}</strong>` : (parts[0] ?? "");
      } else {
        const [label, ...rest] = parts;
        p.innerHTML = `<strong>${label}</strong> : ${rest.join(" | ")}`;
      }
      lines.push(p);
    }
    table.replaceWith(...lines);
  }
  return doc.body.innerHTML;
}
