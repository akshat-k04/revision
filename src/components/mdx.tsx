import type { ReactNode } from "react";
import Link from "next/link";
import type { MDXComponents } from "mdx/types";

/* ------------------------------------------------------------------ *
 * Callouts
 * ------------------------------------------------------------------ */

function Callout({
  label,
  tone,
  children,
}: {
  label: string;
  tone: "insight" | "pitfall" | "proof";
  children: ReactNode;
}) {
  const styles = {
    insight: "bg-insight-bg border-insight-border text-insight",
    pitfall: "bg-pitfall-bg border-pitfall-border text-pitfall",
    proof: "bg-proof-bg border-proof-border text-proof",
  }[tone];

  return (
    <aside className={`my-6 rounded-lg border px-5 py-4 ${styles}`}>
      <p className="m-0 mb-2 font-mono text-[11px] font-semibold tracking-[0.08em] uppercase">
        {label}
      </p>
      <div className="text-fg [&>*:first-child]:mt-0 [&>*:last-child]:mb-0">{children}</div>
    </aside>
  );
}

/** The single observation the whole algorithm hinges on. */
export function Insight({ children, label = "The observation" }: { children: ReactNode; label?: string }) {
  return (
    <Callout label={label} tone="insight">
      {children}
    </Callout>
  );
}

/** Edge cases, overflow traps, off-by-ones — the things that fail in an interview. */
export function Pitfall({ children, label = "Watch out" }: { children: ReactNode; label?: string }) {
  return (
    <Callout label={label} tone="pitfall">
      {children}
    </Callout>
  );
}

/** Collapsible correctness argument — open it when you want the rigour. */
export function Proof({ children, title = "Why this is correct" }: { children: ReactNode; title?: string }) {
  return (
    <details className="group my-6 rounded-lg border border-proof-border bg-proof-bg px-5 py-4">
      <summary className="cursor-pointer font-mono text-[11px] font-semibold tracking-[0.08em] text-proof uppercase marker:content-none">
        <span className="inline-block transition-transform group-open:rotate-90">▸</span> {title}
      </summary>
      <div className="mt-3 text-fg [&>*:first-child]:mt-0 [&>*:last-child]:mb-0">{children}</div>
    </details>
  );
}

/* ------------------------------------------------------------------ *
 * The reasoning chain — the differentiating section of every page.
 * Each <Step> is one move from "obvious brute force" to "the algorithm".
 * ------------------------------------------------------------------ */

export function Reasoning({ children }: { children: ReactNode }) {
  return <ol className="my-6 list-none space-y-0 p-0 [counter-reset:step]">{children}</ol>;
}

export function Step({ title, children }: { title: string; children: ReactNode }) {
  return (
    <li className="relative list-none py-4 pl-11 [counter-increment:step] last:pb-0">
      {/* numbered node */}
      <span
        aria-hidden
        className="absolute top-4 left-0 flex size-7 items-center justify-center rounded-full border border-border-strong bg-bg-raised font-mono text-xs font-semibold text-fg-muted before:content-[counter(step)]"
      />
      {/* rail connecting the nodes */}
      <span
        aria-hidden
        className="absolute top-12 bottom-0 left-[13px] w-px bg-border-base [li:last-child>&]:hidden"
      />
      <p className="m-0 mb-1.5 font-semibold">{title}</p>
      <div className="text-fg-muted [&>*:first-child]:mt-0 [&>*:last-child]:mb-0">{children}</div>
    </li>
  );
}

/* ------------------------------------------------------------------ *
 * Complexity, stated as a derivation rather than a verdict.
 * ------------------------------------------------------------------ */

export function Complexity({
  time,
  space,
  children,
}: {
  time: string;
  space: string;
  children: ReactNode;
}) {
  return (
    <div className="my-6 overflow-hidden rounded-lg border border-border-base">
      <div className="flex flex-wrap gap-x-10 gap-y-3 border-b border-border-base bg-bg-sunken px-5 py-4">
        <div>
          <p className="m-0 font-mono text-[11px] tracking-[0.08em] text-fg-faint uppercase">Time</p>
          <p className="m-0 font-mono text-lg font-semibold">{time}</p>
        </div>
        <div>
          <p className="m-0 font-mono text-[11px] tracking-[0.08em] text-fg-faint uppercase">
            Space
          </p>
          <p className="m-0 font-mono text-lg font-semibold">{space}</p>
        </div>
      </div>
      <div className="px-5 py-4 text-sm [&>*:first-child]:mt-0 [&>*:last-child]:mb-0">
        {children}
      </div>
    </div>
  );
}

/** One line of the complexity derivation: which part of the code costs what. */
export function Cost({ what, cost }: { what: string; cost: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-border-base py-2 last:border-0">
      <span className="text-fg-muted">{what}</span>
      <span className="font-mono text-sm font-medium whitespace-nowrap">{cost}</span>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Dry run
 * ------------------------------------------------------------------ */

export function Trace({ children, input }: { children: ReactNode; input?: string }) {
  return (
    <div className="my-6 overflow-hidden rounded-lg border border-border-base">
      {input && (
        <p className="m-0 border-b border-border-base bg-bg-sunken px-5 py-2.5 font-mono text-xs text-fg-muted">
          {input}
        </p>
      )}
      <div className="overflow-x-auto px-1 [&_table]:my-0 [&_table]:w-full">{children}</div>
    </div>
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
  // Tables can be wider than the reading column; only they may scroll sideways.
  table: (props: React.ComponentProps<"table">) => (
    <div className="my-6 overflow-x-auto">
      <table {...props} />
    </div>
  ),
  Insight,
  Pitfall,
  Proof,
  Reasoning,
  Step,
  Complexity,
  Cost,
  Trace,
};
