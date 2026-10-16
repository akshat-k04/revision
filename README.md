# DSA Revision

A revision site, not a textbook. Each topic is **one page**: 2–3 rules, a code template with worked
instantiations, then problems whose crux and code stay hidden until you ask.

Next.js 16 · MDX · static export · C++.

**Theme.** One fixed design, no light/dark toggle. The page is light and every **block of
content** is dark, with the light page showing through between them:

- light — page background, headings, prose, section labels, callouts
  (the shell tint toggles between blue and yellow via the header button; the
  yellow is luminance-matched to the blue, so no contrast ratio changes)
- dark — the sidebar, each `<Template>`, each problem card, the complexity recap

The rule is *boxed content is dark, connective text is light*. A topic body mixes prose with
`<Template>` blocks, so `splitBody()` in `lib/content.ts` cuts it into segments: each `##` section
with real content becomes its own dark block, a section that is **only** a heading stays light
(it introduces the blocks under it), and templates render as the blocks they already are. It works through `.content-dark`,
which redefines the same token names (`--bg`, `--fg`, `--border`, …) on whichever element carries
it. Components only ever reference those tokens, so none of them know a theme exists — to make
something a dark block, add the class. To retune the dark, edit that one block in `globals.css`.

```bash
pnpm install
pnpm dev      # http://localhost:3000
pnpm build    # static site in ./out
```

**⌘K / Ctrl+K** opens the jump palette — fuzzy-matches topics and problems, arrows + enter to go.

## Content model

Three levels: **subject → topic → card**.

```
content/
  dsa/
    _subject.mdx            # title, oneLiner, and this subject's parts
    range-query/
      _topic.mdx            # rules + templates
      prefix-sum.mdx        # one card
  kafka/
    _subject.mdx
    partitions/
      _topic.mdx
```

Routes follow the folders: `/dsa/range-query/#prefix-sum`. Add a directory with a `_subject.mdx`
and it appears on its own, in the sidebar's subject switcher and in ⌘K — no code changes.

**Parts belong to the subject, not the app.** DSA splits by what makes the material hard; a
database subject would split differently, or not at all. Declare them in `_subject.mdx`:

```yaml
parts:
  - id: machinery
    title: Machinery
    blurb: You know which structure it is — can you write one?
```

A subject that declares none gets one unnamed group, so a flat subject needs no parts. A topic
names its part with `part: machinery`; topics naming a part the subject does not declare land in
an "Other" group rather than disappearing.

`/` is always the subject chooser, even with one subject. Going into a subject reveals its topics,
and the sidebar there is pinned with a **Subject** switcher above the parts, so moving between
subjects never needs a trip back to the root. The base page has no sidebar — there is no subject
selected yet.

Do not `redirect()` from `/` to the only subject: under `output: export` that emits an error page
rather than a redirect.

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

The body opens with the **full problem statement** — visible, and complete enough to actually
attempt. Only `<Crux>` and `<Code>` are hidden.

```yaml
---
title: Activity Selection
order: 1
difficulty: easy          # easy | medium | hard
time: "O(n log n)"        # shown only in the recap table, never on the card
space: "O(1)"
---

Prose statement: what you are given, what counts as a conflict, what to return.
Two to four lines, unambiguous.

<Spec
  input="n, arrays s[1..n] and f[1..n]"
  output="maximum count of mutually non-overlapping activities"
  limits="1 ≤ n ≤ 1e5 · 0 ≤ s[i] ≤ f[i] ≤ 1e9"
/>

<Example>

```text
s = [1, 3, 0]
f = [4, 5, 6]

-> 3
```

</Example>

<Crux>
2–4 lines: the rule, why it works, the trap. Then complexity.
</Crux>

<Code>

```cpp
// the implementation
```

</Code>
```

## Components

| Component | Use |
| --- | --- |
| `<Spec>` | Visible. `input` / `output` / `limits` — makes a problem well-posed. |
| `<Example>` | Visible. Wraps a fenced ```text block with the sample case. |
| `<UseWhen>` | Visible. 1–2 lines: when you reach for this. |
| `<Crux>` | Hidden. The idea in 2–4 lines, ending with complexity. Takes `label`. |
| `<Logic>` | Hidden. Numbered construction reasoning — use instead of `<Crux>` where the point is *how you build the code*, not a one-line trick. |
| `<Code>` | Hidden. One fenced ```cpp block. |
| `<Template name="..." note="..." open>` | Collapsible block on a topic page. The `name` becomes its anchor id, and it is picked up automatically by the sidebar and ⌘K — so anything substantial belongs in one. |
| `<Rules>` / `<Rule>` | Auto-numbered rule cards on a topic page. |
| `<Fails>` / `<Fail>` | Where the technique breaks. Each `<Fail>` states the problem, names the tempting rule, and gives a concrete counterexample. |
| `<Note>` | One-line aside. |

## Naming in code samples

Single letters that aren't obvious get spelled out, so a sample reads without decoding:

| Name | Means |
| --- | --- |
| `treeIndx` | the node's slot in the segment-tree array `t` (children `2*treeIndx`, `2*treeIndx+1`) |
| `ini`, `end` | the range **that node owns** |
| `l`, `r` | the range **being asked about** — deliberately different letters from `ini`/`end` |
| `indx` | a position in the **original** array, never in `t` |
| `value` | a value being written or added |

`add` stays `add` in lazy propagation — it names the operation, which `value` would lose.

**Bit shifts.** Avoid `<<` / `>>` where plain arithmetic reads the same: precompute a `pw[k] = 2^k`
table, or use `% 2` and `/= 2` to walk a number's binary digits. Where shifts really are the right
tool — bitmask DP, where they express set operations — keep them but state the arithmetic:

```
//   1 << i          == 2^i                  the set holding only vertex i
//   mask >> i & 1   == (mask / 2^i) mod 2   bit i — is vertex i in the set?
//   mask | (1 << i) == mask + 2^i           add vertex i (when it wasn't there)
```

## Authoring notes

- MDX reads `{` and `<` in prose as JSX. Write `` `a < b` `` in backticks. No restriction inside
  fenced code.
- **A blank line inside a `{...}` MDX expression silently truncates it** — the element renders
  empty with no error. Always put multi-line sample data in a fenced block inside `<Example>`,
  never in a template literal.
- The "Using it" section should be **code with trailing comments mapping to the template**, not
  prose. One instantiation per distinct shape.
- Keep a crux short enough that reading it is faster than re-deriving it. That is the whole test.
- A `// CONCRETE —` block names the problem, states it in two or three lines, and gives at least
  one worked `input -> output`. A reader should never have to infer what the function solves from
  its body.
- **The exception:** a structure you cannot re-derive by drawing it gets a full from-scratch
  explanation, collapsed. Fenwick and sparse table qualify — a Fenwick has no visible tree, only
  an array and `i & -i`, so there is nothing to reconstruct from. A segment tree does not qualify;
  you can always redraw the recursion. These live inside a `<Template>`, so the page stays short
  until the day you need them.

## Verifying the C++

Code samples are extracted straight from the `.mdx` files, compiled, and checked against the
value in their own `<Example>` block, and — for data structures — against a brute-force reference
over randomised operation sequences. The counterexamples quoted in `<Fail>` blocks are checked
too — brute force for the 0/1 knapsack optimum, DP for coin change. Samples omit `#include` lines
for brevity; the harness supplies them.
