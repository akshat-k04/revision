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

export interface NavSubject {
  slug: string;
  title: string;
  parts: NavPart[];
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

function NavTree({ subjects, onNavigate }: { subjects: NavSubject[]; onNavigate?: () => void }) {
  const pathname = usePathname();
  // /<subject>/<topic>/ — the sidebar scopes itself to whatever the URL names
  const [, subjectSlug = "", topicSlug = ""] = pathname.split("/");
  // With a single subject, / renders that subject's page, so the sidebar
  // should show its topics even though the URL names no subject.
  const current =
    subjects.find((s) => s.slug === subjectSlug) ??
    (subjects.length === 1 ? subjects[0] : undefined);

  // Only the real chooser page gets a bare subject list — showing one
  // subject's whole topic tree there would be misleading.
  if (!current)
    return (
      <nav>
        <p className="mb-2 px-2 font-mono text-xs font-bold tracking-[0.12em] text-fg uppercase">
          Subjects
        </p>
        <div className="space-y-1">
          {subjects.map((s) => (
            <Link
              key={s.slug}
              href={`/${s.slug}/`}
              onClick={onNavigate}
              className="block rounded-md px-2 py-1.5 text-[13px] font-medium text-fg transition-colors hover:bg-bg-raised/60"
            >
              {s.title}
            </Link>
          ))}
        </div>
      </nav>
    );

  return (
    <nav className="space-y-6">
      {subjects.length > 1 && (
        <div>
          <p className="mb-2 px-2 font-mono text-xs font-bold tracking-[0.12em] text-fg uppercase">
            Subject
          </p>
          <div className="flex flex-wrap gap-1">
            {subjects.map((s) => (
              <Link
                key={s.slug}
                href={`/${s.slug}/`}
                onClick={onNavigate}
                className={`rounded-md px-2 py-1 text-[13px] font-medium transition-colors ${
                  s.slug === current.slug
                    ? "bg-bg-raised text-accent shadow-sm"
                    : "text-fg-muted hover:bg-bg-raised/60"
                }`}
              >
                {s.title}
              </Link>
            ))}
          </div>
        </div>
      )}

      {current.parts.map((part, idx) => (
        <div
          key={part.id || part.title}
          className={idx > 0 ? "border-t border-border-base pt-5" : undefined}
        >
          <p className="mb-2 px-2 font-mono text-xs font-bold tracking-[0.12em] text-fg uppercase">
            {part.title}
          </p>

          <div className="space-y-1">
            {part.topics.map((topic) => {
              const href = `/${current.slug}/${topic.slug}/`;
              const active = topic.slug === topicSlug;

              return (
                <div key={topic.slug}>
                  <Link
                    href={href}
                    onClick={onNavigate}
                    className={`block rounded-md px-2 py-1.5 text-[13px] transition-colors ${
                      active
                        ? "bg-bg-raised font-medium text-accent shadow-sm"
                        : "text-fg-muted hover:bg-bg-raised/60 hover:text-fg"
                    }`}
                  >
                    {topic.title}
                  </Link>

                  {active && (
                    <div className="mt-1 mb-2 ml-2 space-y-2">
                      <AnchorGroup
                        label="Templates"
                        items={topic.templates}
                        onNavigate={onNavigate}
                      />
                      <AnchorGroup
                        label={topic.itemsLabel}
                        items={topic.questions}
                        onNavigate={onNavigate}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}

/**
 * An index page — / or /<subject>/ — already lists every topic as cards, so a
 * sidebar beside it repeats the same list twice. Only show it once you are
 * inside a topic, where it is navigation rather than a duplicate.
 */
function useInsideTopic() {
  const [, , topicSlug = ""] = usePathname().split("/");
  return topicSlug !== "";
}

export function Sidebar({ subjects }: { subjects: NavSubject[] }) {
  const inside = useInsideTopic();
  if (!inside) return null;

  return (
    <aside className="content-dark sticky top-[4.5rem] hidden h-[calc(100vh-6rem)] w-60 shrink-0 overflow-y-auto rounded-xl border border-border-base bg-bg p-4 lg:my-6 lg:block">
      <NavTree subjects={subjects} />
    </aside>
  );
}

export function MobileNav({ subjects }: { subjects: NavSubject[] }) {
  const [open, setOpen] = useState(false);
  const inside = useInsideTopic();

  if (!inside) return null;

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
          <NavTree subjects={subjects} onNavigate={() => setOpen(false)} />
        </div>
      )}
    </div>
  );
}
