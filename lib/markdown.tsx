/**
 * A deliberately tiny Markdown renderer for the Approach page.
 *
 * The approach note only uses: "#" / "##" headings, paragraphs, "-" and
 * "1." lists, **bold**, *italic* and [links](url). Supporting just that keeps
 * the page dependency-free and fully static (rendered at build time).
 *
 * Conventions:
 * - Each non-empty line is its own paragraph (the note is written that way).
 * - A line that is entirely bold ("**1. Forecast: what is coming?**") becomes
 *   an <h3>, so the four method steps get their own anchors.
 * - Every heading gets a slug id, so other pages can deep-link to a section,
 *   e.g. /approach#where-generative-ai-fits.
 */
import type { ReactNode } from "react";

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[*_`]/g, "")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");
}

const INLINE = /(\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\([^)\s]+\))/g;

/** Render bold, italic and links inside one line of text. */
function inline(text: string, keyBase: string): ReactNode[] {
  return text.split(INLINE).map((part, i) => {
    const key = `${keyBase}-${i}`;
    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong key={key} className="font-semibold text-ink">
          {inline(part.slice(2, -2), key)}
        </strong>
      );
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      return <em key={key}>{part.slice(1, -1)}</em>;
    }
    const link = part.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
    if (link) {
      const external = /^https?:\/\//.test(link[2]);
      return (
        <a
          key={key}
          href={link[2]}
          className="font-medium text-teal-ink underline decoration-teal/40 underline-offset-2 hover:decoration-teal"
          {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
        >
          {link[1]}
        </a>
      );
    }
    return part;
  });
}

export interface Heading {
  level: 2 | 3;
  text: string;
  id: string;
}

/** Parse the note into React blocks plus a list of headings (for the contents box). */
export function renderMarkdown(md: string): { title: string; blocks: ReactNode[]; headings: Heading[] } {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  const headings: Heading[] = [];
  let title = "";
  let list: { ordered: boolean; items: string[] } | null = null;

  const flushList = () => {
    if (!list) return;
    const k = `list-${blocks.length}`;
    const items = list.items.map((it, i) => (
      <li key={`${k}-${i}`} className="pl-1">
        {inline(it, `${k}-${i}`)}
      </li>
    ));
    blocks.push(
      list.ordered ? (
        <ol key={k} className="my-4 list-decimal space-y-2 pl-6 marker:text-muted">
          {items}
        </ol>
      ) : (
        <ul key={k} className="my-4 list-disc space-y-2 pl-6 marker:text-muted">
          {items}
        </ul>
      ),
    );
    list = null;
  };

  lines.forEach((raw, idx) => {
    const line = raw.trim();
    const k = `b-${idx}`;
    if (!line) {
      flushList();
      return;
    }
    const ul = line.match(/^[-*]\s+(.*)$/);
    const ol = line.match(/^\d+\.\s+(.*)$/);
    if (ul || ol) {
      const ordered = Boolean(ol);
      if (list && list.ordered !== ordered) flushList();
      list ??= { ordered, items: [] };
      list.items.push((ul ?? ol)![1]);
      return;
    }
    flushList();

    if (line.startsWith("# ")) {
      title = line.slice(2).trim();
      return; // rendered by the page as its single <h1>
    }
    if (line.startsWith("## ")) {
      const text = line.slice(3).trim();
      const id = slugify(text);
      headings.push({ level: 2, text, id });
      blocks.push(
        <h2 key={k} id={id} className="mt-10 mb-3 scroll-mt-24 text-xl font-semibold tracking-tight">
          {text}
        </h2>,
      );
      return;
    }
    const boldOnly = line.match(/^\*\*([^*]+)\*\*$/);
    if (boldOnly) {
      const text = boldOnly[1].trim();
      const id = slugify(text);
      headings.push({ level: 3, text, id });
      blocks.push(
        <h3 key={k} id={id} className="mt-6 mb-2 scroll-mt-24 text-base font-semibold">
          {text}
        </h3>,
      );
      return;
    }
    blocks.push(
      <p key={k} className="my-3">
        {inline(line, k)}
      </p>,
    );
  });
  flushList();
  return { title, blocks, headings };
}
