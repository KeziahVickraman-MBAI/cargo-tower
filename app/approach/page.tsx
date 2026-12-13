/**
 * The Approach page: the written rationale behind the six prototypes.
 *
 * The text lives in Cargo_Control_Tower_Approach.md at the project root so it
 * can be edited as a normal document. It is read once at module scope, which
 * Next.js treats as a predictable value: the page is prerendered at build time
 * and served as static HTML (no file system access at request time).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import type { Metadata } from "next";
import { renderMarkdown } from "@/lib/markdown";

const source = readFileSync(path.join(process.cwd(), "Cargo_Control_Tower_Approach.md"), "utf-8");
const { title, blocks, headings } = renderMarkdown(source);

export const metadata: Metadata = {
  title: "Approach · Cargo Control Tower",
  description: "From plots to decisions: the decision intelligence method behind the Cargo Control Tower prototypes.",
};

export default function ApproachPage() {
  const sections = headings.filter((h) => h.level === 2 && h.id !== "sources");
  return (
    <article className="mx-auto max-w-[31rem] pb-10 text-[15px] leading-7 text-ink/90 sm:text-base">
      <p className="text-xs font-semibold tracking-wide text-teal-ink uppercase">Approach</p>
      <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink sm:text-3xl">{title}</h1>

      <nav aria-label="On this page" className="mt-6 rounded-xl border border-line bg-surface p-4 text-sm leading-6">
        <p className="mb-2 font-semibold text-ink">On this page</p>
        <ol className="list-decimal space-y-0.5 pl-5 marker:text-muted">
          {sections.map((h) => (
            <li key={h.id}>
              <a href={`#${h.id}`} className="text-teal-ink underline decoration-teal/30 underline-offset-2 hover:decoration-teal">
                {h.text}
              </a>
            </li>
          ))}
        </ol>
      </nav>

      <div className="mt-6 [&>h2#sources+ul]:text-sm [&>h2#sources+ul]:leading-6">{blocks}</div>
    </article>
  );
}
