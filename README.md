# DSA Revision

A revision site, not a textbook. Each topic is **one page**: 2–3 rules, a code template with worked
instantiations, then problems whose crux and code stay hidden until you ask.

Next.js 16 · MDX · static export · C++.

```bash
pnpm install
pnpm dev      # http://localhost:3000
pnpm build    # static site in ./out
```

**⌘K / Ctrl+K** opens the jump palette — fuzzy-matches topics and problems, arrows + enter to go.

## Content model

Everything lives in `content/topics/<topic>/`. Add an `.mdx` file and it shows up in the sidebar,
the palette, the page and the complexity recap. No code changes.

```
content/topics/greedy/
  _topic.mdx                 # rules + template  (keep it short)
  activity-selection.mdx     # one problem per file
  min-platforms.mdx
  ...
```

Questions are anchors on the topic page, not separate routes — so a whole topic revises in one
scroll.

### Topic file — `_topic.mdx`

```yaml
---
title: Greedy Algorithms
slug: greedy
order: 1                  # sidebar position
oneLiner: "Sort by the right key, then one linear scan."
---
```

Body is `## Rules`, `## Template`, `## Using it`, and optionally `## Where greedy dies`. Keep the
whole file under ~70 lines; if it is growing, the material belongs in a problem's crux instead.

### Problem file

```yaml
---
title: Activity Selection
order: 1
difficulty: easy          # easy | medium | hard
statement: "One or two lines. Enough to attempt, never enough to give away."
example: "(1,4) (3,5) (0,6)  →  3"     # \n for multi-line
time: "O(n log n)"        # shown only in the recap table, never on the card
space: "O(1)"
---

<Crux>
2–4 lines: the rule, why it works, the trap. Then complexity.
</Crux>

<Code>

```cpp
// the implementation
```

</Code>
```

`<Crux>` and `<Code>` render as collapsed `<details>` — plain HTML, no client JS, nothing revealed
until clicked.

## Components

| Component | Use |
| --- | --- |
| `<Crux>` | Hidden. The idea in 2–4 lines, ending with complexity. |
| `<Code>` | Hidden. One fenced ```cpp block. |
| `<Rules>` / `<Rule>` | Auto-numbered rule cards on a topic page. |
| `<Fails>` | Compact "where this breaks" table. |
| `<Note>` | One-line aside. |

## Authoring notes

- MDX reads `{` and `<` in prose as JSX. Write `` `a < b` `` in backticks. No restriction inside
  fenced code.
- The "Using it" section should be **code with trailing comments mapping to the template**, not
  prose. One instantiation per distinct shape.
- Keep a crux short enough that reading it is faster than re-deriving it. That is the whole test.

## Verifying the C++

Code samples are extracted straight from the `.mdx` files, compiled, and checked against the
`example:` value in their own frontmatter. Samples omit `#include` lines for brevity; the harness
supplies them.
