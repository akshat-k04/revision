import Link from "next/link";
import { getPartGroups, type Subject } from "@/lib/content";

/**
 * A subject's topic list. Rendered at /<subject>/, and also at / when there is
 * only one subject — a redirect would be cleaner but produces an error page
 * under `output: export`.
 */
export function SubjectBody({ subject }: { subject: Subject }) {
  const groups = getPartGroups(subject);
  const total = subject.topics.reduce((n, t) => n + t.questions.length, 0);

  return (
    <main className="min-w-0 flex-1 px-1 py-9 lg:ml-6">
      <header className="content-dark rounded-xl border border-border-base bg-bg px-5 py-4">
        <h1 className="text-2xl font-semibold tracking-tight">{subject.title}</h1>
        <p className="mt-2 text-sm text-fg-muted">{subject.oneLiner}</p>
        <p className="mt-3 font-mono text-xs text-fg-faint">
          Press <kbd className="rounded border border-border-base bg-bg-sunken px-1">⌘K</kbd> to
          jump anywhere · {subject.topics.length} topics · {total} problems
        </p>
      </header>

      <div className="mt-8 space-y-10">
        {groups.map((group) => (
          <section key={group.id || group.title}>
            <h2 className="font-mono text-[11px] font-semibold tracking-[0.1em] text-fg-muted uppercase">
              {group.title}
            </h2>
            {group.blurb && <p className="mt-1 text-sm text-fg-faint">{group.blurb}</p>}

            <ul className="mt-4 grid gap-4 sm:grid-cols-2">
              {group.topics.map((topic) => (
                <li key={topic.slug}>
                  <Link
                    href={`/${subject.slug}/${topic.slug}/`}
                    className="content-dark group block h-full rounded-xl border border-border-base bg-bg p-4 transition-colors hover:border-border-strong"
                  >
                    <div className="flex items-baseline justify-between gap-3">
                      <h3 className="font-semibold tracking-tight group-hover:text-accent">
                        {topic.title}
                      </h3>
                      <span className="font-mono text-[11px] text-fg-faint">
                        {topic.questions.length || topic.templates.length}
                      </span>
                    </div>
                    <p className="mt-1.5 text-sm text-fg-muted">{topic.oneLiner}</p>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </main>
  );
}
