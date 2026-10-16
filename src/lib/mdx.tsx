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

export function Mdx({ source }: { source: string }) {
  return (
    <MDXRemote
      source={source}
      components={mdxComponents}
      options={{
        mdxOptions: {
          remarkPlugins: [remarkGfm],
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
