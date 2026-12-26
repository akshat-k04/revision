import Link from "next/link";
import { getSubjects, getPartGroups } from "@/lib/content";

const PREVIEW = 6;

/**
 * The base page is always the list of subjects — DSA, Kafka, and whatever
 * follows — even when there is only one. Going into a subject is what reveals
 * its topics, and the sidebar there carries a switcher back out.
 */
export default function HomePage() {
  const subjects = getSubjects();

  return (
    <main className="mx-auto w-full max-w-5xl min-w-0 flex-1 px-1 py-9">
      <header className="content-dark rounded-xl border border-border-base bg-bg px-5 py-5">
        <h1 className="text-2xl font-semibold tracking-tight">Revision</h1>
        <p className="mt-2 max-w-xl text-sm text-fg-muted">
          Rules and templates at the top of each topic, then problems to attempt from memory — the
          crux and the code stay hidden until you ask for them.
        </p>
        <p className="mt-4 border-t border-border-base pt-4 font-mono text-xs text-fg-faint">
          <kbd className="rounded border border-border-base bg-bg-sunken px-1">⌘K</kbd> searches
          every subject at once
        </p>
      </header>

      <ul className="mt-8 grid gap-4 sm:grid-cols-2">
        {subjects.map((subject) => {
          const templates = subject.topics.reduce((n, t) => n + t.templates.length, 0);
          const problems = subject.topics.reduce((n, t) => n + t.questions.length, 0);
          const itemWord = (subject.topics.find((t) => t.questions.length)?.itemsLabel ?? "Problems").toLowerCase();
          // Flatten in DISPLAY order — `order` is per-part, so reading
          // subject.topics directly interleaves the parts.
          const ordered = getPartGroups(subject).flatMap((g) => g.topics);
          const shown = ordered.slice(0, PREVIEW);
          const rest = ordered.length - shown.length;

          return (
            <li key={subject.slug}>
              <Link
                href={`/${subject.slug}/`}
                className="content-dark group flex h-full flex-col rounded-xl border border-border-base bg-bg p-5 transition-colors hover:border-border-strong"
              >
                <h2 className="text-lg font-semibold tracking-tight group-hover:text-accent">
                  {subject.title}
                </h2>
                <p className="mt-1.5 text-sm text-fg-muted">{subject.oneLiner}</p>

                <div className="mt-4 flex flex-1 flex-wrap content-start gap-1.5">
                  {ordered.length === 0 && (
                    <span className="rounded border border-dashed border-border-base px-1.5 py-0.5 font-mono text-[11px] text-fg-faint">
                      not started yet
                    </span>
                  )}
                  {shown.map((t) => (
                    <span
                      key={t.slug}
                      className="rounded border border-border-base px-1.5 py-0.5 font-mono text-[11px] text-fg-muted"
                    >
                      {t.title}
                    </span>
                  ))}
                  {rest > 0 && (
                    <span className="px-1.5 py-0.5 font-mono text-[11px] text-fg-faint">
                      +{rest} more
                    </span>
                  )}
                </div>

                {ordered.length > 0 && (
                  <p className="mt-4 border-t border-border-base pt-3 font-mono text-[11px] text-fg-faint">
                    {subject.topics.length} topics
                    {templates > 0 && ` · ${templates} templates`}
                    {problems > 0 && ` · ${problems} ${itemWord}`}
                  </p>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </main>
  );
}
