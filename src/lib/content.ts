import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";

const CONTENT_ROOT = path.join(process.cwd(), "content", "topics");
const TOPIC_FILE = "_topic.mdx";

export type Difficulty = "easy" | "medium" | "hard";

export type PartId = "machinery" | "state" | "patterns" | "reference";

/** The three kinds of hard, plus a know-of shelf. Order drives the sidebar. */
export const PARTS: { id: PartId; title: string; blurb: string }[] = [
  {
    id: "machinery",
    title: "Machinery",
    blurb: "You know which structure it is — can you write one?",
  },
  {
    id: "state",
    title: "State",
    blurb: "You know it's DP — can you define the state?",
  },
  {
    id: "patterns",
    title: "Patterns",
    blurb: "The structure is trivial. Seeing the move is not.",
  },
  {
    id: "reference",
    title: "Reference",
    blurb: "Know-of, not know-how. Enough to talk about it.",
  },
];

/** One problem to attempt from memory. Crux and code live in the body, hidden. */
export interface Question {
  slug: string;
  topicSlug: string;
  title: string;
  difficulty: Difficulty;
  time: string;
  space: string;
  order: number;
  /** Statement, <Spec>, <Example>, then the collapsed <Crux> and <Code>. */
  body: string;
}

export interface TopicMeta {
  slug: string;
  title: string;
  oneLiner: string;
  part: PartId;
  /** Heading for the cards section — "Problems" by default, "Algorithms" for graph. */
  itemsLabel: string;
  order: number;
}

/** A named template block on a topic page, exposed so the nav can link to it. */
export interface TemplateRef {
  slug: string;
  name: string;
}

/** Must match the id the <Template> component derives from its name. */
export function templateSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");
}

function extractTemplates(body: string): TemplateRef[] {
  const out: TemplateRef[] = [];
  const re = /<Template\s+name="([^"]+)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body)) !== null) {
    out.push({ name: m[1], slug: templateSlug(m[1]) });
  }
  return out;
}

export interface Topic extends TopicMeta {
  /** Rules + template. Kept short by design. */
  body: string;
  templates: TemplateRef[];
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
        part: (data.part as PartId) ?? "patterns",
        itemsLabel: String(data.itemsLabel ?? "Problems"),
        order: Number(data.order ?? 999),
        body: content,
        templates: extractTemplates(content),
        questions: loadQuestions(slug),
      };
    })
    .sort((a, b) => a.order - b.order);
}

/** Topics bucketed by part, in PARTS order, empty parts dropped. */
export function getTopicsByPart() {
  const topics = getTopics();
  return PARTS.map((part) => ({
    ...part,
    topics: topics.filter((t) => t.part === part.id),
  })).filter((g) => g.topics.length > 0);
}

/**
 * A topic body mixes prose with <Template> blocks. Each wants different
 * treatment on the page — prose sections and templates are dark blocks,
 * bare section headings stay light — so split the source into pieces.
 */
export type BodySegment =
  | { kind: "heading"; source: string }   // a lone "## X" — render light, no block
  | { kind: "prose"; source: string }     // a section with real content — dark block
  | { kind: "template"; source: string }; // <Template> — brings its own dark block

/** Split on `## ` headings, ignoring any that sit inside a fenced code block. */
function splitSections(markdown: string): string[] {
  const lines = markdown.split("\n");
  const out: string[] = [];
  let current: string[] = [];
  let inFence = false;

  for (const line of lines) {
    if (/^\s*```/.test(line)) inFence = !inFence;

    if (!inFence && /^##\s+/.test(line) && current.some((l) => l.trim())) {
      out.push(current.join("\n"));
      current = [];
    }
    current.push(line);
  }
  if (current.some((l) => l.trim())) out.push(current.join("\n"));
  return out;
}

export function splitBody(body: string): BodySegment[] {
  const out: BodySegment[] = [];

  const pushProse = (chunk: string) => {
    for (const section of splitSections(chunk)) {
      const trimmed = section.trim();
      if (!trimmed) continue;
      // A section that is nothing but its heading introduces the blocks below
      // it, so it reads better as a plain light label than as a dark slab.
      const withoutHeadings = trimmed.replace(/^#{2,6}\s+.*$/gm, "").trim();
      out.push({ kind: withoutHeadings ? "prose" : "heading", source: trimmed });
    }
  };

  const re = /<Template[\s\S]*?<\/Template>/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body)) !== null) {
    pushProse(body.slice(last, m.index));
    out.push({ kind: "template", source: m[0] });
    last = m.index + m[0].length;
  }
  pushProse(body.slice(last));

  return out;
}

export function getTopic(slug: string): Topic | undefined {
  return getTopics().find((t) => t.slug === slug);
}

/** Flat index for the Cmd+K palette — topics and questions in one list. */
export interface SearchEntry {
  kind: "topic" | "template" | "question";
  title: string;
  topicTitle: string;
  href: string;
}

export function getSearchIndex(): SearchEntry[] {
  const out: SearchEntry[] = [];
  for (const topic of getTopics()) {
    out.push({
      kind: "topic",
      title: topic.title,
      topicTitle: topic.title,
      href: `/${topic.slug}/`,
    });
    for (const tpl of topic.templates) {
      out.push({
        kind: "template",
        title: tpl.name,
        topicTitle: topic.title,
        href: `/${topic.slug}/#${tpl.slug}`,
      });
    }
    for (const q of topic.questions) {
      out.push({
        kind: "question",
        title: q.title,
        topicTitle: topic.title,
        href: `/${topic.slug}/#${q.slug}`,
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
