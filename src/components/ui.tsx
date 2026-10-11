import Link from "next/link";
import type { Difficulty } from "@/lib/content";

const DIFFICULTY_COLOR: Record<Difficulty, string> = {
  easy: "var(--easy)",
  medium: "var(--medium)",
  hard: "var(--hard)",
};

export function DifficultyTag({ level }: { level: Difficulty }) {
  return (
    <span
      className="inline-flex items-center gap-1.5 text-xs font-medium capitalize"
      style={{ color: DIFFICULTY_COLOR[level] }}
    >
      <span
        aria-hidden
        className="size-1.5 rounded-full"
        style={{ background: DIFFICULTY_COLOR[level] }}
      />
      {level}
    </span>
  );
}

/** Monospace complexity chip, e.g. "T  O(n log n)". */
export function ComplexityPill({
  kind,
  value,
  title,
}: {
  kind: "time" | "space";
  value: string;
  title?: string;
}) {
  return (
    <span
      title={title}
      className="inline-flex items-center gap-1.5 rounded-md border border-border-base bg-bg-sunken px-2 py-0.5 font-mono text-xs"
    >
      <span className="text-fg-faint">{kind === "time" ? "T" : "S"}</span>
      <span className="font-medium">{value}</span>
    </span>
  );
}

export function Tag({ children }: { children: React.ReactNode }) {
  return (
    <span className="rounded border border-border-base px-1.5 py-0.5 font-mono text-[11px] text-fg-muted">
      {children}
    </span>
  );
}

export function Breadcrumbs({ trail }: { trail: { label: string; href?: string }[] }) {
  return (
    <nav aria-label="Breadcrumb" className="mb-5 flex flex-wrap items-center gap-2 text-sm">
      {trail.map((crumb, i) => (
        <span key={crumb.label} className="flex items-center gap-2">
          {i > 0 && (
            <span aria-hidden className="text-fg-faint">
              /
            </span>
          )}
          {crumb.href ? (
            <Link href={crumb.href} className="text-fg-muted hover:text-accent">
              {crumb.label}
            </Link>
          ) : (
            <span className="text-fg-muted">{crumb.label}</span>
          )}
        </span>
      ))}
    </nav>
  );
}
