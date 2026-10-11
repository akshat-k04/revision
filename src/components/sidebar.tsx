"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import type { Topic } from "@/lib/content";

function NavTree({ topics, onNavigate }: { topics: Topic[]; onNavigate?: () => void }) {
  const pathname = usePathname();

  return (
    <nav className="space-y-6">
      {topics.map((topic) => {
        const topicHref = `/${topic.slug}/`;
        const inTopic = pathname.startsWith(topicHref);

        return (
          <div key={topic.slug}>
            <Link
              href={topicHref}
              onClick={onNavigate}
              className={`block py-1 text-[13px] font-semibold tracking-tight transition-colors ${
                pathname === topicHref ? "text-accent" : "text-fg hover:text-accent"
              }`}
            >
              {topic.title}
            </Link>

            {/* Only the topic you're inside expands — keeps the rail short. */}
            {inTopic && topic.algos.length > 0 && (
              <ul className="mt-1 space-y-px border-l border-border-base">
                {topic.algos.map((algo) => {
                  const href = `/${topic.slug}/${algo.slug}/`;
                  const active = pathname === href;
                  return (
                    <li key={algo.slug}>
                      <Link
                        href={href}
                        onClick={onNavigate}
                        className={`-ml-px block border-l py-1 pl-3 text-[13px] transition-colors ${
                          active
                            ? "border-accent font-medium text-accent"
                            : "border-transparent text-fg-muted hover:border-border-strong hover:text-fg"
                        }`}
                      >
                        {algo.title}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        );
      })}
    </nav>
  );
}

export function Sidebar({ topics }: { topics: Topic[] }) {
  return (
    <aside className="sticky top-14 hidden h-[calc(100vh-3.5rem)] w-60 shrink-0 overflow-y-auto border-r border-border-base py-8 pr-6 lg:block">
      <NavTree topics={topics} />
    </aside>
  );
}

export function MobileNav({ topics }: { topics: Topic[] }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="lg:hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label="Toggle navigation"
        className="flex size-8 items-center justify-center rounded-md border border-border-base text-fg-muted"
      >
        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8">
          {open ? <path d="M6 6l12 12M18 6 6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
        </svg>
      </button>

      {open && (
        <div className="fixed inset-x-0 top-14 bottom-0 z-40 overflow-y-auto border-t border-border-base bg-bg px-6 py-8">
          <NavTree topics={topics} onNavigate={() => setOpen(false)} />
        </div>
      )}
    </div>
  );
}
