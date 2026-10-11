# DSA Handbook

A structured replacement for [dsa-one-page](https://dsa-one-page.vercel.app/). The old site dumped
one markdown blob per topic. This one gives every algorithm the same five-part treatment:
**concept → the thinking that gets you there → complexity derivation → C++ → dry run.**

Next.js 16 (App Router) · MDX content · static export · C++ code samples.

```bash
pnpm install
pnpm dev      # http://localhost:3000
pnpm build    # static site in ./out
```

## Content model

All content lives in `content/topics/<topic-slug>/`. Nothing in `src/` needs touching to add
material — drop in an `.mdx` file and it appears in the nav, the topic page and the build.

```
content/topics/
  greedy/
    _topic.mdx                      # the topic overview page
    activity-selection.mdx          # one algorithm per file
    min-platforms.mdx
    ...
```

Ordering, titles and the complexity chips all come from frontmatter — the file name only sets the
URL slug.

### Topic frontmatter — `_topic.mdx`

```yaml
---
title: Greedy Algorithms
slug: greedy
order: 1                 # position in the sidebar and home grid
oneLiner: "One sentence on what the technique does."
trigger: "When to reach for it — shown on the home page card."
---
```

### Algorithm frontmatter

```yaml
---
title: Activity Selection
order: 1                 # position within the topic
difficulty: easy         # easy | medium | hard
oneLiner: "One sentence stating the approach, not the problem."
time: "O(n log n)"
timeNote: "sorting dominates"      # tooltip on the complexity chip
space: "O(1)"
spaceNote: "excluding the sort"
tags: [intervals, sorting]
prerequisites: [sorting, comparators]
---
```

### Section convention

Each algorithm page uses the same `##` headings, in this order. They drive the on-page table of
contents, so keep them consistent:

| Heading | Purpose |
| --- | --- |
| `## The problem` | Statement plus a tiny concrete example |
| `## The observation` | The single idea it hinges on — wrap in `<Insight>` |
| `## How you'd get there` | The reasoning chain — `<Reasoning>` + `<Step>` |
| `## The algorithm` | Numbered steps in plain words |
| `## Why it's correct` | `<Proof>` — exchange argument, invariant, etc. |
| `## Complexity` | `<Complexity>` + `<Cost>` rows — a derivation, not a verdict |
| `## Code` | A fenced ```cpp block |
| `## Dry run` | `<Trace>` wrapping a markdown table |
| `## Pitfalls` | `<Pitfall>` — the things that fail in an interview |
| `## Variants` | Nearby problems and how the skeleton bends |
| `## Practice` | Links out |

## MDX components

Available in any content file without importing:

| Component | Use |
| --- | --- |
| `<Insight>` | The key observation. Optional `label`. |
| `<Pitfall>` | Edge cases and traps. Optional `label`. |
| `<Proof title="...">` | Collapsible correctness argument. |
| `<Reasoning>` / `<Step title="...">` | Auto-numbered reasoning chain with a connecting rail. |
| `<Complexity time="..." space="...">` | Header chips plus a derivation body. |
| `<Cost what="..." cost="..." />` | One line of the derivation. |
| `<Trace input="...">` | Dry-run wrapper; put a markdown table inside. |

### Code fences

Fenced blocks are highlighted at build time by Shiki (dual light/dark themes, zero client JS):

````
```cpp showLineNumbers {9,14-17}
````

`showLineNumbers` adds the gutter; the brace list highlights those lines — use it to point at the
line carrying the invariant.

## Authoring notes

MDX treats `{` and `<` in prose as JSX syntax. Write `` `a < b` `` and `` `arr[i]` `` in backticks,
or use words. Inside fenced code blocks there is no such restriction.

## Verifying the C++

Every code sample on the site compiles and reproduces the exact number claimed in its dry run. The
samples use `#include <bits/stdc++.h>`, which is GCC-only — substitute real headers when checking
under Apple clang.
