import Link from "next/link";
import { notFound } from "next/navigation";
import { getTopics, getTopic, getAlgoDoc, getAlgoSiblings } from "@/lib/content";
import { Mdx, extractToc } from "@/lib/mdx";
import { Toc } from "@/components/toc";
import { Breadcrumbs, DifficultyTag, ComplexityPill, Tag } from "@/components/ui";

export function generateStaticParams() {
  return getTopics().flatMap((t) => t.algos.map((a) => ({ topic: t.slug, algo: a.slug })));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ topic: string; algo: string }>;
}) {
  const { topic, algo } = await params;
  try {
    const { meta } = getAlgoDoc(topic, algo);
    return { title: meta.title, description: meta.oneLiner };
  } catch {
    return { title: "Not found" };
  }
}

export default async function AlgoPage({
  params,
}: {
  params: Promise<{ topic: string; algo: string }>;
}) {
  const { topic: topicSlug, algo: algoSlug } = await params;
  const topic = getTopic(topicSlug);
  if (!topic) notFound();

  const doc = getAlgoDoc(topicSlug, algoSlug);
  const toc = extractToc(doc.body);
  const { prev, next } = getAlgoSiblings(topicSlug, algoSlug);
  const { meta } = doc;

  return (
    <>
      <main className="min-w-0 flex-1 py-12 lg:px-10">
        <Breadcrumbs
          trail={[
            { label: "Home", href: "/" },
            { label: topic.title, href: `/${topic.slug}/` },
            { label: meta.title },
          ]}
        />

        <header className="max-w-2xl">
          <h1 className="text-3xl font-semibold tracking-tight text-balance">{meta.title}</h1>
          <p className="mt-3 text-fg-muted">{meta.oneLiner}</p>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <DifficultyTag level={meta.difficulty} />
            <ComplexityPill kind="time" value={meta.time} title={meta.timeNote} />
            <ComplexityPill kind="space" value={meta.space} title={meta.spaceNote} />
          </div>

          {meta.prerequisites.length > 0 && (
            <p className="mt-4 text-[13px] text-fg-faint">
              <span className="font-medium text-fg-muted">Assumes you know:</span>{" "}
              {meta.prerequisites.join(", ")}
            </p>
          )}
        </header>

        <article className="prose-handbook prose mt-10 max-w-2xl">
          <Mdx source={doc.body} />
        </article>

        {meta.tags.length > 0 && (
          <div className="mt-12 flex max-w-2xl flex-wrap gap-2 border-t border-border-base pt-6">
            {meta.tags.map((tag) => (
              <Tag key={tag}>{tag}</Tag>
            ))}
          </div>
        )}

        <nav className="mt-10 grid max-w-2xl gap-3 sm:grid-cols-2">
          {prev ? (
            <Link
              href={`/${topic.slug}/${prev.slug}/`}
              className="rounded-lg border border-border-base p-4 transition-colors hover:border-border-strong"
            >
              <span className="font-mono text-[11px] text-fg-faint">← Previous</span>
              <p className="mt-1 text-sm font-medium">{prev.title}</p>
            </Link>
          ) : (
            <span />
          )}
          {next && (
            <Link
              href={`/${topic.slug}/${next.slug}/`}
              className="rounded-lg border border-border-base p-4 text-right transition-colors hover:border-border-strong sm:col-start-2"
            >
              <span className="font-mono text-[11px] text-fg-faint">Next →</span>
              <p className="mt-1 text-sm font-medium">{next.title}</p>
            </Link>
          )}
        </nav>
      </main>

      <Toc entries={toc} />
    </>
  );
}
