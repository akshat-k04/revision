import Link from "next/link";
import { getTopicsByPart } from "@/lib/content";

export default function HomePage() {
  const parts = getTopicsByPart();
  const total = parts.reduce(
    (n, p) => n + p.topics.reduce((m, t) => m + t.questions.length, 0),
    0,
  );

  return (
    <main className="min-w-0 flex-1 px-1 py-9 lg:ml-6">
      <header className="content-dark max-w-none rounded-xl border border-border-base bg-bg px-5 py-4">
        <h1 className="text-2xl font-semibold tracking-tight">Pick a topic</h1>
        <p className="mt-2 max-w-xl text-sm text-fg-muted">
          Rules and a template at the top, then problems to attempt from memory — the crux and the
          code stay hidden until you ask for them.
        </p>
        <p className="mt-3 font-mono text-xs text-fg-faint">
          Press <kbd className="rounded border border-border-base bg-bg-sunken px-1">⌘K</kbd> to
          jump anywhere · {total} problems
        </p>
      </header>

      <div className="mt-10 space-y-10">
        {parts.map((part) => (
          <section key={part.id}>
            <h2 className="font-mono text-[11px] font-semibold tracking-[0.1em] text-accent uppercase">
              {part.title}
            </h2>
            <p className="mt-1 text-sm text-fg-faint">{part.blurb}</p>

            <ul className="mt-4 grid gap-4 sm:grid-cols-2">
              {part.topics.map((topic) => (
                <li key={topic.slug}>
                  <Link
                    href={`/${topic.slug}/`}
                    className="content-dark group block h-full rounded-xl border border-border-base bg-bg p-4 transition-colors hover:border-border-strong"
                  >
                    <div className="flex items-baseline justify-between gap-3">
                      <h3 className="font-semibold tracking-tight group-hover:text-accent">
                        {topic.title}
                      </h3>
                      <span className="font-mono text-[11px] text-fg-faint">
                        {topic.questions.length}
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
