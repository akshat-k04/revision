"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment, useEffect, useState } from "react";
import { createPortal } from "react-dom";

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
  /** 1 = core, 2 = later. Subjects arrive sorted by it. */
  priority: number;
  parts: NavPart[];
}

/** A dashed rule wherever priority changes — subjects arrive already sorted. */
function startsNewGroup(subjects: NavSubject[], i: number) {
  return i > 0 && subjects[i].priority !== subjects[i - 1].priority;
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
          {subjects.map((s, i) => (
            <Fragment key={s.slug}>
              {startsNewGroup(subjects, i) && (
                <hr className="my-2 border-t border-dashed border-border-strong" />
              )}
              <Link
                href={`/${s.slug}/`}
                onClick={onNavigate}
                className="block rounded-md px-2 py-1.5 text-[13px] font-medium text-fg transition-colors hover:bg-bg-raised/60"
              >
                {s.title}
              </Link>
            </Fragment>
          ))}
        </div>
      </nav>
    );

  return (
    <nav className="space-y-6">
      {subjects.length > 0 && (
        <div className="border-b border-border-base pb-5">
          <p className="mb-2 px-2 font-mono text-xs font-bold tracking-[0.12em] text-fg uppercase">
            Subject
          </p>
          <div className="flex flex-wrap gap-1">
            {subjects.map((s, i) => (
              <Fragment key={s.slug}>
                {/* basis-full forces the rule onto its own row of the wrap */}
                {startsNewGroup(subjects, i) && (
                  <hr className="my-1 basis-full border-t border-dashed border-border-strong" />
                )}
                <Link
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
              </Fragment>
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
 * The sidebar belongs to a subject. The base page is the subject chooser and
 * has no subject yet, so it gets none.
 */
function useInsideSubject() {
  const [, subjectSlug = ""] = usePathname().split("/");
  return subjectSlug !== "";
}

export function Sidebar({ subjects }: { subjects: NavSubject[] }) {
  const inside = useInsideSubject();
  if (!inside) return null;

  return (
    <aside className="content-dark sticky top-[4.5rem] hidden h-[calc(100vh-6rem)] w-60 shrink-0 overflow-y-auto rounded-xl border border-border-base bg-bg p-4 lg:my-6 lg:block">
      <NavTree subjects={subjects} />
    </aside>
  );
}

export function MobileNav({ subjects }: { subjects: NavSubject[] }) {
  const [open, setOpen] = useState(false);
  const inside = useInsideSubject();

  // Stop the page scrolling behind the open panel.
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  // Close on Escape, and whenever the viewport grows to where the real
  // sidebar takes over — otherwise the panel is left open and invisible.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const mq = window.matchMedia("(min-width: 1024px)");
    const onWide = () => mq.matches && setOpen(false);
    window.addEventListener("keydown", onKey);
    mq.addEventListener("change", onWide);
    return () => {
      window.removeEventListener("keydown", onKey);
      mq.removeEventListener("change", onWide);
    };
  }, [open]);

  if (!inside) return null;

  const panel = (
    <div className="fixed inset-0 z-[60] lg:hidden">
      <button
        type="button"
        aria-label="Close navigation"
        onClick={() => setOpen(false)}
        className="absolute inset-0 bg-black/50"
      />
      <div className="content-dark absolute top-0 bottom-0 left-0 flex w-[min(20rem,85vw)] flex-col border-r border-border-base bg-bg">
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-border-base px-4">
          <span className="font-mono text-xs font-bold tracking-[0.12em] text-fg uppercase">
            Navigate
          </span>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close navigation"
            className="flex size-9 items-center justify-center rounded-md border border-border-base text-fg-muted"
          >
            <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
        <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-5">
          <NavTree subjects={subjects} onNavigate={() => setOpen(false)} />
        </div>
      </div>
    </div>
  );

  return (
    <div className="lg:hidden">
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-expanded={open}
        aria-label="Toggle navigation"
        className="flex size-9 items-center justify-center rounded-md border border-border-base text-fg-muted"
      >
        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8">
          <path d="M4 7h16M4 12h16M4 17h16" />
        </svg>
      </button>

      {/* Portalled to <body>: the header has backdrop-blur, and a
          backdrop-filter establishes a containing block for fixed
          descendants — so a panel rendered inside it is positioned against
          the 56px header rather than the viewport. */}
      {/* `open` starts false and only flips on a click, so document.body is
          never touched during the server render — no mounted flag needed. */}
      {open && createPortal(panel, document.body)}
    </div>
  );
}
