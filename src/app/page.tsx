import Link from "next/link";
import { getSubjects } from "@/lib/content";
import { SubjectBody } from "@/components/subject-body";

export default function HomePage() {
  const subjects = getSubjects();

  // One subject means there is nothing to choose, so show it directly.
  // (redirect() cannot be used here — under `output: export` it emits an
  // error page rather than a redirect.)
  if (subjects.length === 1) return <SubjectBody subject={subjects[0]} />;

  return (
    <main className="min-w-0 flex-1 px-1 py-9 lg:ml-6">
      <header className="content-dark rounded-xl border border-border-base bg-bg px-5 py-4">
        <h1 className="text-2xl font-semibold tracking-tight">Revision</h1>
        <p className="mt-2 text-sm text-fg-muted">
          Pick a subject. Rules and templates at the top of each topic, then problems to attempt
          from memory.
        </p>
      </header>

      <ul className="mt-8 grid gap-4 sm:grid-cols-2">
        {subjects.map((subject) => (
          <li key={subject.slug}>
            <Link
              href={`/${subject.slug}/`}
              className="content-dark group block h-full rounded-xl border border-border-base bg-bg p-5 transition-colors hover:border-border-strong"
            >
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="text-lg font-semibold tracking-tight group-hover:text-accent">
                  {subject.title}
                </h2>
                <span className="font-mono text-[11px] text-fg-faint">
                  {subject.topics.length} topics
                </span>
              </div>
              <p className="mt-1.5 text-sm text-fg-muted">{subject.oneLiner}</p>
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
