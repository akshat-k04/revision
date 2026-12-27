import { MDXRemote } from "next-mdx-remote/rsc";
import remarkGfm from "remark-gfm";
import rehypeSlug from "rehype-slug";
import rehypeAutolinkHeadings from "rehype-autolink-headings";
import rehypePrettyCode, { type Options as PrettyCodeOptions } from "rehype-pretty-code";
import { mdxComponents } from "@/components/mdx";

const prettyCodeOptions: PrettyCodeOptions = {
  // One dark theme for both modes: code is always a dark slab on a light page,
  // which is the contrast that makes it findable while scrolling.
  theme: "nord",
  defaultLang: "cpp",
  keepBackground: false,
};

/**
 * Turn ```mermaid fences into <Mermaid code="…" /> before rehype-pretty-code
 * sees them. A string attribute survives next-mdx-remote; a `{…}` one doesn't.
 */
interface MdNode {
  type: string;
  lang?: string | null;
  value?: string;
  children?: MdNode[];
  [key: string]: unknown;
}

function remarkMermaid() {
  const walk = (node: MdNode) => {
    node.children?.forEach((child, i) => {
      if (child.type === "code" && child.lang === "mermaid") {
        node.children![i] = {
          type: "mdxJsxFlowElement",
          name: "Mermaid",
          attributes: [{ type: "mdxJsxAttribute", name: "code", value: child.value ?? "" }],
          children: [],
        };
      } else walk(child);
    });
  };
  return (tree: MdNode) => walk(tree);
}

export function Mdx({ source }: { source: string }) {
  return (
    <MDXRemote
      source={source}
      components={mdxComponents}
      options={{
        mdxOptions: {
          remarkPlugins: [remarkGfm, remarkMermaid],
          rehypePlugins: [
            rehypeSlug,
            [
              rehypeAutolinkHeadings,
              {
                behavior: "append",
                properties: { className: ["heading-anchor"], ariaHidden: true, tabIndex: -1 },
                content: { type: "text", value: "#" },
              },
            ],
            [rehypePrettyCode, prettyCodeOptions],
          ],
        },
      }}
    />
  );
}

/** Pull `## ` / `### ` headings out of raw MDX to build the on-page TOC. */
export interface TocEntry {
  id: string;
  text: string;
  level: 2 | 3;
}

export function extractToc(source: string): TocEntry[] {
  const entries: TocEntry[] = [];
  let inFence = false;

  for (const line of source.split("\n")) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;

    const match = /^(#{2,3})\s+(.+?)\s*$/.exec(line);
    if (!match) continue;

    const text = match[2].replace(/`/g, "").trim();
    entries.push({
      level: match[1].length as 2 | 3,
      text,
      // Must match rehype-slug's github-slugger output.
      id: text
        .toLowerCase()
        .replace(/[^\w\s-]/g, "")
        .trim()
        .replace(/\s+/g, "-"),
    });
  }

  return entries;
}
