import type { Question } from "@/lib/content";
import { Mdx } from "@/lib/mdx";
import { DifficultyTag } from "@/components/ui";

/**
 * A problem to attempt from memory. The body opens with the full statement,
 * spec and example — all visible. Crux and code sit behind reveals at the end.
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

      <div className="prose-question mt-3 pl-8 text-[15px]">
        <Mdx source={question.body} />
      </div>
    </article>
  );
}
