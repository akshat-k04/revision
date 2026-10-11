import Link from "next/link";
import { notFound } from "next/navigation";
import { getTopics, getTopic, getTopicDoc } from "@/lib/content";
import { Mdx, extractToc } from "@/lib/mdx";
import { Toc } from "@/components/toc";
import { Breadcrumbs, DifficultyTag, ComplexityPill } from "@/components/ui";

export function generateStaticParams() {
  return getTopics().map((t) => ({ topic: t.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ topic: string }> }) {
  const { topic: slug } = await params;
  const topic = getTopic(slug);
  return { title: topic?.title ?? "Topic", description: topic?.oneLiner };
}

export default async function TopicPage({ params }: { params: Promise<{ topic: string }> }) {
  const { topic: slug } = await params;
  const topic = getTopic(slug);
  if (!topic) notFound();

  const doc = getTopicDoc(slug);
  const toc = extractToc(doc.body);

  return (
    <>
      <main className="min-w-0 flex-1 py-12 lg:px-10">
        <Breadcrumbs trail={[{ label: "Home", href: "/" }, { label: topic.title }]} />

        <h1 className="text-3xl font-semibold tracking-tight text-balance">{topic.title}</h1>
        <p className="mt-3 max-w-2xl text-fg-muted">{topic.oneLiner}</p>

        <article className="prose-handbook prose mt-8 max-w-2xl">
          <Mdx source={doc.body} />
        </article>

        {topic.algos.length > 0 && (
          <section className="mt-14 max-w-2xl">
            <h2 className="mb-1 text-xl font-semibold tracking-tight">Algorithms in this topic</h2>
            <p className="mb-5 text-sm text-fg-muted">
              Worked through in order — each one builds on the pattern before it.
            </p>

            <ul className="space-y-3">
              {topic.algos.map((algo, i) => (
                <li key={algo.slug}>
                  <Link
                    href={`/${topic.slug}/${algo.slug}/`}
                    className="group block rounded-xl border border-border-base bg-bg-raised p-5 transition-colors hover:border-border-strong"
                    style={{ boxShadow: "var(--shadow-card)" }}
                  >
                    <div className="flex items-baseline gap-3">
                      <span className="font-mono text-xs text-fg-faint">
                        {String(i + 1).padStart(2, "0")}
                      </span>
                      <h3 className="font-semibold tracking-tight group-hover:text-accent">
                        {algo.title}
                      </h3>
                      <span className="ml-auto">
                        <DifficultyTag level={algo.difficulty} />
                      </span>
                    </div>
                    <p className="mt-2 pl-8 text-sm text-fg-muted">{algo.oneLiner}</p>
                    <div className="mt-3 flex flex-wrap gap-2 pl-8">
                      <ComplexityPill kind="time" value={algo.time} title={algo.timeNote} />
                      <ComplexityPill kind="space" value={algo.space} title={algo.spaceNote} />
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>

      <Toc entries={toc} />
    </>
  );
}
