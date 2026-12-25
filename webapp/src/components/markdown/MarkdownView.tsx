import { type ReactNode, useMemo } from "react";
import { type Block, type Inline, parseMarkdown } from "@/lib/markdown";
import s from "./markdownView.module.css";

/** Each item with a key from its place: parsed text has no identity beyond where it stands, and never reorders. */
const placed = <T,>(items: readonly T[]): { item: T; key: string }[] =>
  items.map((item, at) => ({ item, key: String(at) }));

function inline(nodes: readonly Inline[]): ReactNode[] {
  return placed(nodes).map(({ item: n, key }) => {
    switch (n.type) {
      case "text":
        // A string child: React escapes it, so markup in the text stays text.
        return <span key={key}>{n.value}</span>;
      case "break":
        return <br key={key} />;
      case "code":
        return <code key={key}>{n.value}</code>;
      case "strong":
        return <strong key={key}>{inline(n.children)}</strong>;
      case "em":
        return <em key={key}>{inline(n.children)}</em>;
      case "link":
        return (
          <a key={key} href={n.href} target="_blank" rel="noopener noreferrer nofollow">
            {inline(n.children)}
          </a>
        );
      default:
        return null;
    }
  });
}

function blocks(list: readonly Block[]): ReactNode[] {
  return placed(list).map(({ item: b, key }) => {
    switch (b.type) {
      case "heading": {
        // Inside a page the field's own label is the heading above these, so `#` reads one step down.
        const Tag = b.level === 1 ? "h3" : b.level === 2 ? "h4" : "h5";
        return <Tag key={key}>{inline(b.children)}</Tag>;
      }
      case "paragraph":
        return <p key={key}>{inline(b.children)}</p>;
      case "list": {
        const items = placed(b.items).map(({ item, key: k }) => <li key={k}>{inline(item)}</li>);
        return b.ordered ? (
          <ol key={key} start={b.start === 1 ? undefined : b.start}>
            {items}
          </ol>
        ) : (
          <ul key={key}>{items}</ul>
        );
      }
      case "quote":
        return <blockquote key={key}>{blocks(b.children)}</blockquote>;
      case "code":
        return (
          <pre key={key}>
            <code>{b.value}</code>
          </pre>
        );
      case "rule":
        return <hr key={key} />;
      case "table":
        return (
          <div key={key} className={s.tableWrap}>
            <table>
              <thead>
                <tr>
                  {placed(b.head).map(({ item: c, key: k }) => (
                    <th key={k}>{inline(c)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {placed(b.rows).map(({ item: row, key: r }) => (
                  <tr key={r}>
                    {placed(row).map(({ item: c, key: k }) => (
                      <td key={k}>{inline(c)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      default:
        return null;
    }
  });
}

/**
 * Markdown text drawn as formatted reading: headings, paragraphs with their line breaks, lists, quotes, tables,
 * bold, italic and links (`lib/markdown`). Every word is drawn as text, never as HTML, so whatever the text holds
 * (a `<script>`, an `<img onerror>`) shows as the characters it is. An empty value draws `empty`.
 */
export function MarkdownView({
  source,
  empty = "—",
  className,
}: {
  source: string | null | undefined;
  empty?: ReactNode;
  className?: string;
}) {
  const parsed = useMemo(() => parseMarkdown(source), [source]);
  if (parsed.length === 0) return <>{empty}</>;
  return (
    <div className={className ? `${s.md} ${className}` : s.md} data-markdown>
      {blocks(parsed)}
    </div>
  );
}
