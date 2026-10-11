"use client";

import { useEffect, useState } from "react";
import type { TocEntry } from "@/lib/mdx";

export function Toc({ entries }: { entries: TocEntry[] }) {
  const [activeId, setActiveId] = useState<string>();

  useEffect(() => {
    const headings = entries
      .map((e) => document.getElementById(e.id))
      .filter((el): el is HTMLElement => el !== null);
    if (headings.length === 0) return;

    // Topmost heading that has scrolled past the sticky header wins.
    function onScroll() {
      const offset = 96;
      let current = headings[0].id;
      for (const h of headings) {
        if (h.getBoundingClientRect().top <= offset) current = h.id;
        else break;
      }
      setActiveId(current);
    }

    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [entries]);

  if (entries.length < 2) return null;

  return (
    <nav
      aria-label="On this page"
      className="sticky top-14 hidden h-[calc(100vh-3.5rem)] w-56 shrink-0 overflow-y-auto py-8 pl-6 xl:block"
    >
      <p className="mb-3 font-mono text-[11px] font-semibold tracking-[0.08em] text-fg-faint uppercase">
        On this page
      </p>
      <ul className="space-y-px border-l border-border-base">
        {entries.map((entry) => (
          <li key={entry.id}>
            <a
              href={`#${entry.id}`}
              className={`-ml-px block border-l py-1 text-[13px] transition-colors ${
                entry.level === 3 ? "pl-6" : "pl-3"
              } ${
                activeId === entry.id
                  ? "border-accent font-medium text-accent"
                  : "border-transparent text-fg-muted hover:border-border-strong hover:text-fg"
              }`}
            >
              {entry.text}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
