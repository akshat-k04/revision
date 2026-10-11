import Link from "next/link";
import { getTopics } from "@/lib/content";

export default function HomePage() {
  const topics = getTopics();
  const algoCount = topics.reduce((n, t) => n + t.algos.length, 0);

  return (
    <main className="min-w-0 flex-1 py-12 lg:pl-10">
      <section className="max-w-2xl">
        <p className="font-mono text-[11px] font-semibold tracking-[0.1em] text-accent uppercase">
          Data structures &amp; algorithms
        </p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
          Not a list of solutions. A record of how to think.
        </h1>
        <p className="mt-4 text-fg-muted">
          Every algorithm here is built up the same way: the problem, the one observation it hinges
          on, the reasoning that gets you from brute force to the trick, a complexity derivation
          that shows where each factor comes from, and then the C++.
        </p>
        <p className="mt-6 font-mono text-xs text-fg-faint">
          {topics.length} topic{topics.length === 1 ? "" : "s"} · {algoCount} algorithm
          {algoCount === 1 ? "" : "s"}
        </p>
      </section>

      <section className="mt-14">
        <h2 className="mb-5 font-mono text-[11px] font-semibold tracking-[0.08em] text-fg-faint uppercase">
          Topics
        </h2>
        <ul className="grid gap-4 sm:grid-cols-2">
          {topics.map((topic) => (
            <li key={topic.slug}>
              <Link
                href={`/${topic.slug}/`}
                className="group block h-full rounded-xl border border-border-base bg-bg-raised p-5 transition-colors hover:border-border-strong"
                style={{ boxShadow: "var(--shadow-card)" }}
              >
                <div className="flex items-baseline justify-between gap-3">
                  <h3 className="font-semibold tracking-tight group-hover:text-accent">
                    {topic.title}
                  </h3>
                  <span className="font-mono text-[11px] text-fg-faint">
                    {topic.algos.length}
                  </span>
                </div>
                <p className="mt-2 text-sm text-fg-muted">{topic.oneLiner}</p>
                {topic.trigger && (
                  <p className="mt-3 border-t border-border-base pt-3 text-[13px] text-fg-faint">
                    <span className="font-medium text-fg-muted">Reach for it when:</span>{" "}
                    {topic.trigger}
                  </p>
                )}
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
