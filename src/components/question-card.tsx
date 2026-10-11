import type { Question } from "@/lib/content";
import { Mdx } from "@/lib/mdx";
import { DifficultyTag } from "@/components/ui";

/**
 * A problem to attempt from memory. The statement and example are visible;
 * the crux and the code live behind reveals inside the MDX body.
 */
export function QuestionCard({ question, index }: { question: Question; index: number }) {
  return (
    <article
      id={question.slug}
      className="scroll-mt-20 rounded-xl border border-border-base bg-bg-raised p-5"
      style={{ boxShadow: "var(--shadow-card)" }}
    >
      <header className="flex items-baseline gap-3">
        <span className="font-mono text-xs text-fg-faint">
          {String(index + 1).padStart(2, "0")}
        </span>
        <h3 className="flex-1 font-semibold tracking-tight">
          <a href={`#${question.slug}`} className="hover:text-accent">
            {question.title}
          </a>
        </h3>
        <DifficultyTag level={question.difficulty} />
      </header>

      <p className="mt-2 pl-8 text-[15px] text-fg-muted">{question.statement}</p>

      {question.example && (
        <pre className="mt-2.5 ml-8 overflow-x-auto rounded-md bg-bg-sunken px-3 py-2 font-mono text-xs leading-relaxed text-fg-muted">
          {question.example}
        </pre>
      )}

      <div className="mt-4 flex flex-wrap items-start gap-x-3 gap-y-3 pl-8 [&_details]:min-w-0">
        <Mdx source={question.body} />
      </div>
    </article>
  );
}
