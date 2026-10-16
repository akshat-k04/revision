import Link from "next/link";
import { getSubjects, getPartGroups } from "@/lib/content";
import { SubjectBody } from "@/components/subject-body";

const PREVIEW = 6;

export default function HomePage() {
  const subjects = getSubjects();

  // One subject means there is nothing to choose, so show it directly.
  // (redirect() cannot be used here — under `output: export` it emits an
  // error page rather than a redirect.)
  if (subjects.length === 1) return <SubjectBody subject={subjects[0]} />;

  return (
    <main className="mx-auto w-full max-w-5xl min-w-0 flex-1 px-1 py-9">
      <header className="content-dark rounded-xl border border-border-base bg-bg px-5 py-5">
        <h1 className="text-2xl font-semibold tracking-tight">Revision</h1>
        <p className="mt-2 max-w-xl text-sm text-fg-muted">
          Pick a subject. Rules and templates at the top of each topic, then problems to attempt
          from memory.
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
          // Flatten in DISPLAY order — topics sort by `order` within a part, so
          // subject.topics straight off interleaves the parts and reads scrambled.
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

                {/* A glance at what is inside, so the card is worth clicking */}
                <div className="mt-4 flex flex-1 flex-wrap content-start gap-1.5">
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

                <p className="mt-4 border-t border-border-base pt-3 font-mono text-[11px] text-fg-faint">
                  {subject.topics.length} topics
                  {templates > 0 && ` · ${templates} templates`}
                  {problems > 0 && ` · ${problems} problems`}
                </p>
              </Link>
            </li>
          );
        })}
      </ul>
    </main>
  );
}
