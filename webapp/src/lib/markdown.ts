/**
 * MARKDOWN READ SAFELY: a small parser from Markdown text to a tree of blocks and inline runs, for a screen to draw
 * with its own elements. Nothing in the text is ever treated as HTML: a `<script>` in it is the text "<script>",
 * drawn as such. That is the whole point of parsing here rather than converting to HTML and sanitizing it.
 *
 * It reads what people write in a description or a page: headings, paragraphs with their line breaks, bulleted and
 * numbered lists, quotes, tables, rules, code, bold, italic, inline code and links. A link keeps its address only
 * when it is a web, mail or phone address or a path on the site; any other address (`javascript:`) leaves its words.
 * Nested lists are read flat.
 */

export type Inline =
  | { type: "text"; value: string }
  | { type: "strong"; children: Inline[] }
  | { type: "em"; children: Inline[] }
  | { type: "code"; value: string }
  | { type: "link"; href: string; children: Inline[] }
  | { type: "break" };

export type Block =
  | { type: "heading"; level: 1 | 2 | 3; children: Inline[] }
  | { type: "paragraph"; children: Inline[] }
  | { type: "list"; ordered: boolean; start: number; items: Inline[][] }
  | { type: "quote"; children: Block[] }
  | { type: "table"; head: Inline[][]; rows: Inline[][][] }
  | { type: "code"; value: string }
  | { type: "rule" };

const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const BULLET = /^\s*[-*+•]\s+(.*)$/;
const ORDERED = /^\s*(\d{1,9})[.)]\s+(.*)$/;
const QUOTE = /^\s*>\s?(.*)$/;
const RULE = /^\s*(?:(?:\*\s*){3,}|(?:-\s*){3,}|(?:_\s*){3,})$/;
const FENCE = /^\s*(```|~~~)/;
const TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

/** An address a link may keep: the web, mail, a phone, or a path or anchor on the same site. */
export function safeHref(href: string): string | null {
  const h = href.trim();
  if (/^(https?:|mailto:|tel:)/i.test(h)) return h;
  if (h.startsWith("/") && !h.startsWith("//")) return h;
  if (h.startsWith("#")) return h;
  return null;
}

const isBlank = (line: string) => line.trim() === "";

/** Does a line open a block of its own, ending a paragraph above it? */
function opensBlock(line: string, next: string | undefined): boolean {
  return (
    HEADING.test(line) ||
    BULLET.test(line) ||
    ORDERED.test(line) ||
    QUOTE.test(line) ||
    RULE.test(line) ||
    FENCE.test(line) ||
    (line.includes("|") && next !== undefined && TABLE_SEP.test(next))
  );
}

/** A table row's cells, without the pipes at its ends. */
function cellsOf(line: string): string[] {
  let row = line.trim();
  if (row.startsWith("|")) row = row.slice(1);
  if (row.endsWith("|") && !row.endsWith("\\|")) row = row.slice(0, -1);
  return row.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));
}

/** Markdown text as blocks. */
export function parseMarkdown(source: string | null | undefined): Block[] {
  const lines = String(source ?? "")
    .replace(/\r\n?/g, "\n")
    .split("\n");
  const out: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] as string;
    if (isBlank(line)) {
      i++;
      continue;
    }
    const fence = line.match(FENCE);
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !(lines[i] as string).trim().startsWith(fence[1] as string)) {
        body.push(lines[i] as string);
        i++;
      }
      i++;
      out.push({ type: "code", value: body.join("\n") });
      continue;
    }
    const heading = line.match(HEADING);
    if (heading) {
      const depth = (heading[1] as string).length;
      out.push({
        type: "heading",
        level: depth <= 1 ? 1 : depth === 2 ? 2 : 3,
        children: parseInline(heading[2] as string),
      });
      i++;
      continue;
    }
    if (RULE.test(line)) {
      out.push({ type: "rule" });
      i++;
      continue;
    }
    if (line.includes("|") && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1] as string)) {
      const head = cellsOf(line).map(parseInline);
      const rows: Inline[][][] = [];
      i += 2;
      while (
        i < lines.length &&
        !isBlank(lines[i] as string) &&
        (lines[i] as string).includes("|")
      ) {
        rows.push(cellsOf(lines[i] as string).map(parseInline));
        i++;
      }
      out.push({ type: "table", head, rows });
      continue;
    }
    if (QUOTE.test(line)) {
      const body: string[] = [];
      while (i < lines.length && QUOTE.test(lines[i] as string)) {
        body.push((lines[i] as string).replace(QUOTE, "$1"));
        i++;
      }
      out.push({ type: "quote", children: parseMarkdown(body.join("\n")) });
      continue;
    }
    const bullet = BULLET.test(line);
    const ordered = line.match(ORDERED);
    if (bullet || ordered) {
      const items: string[] = [];
      const start = ordered ? Number(ordered[1]) : 1;
      while (i < lines.length) {
        const l = lines[i] as string;
        const b = l.match(BULLET);
        const o = l.match(ORDERED);
        if ((bullet && b) || (!bullet && o)) {
          items.push((b ? b[1] : (o?.[2] as string)) as string);
          i++;
          continue;
        }
        // A nested item of the other kind is read flat, as its own item.
        if (b || o) {
          items.push((b ? b[1] : (o?.[2] as string)) as string);
          i++;
          continue;
        }
        // A line indented under an item carries on that item.
        if (!isBlank(l) && /^\s{2,}\S/.test(l) && items.length) {
          items[items.length - 1] += `\n${l.trim()}`;
          i++;
          continue;
        }
        break;
      }
      out.push({ type: "list", ordered: !bullet, start, items: items.map(parseInline) });
      continue;
    }
    const body: string[] = [];
    while (i < lines.length && !isBlank(lines[i] as string)) {
      if (body.length && opensBlock(lines[i] as string, lines[i + 1])) break;
      body.push(lines[i] as string);
      i++;
    }
    out.push({ type: "paragraph", children: parseInline(body.join("\n")) });
  }
  return out;
}

const PUNCTUATION = /[\\`*_{}[\]()#+\-.!|<>~"'$%&,/:;=?@^]/;
const WORD = /[\p{L}\p{N}]/u;

/** Find the closing `delim` for one opened at `from`, or -1. */
function closing(text: string, delim: string, from: number): number {
  let at = from;
  while (at < text.length) {
    const found = text.indexOf(delim, at);
    if (found < 0) return -1;
    if (text[found - 1] === "\\") {
      at = found + 1;
      continue;
    }
    // The run must hug its words: "a * b * c" is not italic.
    if (/\s/.test(text[found - 1] ?? " ")) {
      at = found + delim.length;
      continue;
    }
    // An underscore inside a word (snake_case) neither opens nor closes.
    if (delim[0] === "_" && WORD.test(text[found + delim.length] ?? "")) {
      at = found + delim.length;
      continue;
    }
    // A single star or underscore is not the half of a double one.
    if (delim.length === 1 && text[found + 1] === delim) {
      at = found + 2;
      continue;
    }
    return found;
  }
  return -1;
}

/** One line or paragraph of Markdown as inline runs. */
export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let buffer = "";
  const flush = () => {
    if (buffer) out.push({ type: "text", value: buffer });
    buffer = "";
  };
  let i = 0;
  while (i < text.length) {
    const ch = text[i] as string;
    const next = text[i + 1];
    if (ch === "\\" && next !== undefined && PUNCTUATION.test(next)) {
      buffer += next;
      i += 2;
      continue;
    }
    if (ch === "\n") {
      // A line break inside a paragraph stays one: what was written on two lines reads on two lines.
      flush();
      out.push({ type: "break" });
      i++;
      continue;
    }
    if (ch === "`") {
      const end = text.indexOf("`", i + 1);
      if (end > i + 1) {
        flush();
        out.push({ type: "code", value: text.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }
    if ((ch === "*" || ch === "_") && next === ch) {
      const delim = ch + ch;
      const opensAfterWord = ch === "_" && WORD.test(text[i - 1] ?? "");
      if (!opensAfterWord && text[i + 2] && !/\s/.test(text[i + 2] as string)) {
        const end = closing(text, delim, i + 2);
        if (end > i + 2) {
          flush();
          out.push({ type: "strong", children: parseInline(text.slice(i + 2, end)) });
          i = end + 2;
          continue;
        }
      }
    }
    if (ch === "*" || ch === "_") {
      const opensAfterWord = ch === "_" && WORD.test(text[i - 1] ?? "");
      if (!opensAfterWord && next && !/\s/.test(next) && next !== ch) {
        const end = closing(text, ch, i + 1);
        if (end > i + 1) {
          flush();
          out.push({ type: "em", children: parseInline(text.slice(i + 1, end)) });
          i = end + 1;
          continue;
        }
      }
    }
    if (ch === "[") {
      const close = text.indexOf("]", i + 1);
      if (close > i && text[close + 1] === "(") {
        // The address ends at the bracket that closes its own, so "(1)" inside it stays inside it.
        let end = -1;
        for (let k = close + 2, depth = 0; k < text.length; k++) {
          if (text[k] === "(") depth++;
          else if (text[k] === ")") {
            if (depth === 0) {
              end = k;
              break;
            }
            depth--;
          }
        }
        if (end > close) {
          const words = parseInline(text.slice(i + 1, close));
          const href = safeHref(
            text
              .slice(close + 2, end)
              .trim()
              .split(/\s+/)[0] ?? "",
          );
          flush();
          if (href) out.push({ type: "link", href, children: words });
          else out.push(...words);
          i = end + 1;
          continue;
        }
      }
    }
    buffer += ch;
    i++;
  }
  flush();
  return out;
}

const inlineText = (nodes: readonly Inline[]): string =>
  nodes
    .map((n) =>
      n.type === "text" || n.type === "code"
        ? n.value
        : n.type === "break"
          ? " "
          : inlineText(n.children),
    )
    .join("");

/**
 * Markdown as plain words on one line: the formatting gone, blocks run together. For a list cell, a search result
 * or a preview line, where formatting has no room.
 */
export function markdownText(source: string | null | undefined): string {
  const words = (blocks: readonly Block[]): string[] =>
    blocks.flatMap((b) => {
      switch (b.type) {
        case "heading":
        case "paragraph":
          return [inlineText(b.children)];
        case "list":
          return b.items.map(inlineText);
        case "quote":
          return words(b.children);
        case "table":
          return [...b.head, ...b.rows.flat()].map(inlineText);
        case "code":
          return [b.value];
        default:
          return [];
      }
    });
  return words(parseMarkdown(source)).join(" ").replace(/\s+/g, " ").trim();
}
