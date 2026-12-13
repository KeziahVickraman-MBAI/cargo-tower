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
  // Layout: on a phone the contents box sits above the text. From lg up the
  // page is left-aligned like every other page: a readable text column
  // (~65-75 characters per line) plus a sticky "On this page" rail on the right,
  // so the screen is used without stretching lines. The nav is rendered once
  // and moved with CSS grid placement (no duplicated text).
  return (
    <div className="pb-10">
      <header className="mb-6 max-w-3xl">
        <p className="text-xs font-semibold tracking-wide text-teal-ink uppercase">Approach</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink sm:text-3xl lg:text-4xl">{title}</h1>
      </header>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,36rem)_17rem] lg:gap-12 xl:gap-16">
        <nav
          aria-label="On this page"
          className="rounded-xl border border-line bg-surface p-4 text-sm leading-6 lg:sticky lg:top-6 lg:col-start-2 lg:row-start-1 lg:self-start lg:border-0 lg:border-l-2 lg:border-line lg:bg-transparent lg:rounded-none lg:py-1 lg:pr-0 lg:pl-5"
        >
          <p className="mb-2 font-semibold text-ink">On this page</p>
          <ol className="list-decimal space-y-0.5 pl-5 marker:text-muted lg:space-y-1.5">
            {sections.map((h) => (
              <li key={h.id}>
                <a href={`#${h.id}`} className="text-teal-ink underline decoration-teal/30 underline-offset-2 hover:decoration-teal">
                  {h.text}
                </a>
              </li>
            ))}
          </ol>
          <a href="#sources" className="mt-3 block text-xs text-muted underline decoration-line underline-offset-2 hover:text-ink">
            Sources
          </a>
        </nav>

        <article className="min-w-0 text-[15px] leading-7 text-ink/90 sm:text-base lg:col-start-1 lg:row-start-1 lg:text-[17px] lg:leading-8 [&>h2:first-of-type]:mt-6 [&>h2#sources+ul]:text-sm [&>h2#sources+ul]:leading-6 [&>p:first-child]:mt-0 [&>p:first-child]:text-sm [&>p:first-child]:text-muted">
          {blocks}
        </article>
      </div>
    </div>
  );
}
