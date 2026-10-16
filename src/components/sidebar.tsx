"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

export interface NavTopic {
  slug: string;
  title: string;
  itemsLabel: string;
  templates: { slug: string; title: string }[];
  questions: { slug: string; title: string }[];
}

export interface NavPart {
  id: string;
  title: string;
  topics: NavTopic[];
}

function AnchorGroup({
  label,
  items,
  onNavigate,
}: {
  label: string;
  items: { slug: string; title: string }[];
  onNavigate?: () => void;
}) {
  if (items.length === 0) return null;
  return (
    <div>
      <p className="mb-0.5 pl-3 font-mono text-[10px] tracking-[0.08em] text-fg-faint uppercase">
        {label}
      </p>
      <ul className="space-y-px border-l border-border-base">
        {items.map((item) => (
          <li key={item.slug}>
            <a
              href={`#${item.slug}`}
              onClick={onNavigate}
              className="-ml-px block border-l border-transparent py-1 pl-3 text-[13px] text-fg-muted transition-colors hover:border-border-strong hover:text-fg"
            >
              {item.title}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TopicLinks({ topics, onNavigate }: { topics: NavTopic[]; onNavigate?: () => void }) {
  const pathname = usePathname();

  return (
    <div className="space-y-1">
      {topics.map((topic) => {
        const href = `/${topic.slug}/`;
        const active = pathname === href;

        return (
          <div key={topic.slug}>
            <Link
              href={href}
              onClick={onNavigate}
              className={`block rounded-md px-2 py-1.5 text-[13px] font-medium transition-colors ${
                active
                  ? "bg-bg-raised text-accent shadow-sm"
                  : "text-fg hover:bg-bg-raised/60"
              }`}
            >
              {topic.title}
            </Link>

            {/* Templates and problems are both anchors on the topic page. */}
            {active && (
              <div className="mt-1 mb-2 ml-2 space-y-2">
                <AnchorGroup label="Templates" items={topic.templates} onNavigate={onNavigate} />
                <AnchorGroup label={topic.itemsLabel} items={topic.questions} onNavigate={onNavigate} />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function NavTree({ parts, onNavigate }: { parts: NavPart[]; onNavigate?: () => void }) {
  return (
    <nav className="space-y-6">
      {parts.map((part) => (
        <div key={part.id}>
          <p className="mb-1.5 px-2 font-mono text-[10px] font-semibold tracking-[0.1em] text-fg-faint uppercase">
            {part.title}
          </p>
          <TopicLinks topics={part.topics} onNavigate={onNavigate} />
        </div>
      ))}
    </nav>
  );
}

export function Sidebar({ parts }: { parts: NavPart[] }) {
  return (
    <aside className="content-dark sticky top-[4.5rem] hidden h-[calc(100vh-6rem)] w-60 shrink-0 overflow-y-auto rounded-xl border border-border-base bg-bg p-4 lg:my-6 lg:block">
      <NavTree parts={parts} />
    </aside>
  );
}

export function MobileNav({ parts }: { parts: NavPart[] }) {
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
        <div className="content-dark fixed inset-x-0 top-14 bottom-0 z-40 overflow-y-auto border-t border-border-base bg-bg px-6 py-6">
          <NavTree parts={parts} onNavigate={() => setOpen(false)} />
        </div>
      )}
    </div>
  );
}
