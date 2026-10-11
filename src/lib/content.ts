import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";

const CONTENT_ROOT = path.join(process.cwd(), "content", "topics");
const TOPIC_FILE = "_topic.mdx";

export type Difficulty = "easy" | "medium" | "hard";

export interface AlgoMeta {
  slug: string;
  topicSlug: string;
  title: string;
  oneLiner: string;
  difficulty: Difficulty;
  /** Headline time complexity, e.g. "O(n log n)". */
  time: string;
  /** Headline auxiliary space, e.g. "O(1)". */
  space: string;
  /** Short reason the headline bound is what it is — shown in comparison tables. */
  timeNote?: string;
  spaceNote?: string;
  tags: string[];
  prerequisites: string[];
  order: number;
}

export interface TopicMeta {
  slug: string;
  title: string;
  oneLiner: string;
  /** One-sentence answer to "when do I reach for this?" — shown on the home grid. */
  trigger: string;
  order: number;
}

export interface Topic extends TopicMeta {
  algos: AlgoMeta[];
}

export interface Doc<T> {
  meta: T;
  body: string;
}

function readMdx(filePath: string) {
  const raw = fs.readFileSync(filePath, "utf8");
  return matter(raw);
}

function topicDirs(): string[] {
  if (!fs.existsSync(CONTENT_ROOT)) return [];
  return fs
    .readdirSync(CONTENT_ROOT, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name);
}

function algoFiles(topicSlug: string): string[] {
  const dir = path.join(CONTENT_ROOT, topicSlug);
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".mdx") && f !== TOPIC_FILE)
    .sort();
}

function toAlgoMeta(topicSlug: string, file: string, data: Record<string, unknown>): AlgoMeta {
  return {
    slug: file.replace(/\.mdx$/, ""),
    topicSlug,
    title: String(data.title ?? file),
    oneLiner: String(data.oneLiner ?? ""),
    difficulty: (data.difficulty as Difficulty) ?? "medium",
    time: String(data.time ?? "—"),
    space: String(data.space ?? "—"),
    timeNote: data.timeNote ? String(data.timeNote) : undefined,
    spaceNote: data.spaceNote ? String(data.spaceNote) : undefined,
    tags: (data.tags as string[]) ?? [],
    prerequisites: (data.prerequisites as string[]) ?? [],
    order: Number(data.order ?? 999),
  };
}

export function getTopics(): Topic[] {
  return topicDirs()
    .map((slug) => {
      const { data } = readMdx(path.join(CONTENT_ROOT, slug, TOPIC_FILE));
      const algos = algoFiles(slug)
        .map((file) => {
          const { data: algoData } = readMdx(path.join(CONTENT_ROOT, slug, file));
          return toAlgoMeta(slug, file, algoData);
        })
        .sort((a, b) => a.order - b.order);

      return {
        slug,
        title: String(data.title ?? slug),
        oneLiner: String(data.oneLiner ?? ""),
        trigger: String(data.trigger ?? ""),
        order: Number(data.order ?? 999),
        algos,
      };
    })
    .sort((a, b) => a.order - b.order);
}

export function getTopic(slug: string): Topic | undefined {
  return getTopics().find((t) => t.slug === slug);
}

export function getTopicDoc(slug: string): Doc<TopicMeta> {
  const { data, content } = readMdx(path.join(CONTENT_ROOT, slug, TOPIC_FILE));
  return {
    meta: {
      slug,
      title: String(data.title ?? slug),
      oneLiner: String(data.oneLiner ?? ""),
      trigger: String(data.trigger ?? ""),
      order: Number(data.order ?? 999),
    },
    body: content,
  };
}

export function getAlgoDoc(topicSlug: string, algoSlug: string): Doc<AlgoMeta> {
  const file = `${algoSlug}.mdx`;
  const { data, content } = readMdx(path.join(CONTENT_ROOT, topicSlug, file));
  return { meta: toAlgoMeta(topicSlug, file, data), body: content };
}

/** Previous / next algorithm within the same topic, for footer navigation. */
export function getAlgoSiblings(topicSlug: string, algoSlug: string) {
  const topic = getTopic(topicSlug);
  if (!topic) return { prev: undefined, next: undefined };
  const i = topic.algos.findIndex((a) => a.slug === algoSlug);
  return { prev: topic.algos[i - 1], next: topic.algos[i + 1] };
}
