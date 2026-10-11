import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";

const CONTENT_ROOT = path.join(process.cwd(), "content", "topics");
const TOPIC_FILE = "_topic.mdx";

export type Difficulty = "easy" | "medium" | "hard";

/** One problem to attempt from memory. Crux and code live in the body, hidden. */
export interface Question {
  slug: string;
  topicSlug: string;
  title: string;
  /** One or two lines. Enough to attempt it, never enough to give it away. */
  statement: string;
  /** Tiny concrete case, shown with the statement. */
  example?: string;
  difficulty: Difficulty;
  time: string;
  space: string;
  order: number;
  /** Rendered inside the card: <Crux> and <Code>, both collapsed. */
  body: string;
}

export interface TopicMeta {
  slug: string;
  title: string;
  oneLiner: string;
  order: number;
}

export interface Topic extends TopicMeta {
  /** Rules + template. Kept short by design. */
  body: string;
  questions: Question[];
}

function read(filePath: string) {
  return matter(fs.readFileSync(filePath, "utf8"));
}

function topicDirs(): string[] {
  if (!fs.existsSync(CONTENT_ROOT)) return [];
  return fs
    .readdirSync(CONTENT_ROOT, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name);
}

function loadQuestions(topicSlug: string): Question[] {
  const dir = path.join(CONTENT_ROOT, topicSlug);
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".mdx") && f !== TOPIC_FILE)
    .map((file) => {
      const { data, content } = read(path.join(dir, file));
      return {
        slug: file.replace(/\.mdx$/, ""),
        topicSlug,
        title: String(data.title ?? file),
        statement: String(data.statement ?? ""),
        example: data.example ? String(data.example) : undefined,
        difficulty: (data.difficulty as Difficulty) ?? "medium",
        time: String(data.time ?? "—"),
        space: String(data.space ?? "—"),
        order: Number(data.order ?? 999),
        body: content,
      };
    })
    .sort((a, b) => a.order - b.order);
}

export function getTopics(): Topic[] {
  return topicDirs()
    .map((slug) => {
      const { data, content } = read(path.join(CONTENT_ROOT, slug, TOPIC_FILE));
      return {
        slug,
        title: String(data.title ?? slug),
        oneLiner: String(data.oneLiner ?? ""),
        order: Number(data.order ?? 999),
        body: content,
        questions: loadQuestions(slug),
      };
    })
    .sort((a, b) => a.order - b.order);
}

export function getTopic(slug: string): Topic | undefined {
  return getTopics().find((t) => t.slug === slug);
}

/** Flat index for the Cmd+K palette — topics and questions in one list. */
export interface SearchEntry {
  kind: "topic" | "question";
  title: string;
  topicTitle: string;
  href: string;
  hint?: string;
}

export function getSearchIndex(): SearchEntry[] {
  const out: SearchEntry[] = [];
  for (const topic of getTopics()) {
    out.push({
      kind: "topic",
      title: topic.title,
      topicTitle: topic.title,
      href: `/${topic.slug}/`,
      hint: topic.oneLiner,
    });
    for (const q of topic.questions) {
      out.push({
        kind: "question",
        title: q.title,
        topicTitle: topic.title,
        href: `/${topic.slug}/#${q.slug}`,
        hint: q.statement,
      });
    }
  }
  return out;
}

export function getTopicNeighbours(slug: string) {
  const topics = getTopics();
  const i = topics.findIndex((t) => t.slug === slug);
  return { prev: topics[i - 1], next: topics[i + 1] };
}
