import Link from "next/link";
import { getPartGroups, type Subject, type Topic } from "@/lib/content";
import { RandomTopicButton } from "@/components/random-topic";

/** "6 templates · 3 problems", dropping whichever side is zero. */
function countLabel(topic: Topic): string {
  const parts: string[] = [];
  if (topic.templates.length)
    parts.push(`${topic.templates.length} template${topic.templates.length === 1 ? "" : "s"}`);
  if (topic.questions.length)
    parts.push(
      `${topic.questions.length} ${topic.itemsLabel.toLowerCase().replace(/s$/, "")}${
        topic.questions.length === 1 ? "" : "s"
      }`,
    );
  return parts.join(" · ");
}

/**
 * A subject's topic list. Rendered at /<subject>/, and also at / when there is
 * only one subject — a redirect would be cleaner but produces an error page
 * under `output: export`.
 */
export function SubjectBody({ subject }: { subject: Subject }) {
  const groups = getPartGroups(subject);
  const problems = subject.topics.reduce((n, t) => n + t.questions.length, 0);
  const templates = subject.topics.reduce((n, t) => n + t.templates.length, 0);
  const empty = subject.topics.length === 0;
  // "problems" for DSA, "questions" for Kafka — whatever the topics call their cards.
  const itemWord = (subject.topics.find((t) => t.questions.length)?.itemsLabel ?? "Problems").toLowerCase();

  return (
    <main className="min-w-0 flex-1 px-1 py-9 lg:ml-6">
      <header className="content-dark rounded-xl border border-border-base bg-bg px-5 py-5">
        <h1 className="text-2xl font-semibold tracking-tight">{subject.title}</h1>
        <p className="mt-2 max-w-xl text-sm text-fg-muted">{subject.oneLiner}</p>

        {!empty && (
          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-border-base pt-4 font-mono text-xs text-fg-faint">
            <span>
              <span className="text-fg">{subject.topics.length}</span> topics
            </span>
            {templates > 0 && (
              <span>
                <span className="text-fg">{templates}</span> templates
              </span>
            )}
            {problems > 0 && (
              <span>
                <span className="text-fg">{problems}</span> {itemWord}
              </span>
            )}
            <span className="ml-auto">
              <RandomTopicButton
                variant="inline"
                hrefs={subject.topics.map((t) => `/${subject.slug}/${t.slug}/`)}
                label="Random topic"
                title={`Open a random ${subject.title} topic`}
              />
            </span>
            <span>
              <kbd className="rounded border border-border-base bg-bg-sunken px-1">⌘K</kbd> to jump
              anywhere
            </span>
          </div>
        )}
      </header>

      {empty && (
        <div className="content-dark mt-4 rounded-xl border border-dashed border-border-strong bg-bg px-5 py-8 text-center">
          <p className="text-sm text-fg-muted">Nothing here yet.</p>
          <p className="mt-2 font-mono text-xs text-fg-faint">
            Add a folder under <span className="text-fg-muted">content/{subject.slug}/</span> with
            a <span className="text-fg-muted">_topic.mdx</span> and it appears here.
          </p>
        </div>
      )}

      <div className="mt-8 space-y-10">
        {groups.map((group) => (
          <section key={group.id || group.title}>
            <h2 className="font-mono text-base font-bold tracking-[0.12em] text-fg uppercase">
              {group.title}
            </h2>
            {group.blurb && <p className="mt-1.5 text-sm text-fg-muted">{group.blurb}</p>}

            <ul className="mt-4 grid gap-4 sm:grid-cols-2">
              {group.topics.map((topic) => (
                <li key={topic.slug}>
                  <Link
                    href={`/${subject.slug}/${topic.slug}/`}
                    className="content-dark group flex h-full flex-col rounded-xl border border-border-base bg-bg p-4 transition-colors hover:border-border-strong"
                  >
                    <h3 className="font-semibold tracking-tight group-hover:text-accent">
                      {topic.title}
                    </h3>
                    <p className="mt-1.5 flex-1 text-sm text-fg-muted">{topic.oneLiner}</p>
                    <p className="mt-3 font-mono text-[11px] text-fg-faint">
                      {countLabel(topic)}
                    </p>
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
