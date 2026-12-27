import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";

const CONTENT_ROOT = path.join(process.cwd(), "content");
const SUBJECT_FILE = "_subject.mdx";
const TOPIC_FILE = "_topic.mdx";

export type Difficulty = "easy" | "medium" | "hard";

/**
 * A subject is a whole body of material — DSA, Kafka, Cassandra. Each owns its
 * own parts, because the way DSA splits (machinery / state / patterns) means
 * nothing to a database.
 */
export interface Part {
  id: string;
  title: string;
  blurb: string;
}

export interface SubjectMeta {
  slug: string;
  title: string;
  oneLiner: string;
  /** Heading for a subject's topic list — "Topics" by default. */
  itemsLabel: string;
  parts: Part[];
  /** Study priority — 1 is core, 2 is later. Subjects group by it, then sort by order. */
  priority: number;
  order: number;
}

export interface Subject extends SubjectMeta {
  topics: Topic[];
}

/** One problem to attempt from memory. Crux and code live in the body, hidden. */
export interface Question {
  slug: string;
  topicSlug: string;
  subjectSlug: string;
  title: string;
  /** Absent on non-DSA cards (Kafka etc.), which have no difficulty or complexity. */
  difficulty?: Difficulty;
  time: string;
  space: string;
  order: number;
  body: string;
}

export interface TopicMeta {
  slug: string;
  subjectSlug: string;
  title: string;
  oneLiner: string;
  /** Which of the subject's parts this belongs to. */
  part: string;
  /** Heading for the cards section — "Problems" by default. */
  itemsLabel: string;
  order: number;
}

export interface Topic extends TopicMeta {
  body: string;
  templates: TemplateRef[];
  questions: Question[];
}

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
  while ((m = re.exec(body)) !== null) out.push({ name: m[1], slug: templateSlug(m[1]) });
  return out;
}

function read(filePath: string) {
  return matter(fs.readFileSync(filePath, "utf8"));
}

function dirsIn(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name);
}

function loadQuestions(subjectSlug: string, topicSlug: string): Question[] {
  const dir = path.join(CONTENT_ROOT, subjectSlug, topicSlug);
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".mdx") && f !== TOPIC_FILE)
    .map((file) => {
      const { data, content } = read(path.join(dir, file));
      return {
        slug: file.replace(/\.mdx$/, ""),
        topicSlug,
        subjectSlug,
        title: String(data.title ?? file),
        difficulty: data.difficulty as Difficulty | undefined,
        time: String(data.time ?? "—"),
        space: String(data.space ?? "—"),
        order: Number(data.order ?? 999),
        body: content,
      };
    })
    .sort((a, b) => a.order - b.order);
}

function loadTopics(subjectSlug: string): Topic[] {
  return dirsIn(path.join(CONTENT_ROOT, subjectSlug))
    // A folder becomes a topic only once it has its _topic.mdx — an empty
    // folder created ahead of its content must not break the whole site.
    .filter((slug) => fs.existsSync(path.join(CONTENT_ROOT, subjectSlug, slug, TOPIC_FILE)))
    .map((slug) => {
      const { data, content } = read(path.join(CONTENT_ROOT, subjectSlug, slug, TOPIC_FILE));
      return {
        slug,
        subjectSlug,
        title: String(data.title ?? slug),
        oneLiner: String(data.oneLiner ?? ""),
        part: String(data.part ?? ""),
        itemsLabel: String(data.itemsLabel ?? "Problems"),
        order: Number(data.order ?? 999),
        body: content,
        templates: extractTemplates(content),
        questions: loadQuestions(subjectSlug, slug),
      };
    })
    .sort((a, b) => a.order - b.order);
}

export function getSubjects(): Subject[] {
  return dirsIn(CONTENT_ROOT)
    .filter((slug) => fs.existsSync(path.join(CONTENT_ROOT, slug, SUBJECT_FILE)))
    .map((slug) => {
      const { data } = read(path.join(CONTENT_ROOT, slug, SUBJECT_FILE));
      return {
        slug,
        title: String(data.title ?? slug),
        oneLiner: String(data.oneLiner ?? ""),
        itemsLabel: String(data.itemsLabel ?? "Topics"),
        parts: (data.parts as Part[]) ?? [],
        priority: Number(data.priority ?? 1),
        order: Number(data.order ?? 999),
        topics: loadTopics(slug),
      };
    })
    .sort((a, b) => a.priority - b.priority || a.order - b.order);
}

export function getSubject(slug: string): Subject | undefined {
  return getSubjects().find((s) => s.slug === slug);
}

export function getTopic(subjectSlug: string, topicSlug: string): Topic | undefined {
  return getSubject(subjectSlug)?.topics.find((t) => t.slug === topicSlug);
}

/**
 * A subject's topics bucketed by its own parts, in declared order. Topics with
 * no part (or a subject that declares none) fall into one unnamed group, so a
 * flat subject like Kafka needs no parts at all.
 */
export function getPartGroups(subject: Subject) {
  if (subject.parts.length === 0)
    return subject.topics.length
      ? [{ id: "", title: subject.itemsLabel, blurb: "", topics: subject.topics }]
      : [];

  const groups = subject.parts.map((part) => ({
    ...part,
    topics: subject.topics.filter((t) => t.part === part.id),
  }));
  const orphans = subject.topics.filter((t) => !subject.parts.some((p) => p.id === t.part));
  if (orphans.length) groups.push({ id: "", title: "Other", blurb: "", topics: orphans });

  return groups.filter((g) => g.topics.length > 0);
}

export function getTopicNeighbours(subjectSlug: string, topicSlug: string) {
  const topics = getSubject(subjectSlug)?.topics ?? [];
  const i = topics.findIndex((t) => t.slug === topicSlug);
  return { prev: topics[i - 1], next: topics[i + 1] };
}

/* ------------------------------------------------------------------ *
 * Body segmentation — prose sections and templates become separate blocks
 * ------------------------------------------------------------------ */

export type BodySegment =
  | { kind: "heading"; source: string }
  | { kind: "prose"; source: string }
  | { kind: "template"; source: string };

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

/* ------------------------------------------------------------------ *
 * Search index — spans every subject
 * ------------------------------------------------------------------ */

export interface SearchEntry {
  kind: "subject" | "topic" | "template" | "question";
  title: string;
  context: string;
  href: string;
}

export function getSearchIndex(): SearchEntry[] {
  const out: SearchEntry[] = [];
  const subjects = getSubjects();
  const many = subjects.length > 1;

  for (const subject of subjects) {
    if (many)
      out.push({
        kind: "subject",
        title: subject.title,
        context: "",
        href: `/${subject.slug}/`,
      });

    for (const topic of subject.topics) {
      const base = `/${subject.slug}/${topic.slug}/`;
      const context = many ? subject.title : "";
      out.push({ kind: "topic", title: topic.title, context, href: base });

      for (const tpl of topic.templates)
        out.push({ kind: "template", title: tpl.name, context: topic.title, href: `${base}#${tpl.slug}` });

      for (const q of topic.questions)
        out.push({ kind: "question", title: q.title, context: topic.title, href: `${base}#${q.slug}` });
    }
  }
  return out;
}
