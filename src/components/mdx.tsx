import type { ReactNode } from "react";
import Link from "next/link";
import type { MDXComponents } from "mdx/types";

/* ------------------------------------------------------------------ *
 * Reveals — nothing on a question card is visible until asked for.
 * Plain <details>, so this works with zero client JS.
 * ------------------------------------------------------------------ */

function Reveal({
  label,
  tone,
  children,
}: {
  label: string;
  tone: "crux" | "code";
  children: ReactNode;
}) {
  const accent = tone === "crux" ? "var(--insight)" : "var(--accent)";

  return (
    <details className="group/reveal">
      <summary
        className="inline-flex cursor-pointer list-none items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-[11px] font-semibold tracking-wide uppercase transition-colors select-none marker:content-none hover:bg-bg-sunken"
        style={{ color: accent, borderColor: accent }}
      >
        <span aria-hidden className="transition-transform group-open/reveal:rotate-90">
          ▸
        </span>
        {label}
      </summary>
      <div className="mt-3 [&>*:first-child]:mt-0 [&>*:last-child]:mb-0">{children}</div>
    </details>
  );
}

/** The one-or-two-line idea. Never more — if it needs a paragraph, it isn't a crux. */
export function Crux({ children }: { children: ReactNode }) {
  return <Reveal label="Crux" tone="crux">{children}</Reveal>;
}

/** The implementation. Hidden so you write it yourself first. */
export function Code({ children }: { children: ReactNode }) {
  return <Reveal label="Code" tone="code">{children}</Reveal>;
}

/* ------------------------------------------------------------------ *
 * Topic page furniture
 * ------------------------------------------------------------------ */

/** The 2–3 things worth re-reading before a round of practice. */
export function Rules({ children }: { children: ReactNode }) {
  return <ol className="my-5 list-none space-y-2.5 p-0 [counter-reset:rule]">{children}</ol>;
}

export function Rule({ children }: { children: ReactNode }) {
  return (
    <li className="relative list-none rounded-lg border border-border-base bg-bg-raised py-3 pr-4 pl-11 text-[15px] [counter-increment:rule]">
      <span
        aria-hidden
        className="absolute top-3 left-3.5 font-mono text-sm font-bold text-accent before:content-[counter(rule)]"
      />
      <span className="[&>*:first-child]:mt-0 [&>*:last-child]:mb-0">{children}</span>
    </li>
  );
}

/** Compact "greedy dies here" style table. */
export function Fails({ children }: { children: ReactNode }) {
  return (
    <div className="my-5 overflow-x-auto rounded-lg border border-pitfall-border">
      <div className="[&_table]:my-0 [&_table]:w-full [&_td]:px-4 [&_td]:py-2 [&_th]:px-4 [&_th]:py-2">
        {children}
      </div>
    </div>
  );
}

export function Note({ children }: { children: ReactNode }) {
  return (
    <p className="my-4 border-l-2 border-pitfall pl-3 text-sm text-fg-muted [&>*:first-child]:mt-0">
      {children}
    </p>
  );
}

/* ------------------------------------------------------------------ *
 * Base element overrides
 * ------------------------------------------------------------------ */

function Anchor({ href = "", ...rest }: React.ComponentProps<"a">) {
  if (href.startsWith("/")) return <Link href={href} {...rest} />;
  const external = href.startsWith("http");
  return <a href={href} {...(external && { target: "_blank", rel: "noreferrer" })} {...rest} />;
}

export const mdxComponents: MDXComponents = {
  a: Anchor,
  table: (props: React.ComponentProps<"table">) => (
    <div className="my-5 overflow-x-auto">
      <table {...props} />
    </div>
  ),
  Crux,
  Code,
  Rules,
  Rule,
  Fails,
  Note,
};
