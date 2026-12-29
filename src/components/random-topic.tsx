"use client";

import { usePathname, useRouter } from "next/navigation";

/**
 * Jumps to a random topic from `hrefs`. The site is a static export, so the
 * pick has to happen in the browser — a server-chosen link would be frozen
 * at build time. The page you're on is never picked, so pressing it again
 * always moves you.
 */
export function RandomTopicButton({
  hrefs,
  label,
  title,
  variant = "header",
}: {
  hrefs: string[];
  label: string;
  title: string;
  variant?: "header" | "inline";
}) {
  const router = useRouter();
  const pathname = usePathname();

  if (hrefs.length === 0) return null;

  function go() {
    const here = pathname.endsWith("/") ? pathname : `${pathname}/`;
    const pool = hrefs.length > 1 ? hrefs.filter((h) => h !== here) : hrefs;
    router.push(pool[Math.floor(Math.random() * pool.length)]);
  }

  const className =
    variant === "header"
      ? "flex h-9 items-center gap-2 rounded-md border border-border-base px-2.5 text-[13px] text-fg-faint transition-colors hover:border-border-strong hover:text-fg-muted"
      : "inline-flex items-center gap-1.5 rounded border border-border-base px-2 py-1 font-mono text-[11px] text-fg-muted transition-colors hover:border-border-strong hover:text-accent";

  return (
    <button type="button" onClick={go} title={title} aria-label={title} className={className}>
      <svg
        aria-hidden
        viewBox="0 0 24 24"
        className="size-3.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {/* Shuffle arrows */}
        <path d="M16 3h5v5" />
        <path d="M4 20 21 3" />
        <path d="M21 16v5h-5" />
        <path d="m15 15 6 6" />
        <path d="M4 4l5 5" />
      </svg>
      <span className={variant === "header" ? "hidden sm:inline" : undefined}>{label}</span>
    </button>
  );
}
