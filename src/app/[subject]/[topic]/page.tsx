import Link from "next/link";
import { notFound } from "next/navigation";
import { getSubject, getSubjects, getTopic, getTopicNeighbours, splitBody } from "@/lib/content";
import { RandomTopicButton } from "@/components/random-topic";
import { Mdx } from "@/lib/mdx";
import { QuestionCard } from "@/components/question-card";

export function generateStaticParams() {
  return getSubjects().flatMap((s) =>
    s.topics.map((t) => ({ subject: s.slug, topic: t.slug })),
  );
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ subject: string; topic: string }>;
}) {
  const { subject, topic: slug } = await params;
  const topic = getTopic(subject, slug);
  return { title: topic?.title ?? "Topic", description: topic?.oneLiner };
}

export default async function TopicPage({
  params,
}: {
  params: Promise<{ subject: string; topic: string }>;
}) {
  const { subject, topic: slug } = await params;
  const topic = getTopic(subject, slug);
  if (!topic) notFound();

  const subjectData = getSubject(subject);
  const { prev, next } = getTopicNeighbours(subject, slug);
  const segments = splitBody(topic.body);

  return (
    <main className="min-w-0 flex-1 px-1 py-9 lg:ml-6">
      <header className="content-dark max-w-none rounded-xl border border-border-base bg-bg px-5 py-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">{topic.title}</h1>
          {subjectData && (
            <RandomTopicButton
              variant="inline"
              hrefs={subjectData.topics.map((t) => `/${subject}/${t.slug}/`)}
              label={`Random in ${subjectData.title}`}
              title={`Open another random ${subjectData.title} topic`}
            />
          )}
        </div>
        <p className="mt-1.5 text-sm text-fg-muted">{topic.oneLiner}</p>
      </header>

      {/* Prose sections and templates each get their own dark block; the
          headings that introduce them stay light. */}
      {segments.length > 0 && (
        <div className="mt-8 max-w-none">
          {segments.map((seg, i) => {
            if (seg.kind === "template")
              return <Mdx key={i} source={seg.source} />;

            if (seg.kind === "heading")
              return (
                <div key={i} className="prose-handbook prose mt-8 max-w-none [&_h2]:mb-3">
                  <Mdx source={seg.source} />
                </div>
              );

            return (
              <section
                key={i}
                className="content-dark prose-handbook prose my-4 max-w-none rounded-xl border border-border-base bg-bg px-5 py-1 [&_h2]:mt-5"
              >
                <Mdx source={seg.source} />
              </section>
            );
          })}
        </div>
      )}

      {topic.questions.length > 0 && (
        <section className="mt-12 max-w-none">
          <h2 className="mb-1 text-lg font-semibold tracking-tight">{topic.itemsLabel}</h2>
          <p className="mb-5 text-sm text-fg-muted">
            Work it out before opening anything.
          </p>

          <div className="space-y-4">
            {topic.questions.map((q, i) => (
              <QuestionCard key={q.slug} question={q} index={i} />
            ))}
          </div>
        </section>
      )}

      {/* Complexity recap — the one place it's fine to see them all at once. */}
      {topic.questions.some((q) => q.time !== "—") && (
        <section className="mt-12 max-w-none">
          <h2 className="mb-4 text-lg font-semibold tracking-tight">Complexity recap</h2>
          <div className="content-dark overflow-x-auto rounded-xl border border-border-base bg-bg">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border-base bg-bg-sunken text-left">
                  <th className="px-4 py-2.5 font-medium text-fg-muted">Problem</th>
                  <th className="px-4 py-2.5 font-medium text-fg-muted">Time</th>
                  <th className="px-4 py-2.5 font-medium text-fg-muted">Space</th>
                </tr>
              </thead>
              <tbody>
                {topic.questions.map((q) => (
                  <tr key={q.slug} className="border-b border-border-base last:border-0">
                    <td className="px-4 py-2.5">
                      <a href={`#${q.slug}`} className="hover:text-accent">
                        {q.title}
                      </a>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs">{q.time}</td>
                    <td className="px-4 py-2.5 font-mono text-xs">{q.space}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <nav className="mt-12 grid max-w-none gap-3 sm:grid-cols-2">
        {prev ? (
          <Link
            href={`/${subject}/${prev.slug}/`}
            className="rounded-lg border border-border-base p-3 transition-colors hover:border-border-strong"
          >
            <span className="font-mono text-[11px] text-fg-faint">← Previous topic</span>
            <p className="mt-0.5 text-sm font-medium">{prev.title}</p>
          </Link>
        ) : (
          <span />
        )}
        {next && (
          <Link
            href={`/${subject}/${next.slug}/`}
            className="rounded-lg border border-border-base p-3 text-right transition-colors hover:border-border-strong sm:col-start-2"
          >
            <span className="font-mono text-[11px] text-fg-faint">Next topic →</span>
            <p className="mt-0.5 text-sm font-medium">{next.title}</p>
          </Link>
        )}
      </nav>
    </main>
  );
}
