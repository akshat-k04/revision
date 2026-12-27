"use client";

import { useState } from "react";

/* ------------------------------------------------------------------ *
 * <EncodingDemo> — grow a hash, set, sorted set or list and watch the
 * memory layout Redis picks change, using the default thresholds of
 * Redis 7.2+. Shrinking it back shows that the switch is one-way for
 * everything except lists.
 * ------------------------------------------------------------------ */

type Kind = "hash" | "set" | "zset" | "list";
type Enc = "listpack" | "intset" | "hashtable" | "skiplist" | "quicklist";

const KINDS: { id: Kind; label: string }[] = [
  { id: "hash", label: "Hash" },
  { id: "set", label: "Set" },
  { id: "zset", label: "Sorted set" },
  { id: "list", label: "List" },
];

const LIST_NODE_BYTES = 8 * 1024;
const BTN = "rounded-md border px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors";

/** Encoding for the current size, ignoring history. */
function fits(kind: Kind, n: number, len: number, ints: boolean): { enc: Enc; why: string } {
  if (kind === "hash")
    return n <= 128 && len <= 64
      ? { enc: "listpack", why: "≤ 128 fields and every value ≤ 64 bytes" }
      : { enc: "hashtable", why: n > 128 ? "more than 128 fields" : "a value longer than 64 bytes" };
  if (kind === "set") {
    if (ints && n <= 512) return { enc: "intset", why: "only integers, ≤ 512 members" };
    if (n <= 128 && len <= 64) return { enc: "listpack", why: "≤ 128 members, each ≤ 64 bytes" };
    return { enc: "hashtable", why: n > 128 ? (ints ? "more than 512 integers" : "more than 128 members") : "a member longer than 64 bytes" };
  }
  if (kind === "zset")
    return n <= 128 && len <= 64
      ? { enc: "listpack", why: "≤ 128 members, each ≤ 64 bytes" }
      : { enc: "skiplist", why: n > 128 ? "more than 128 members" : "a member longer than 64 bytes" };
  const bytes = n * (len + 2);
  return bytes <= LIST_NODE_BYTES
    ? { enc: "listpack", why: `fits in one ${LIST_NODE_BYTES / 1024} KB block` }
    : { enc: "quicklist", why: `${Math.ceil(bytes / 1024)} KB is more than one ${LIST_NODE_BYTES / 1024} KB block` };
}

const RANK: Record<Enc, number> = { intset: 0, listpack: 1, hashtable: 2, skiplist: 2, quicklist: 2 };

export function EncodingDemo() {
  const [kind, setKind] = useState<Kind>("hash");
  const [n, setN] = useState(5);
  const [len, setLen] = useState(10);
  const [ints, setInts] = useState(false);
  // The "biggest" encoding this key has reached — for one-way conversion.
  const [high, setHigh] = useState<Enc>("listpack");

  const now = fits(kind, n, len, kind === "set" && ints);
  // Lists convert back, but only once they shrink to half a block (hysteresis).
  const listHold = kind === "list" && high === "quicklist" && now.enc === "listpack" && n * (len + 2) > LIST_NODE_BYTES / 2;
  const sticky = (kind !== "list" && RANK[high] > RANK[now.enc]) || listHold;
  const enc: Enc = sticky ? high : now.enc;

  const update = (next: { n?: number; len?: number; ints?: boolean }) => {
    const nn = next.n ?? n;
    const ll = next.len ?? len;
    const ii = next.ints ?? ints;
    if (next.n !== undefined) setN(nn);
    if (next.len !== undefined) setLen(ll);
    if (next.ints !== undefined) setInts(ii);
    const e = fits(kind, nn, ll, kind === "set" && ii).enc;
    if (kind === "list") {
      const hold = high === "quicklist" && e === "listpack" && nn * (ll + 2) > LIST_NODE_BYTES / 2;
      setHigh(hold ? "quicklist" : e);
    }
    else if (RANK[e] > RANK[high]) setHigh(e);
    else if (RANK[e] === RANK[high] && RANK[e] < 2) setHigh(e); // intset → listpack is still "small"
  };

  const switchKind = (k: Kind) => {
    setKind(k);
    setN(5);
    setLen(k === "set" ? 4 : 10);
    setInts(k === "set");
    setHigh(fits(k, 5, k === "set" ? 4 : 10, k === "set").enc);
  };

  return (
    <figure className="not-prose my-6 overflow-hidden rounded-xl border border-border-base bg-bg-raised text-[14px]">
      <figcaption className="flex flex-wrap items-center justify-between gap-2 border-b border-border-base px-4 py-2">
        <span className="font-mono text-[11px] font-semibold tracking-[0.06em] text-fg-muted uppercase">
          Same type, different layout · default thresholds
        </span>
        <span className="flex flex-wrap gap-1">
          {KINDS.map((k) => (
            <button
              type="button"
              key={k.id}
              onClick={() => switchKind(k.id)}
              className={`${BTN} ${kind === k.id ? "border-accent bg-accent text-accent-fg" : "border-border-strong text-fg-muted hover:text-fg"}`}
            >
              {k.label}
            </button>
          ))}
        </span>
      </figcaption>

      <div className="grid gap-4 p-4 md:grid-cols-[14rem_1fr]">
        <div className="space-y-4">
          <Slider label={kind === "hash" ? "Fields" : kind === "list" ? "Items" : "Members"} value={n} min={0} max={700} set={(v) => update({ n: v })} />
          <Slider label="Longest value (bytes)" value={len} min={1} max={120} set={(v) => update({ len: v })} />
          {kind === "set" && (
            <label className="flex items-center gap-2 font-mono text-[11.5px] text-fg-muted">
              <input type="checkbox" checked={ints} onChange={(e) => update({ ints: e.target.checked })} />
              every member is an integer
            </label>
          )}
        </div>

        <div className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="rounded-md border border-accent px-2 py-0.5 font-mono text-[15px] font-bold text-accent">{enc}</span>
            <span className="text-[13px] text-fg-muted">
              {sticky ? (
                <>
                  <b className="text-pitfall">still {enc}</b> —{" "}
                  {listHold
                    ? "it fits one block again, but a list only converts back once it shrinks to half a block, so it doesn't flip back and forth at the edge."
                    : `it fits a compact layout again (${now.why}), but for this type the switch is one-way.`}
                </>
              ) : (
                now.why
              )}
            </span>
          </div>
          <Picture enc={enc} n={n} kind={kind} len={len} />
          <p className="m-0 text-[13px] leading-snug text-fg-muted">{EXPLAIN[enc]}</p>
        </div>
      </div>
    </figure>
  );
}

const EXPLAIN: Record<Enc, string> = {
  intset:
    "A sorted array of integers, each stored in the smallest width that fits them all. Membership is a binary search. A few bytes per member — the cheapest layout in Redis.",
  listpack:
    "One contiguous block of memory with the elements packed back to back. No pointers, so almost no overhead; finding an element is a linear scan, which is fast while the block is small.",
  hashtable:
    "A real hash table: an array of buckets, each pointing to entries. O(1) lookups at any size, but every entry costs pointers and separate allocations — often more than the data itself for small values.",
  skiplist:
    "Two structures over the same members: a hash table (member → score) for O(1) score lookups, and a skiplist ordered by score for ranks and ranges in O(log N).",
  quicklist:
    "A linked list of small packed blocks. Adding or removing at either end touches only the end block, and the middle blocks can be compressed.",
};

function Slider({ label, value, min, max, set }: { label: string; value: number; min: number; max: number; set: (v: number) => void }) {
  return (
    <label className="block">
      <span className="flex justify-between font-mono text-[10.5px] font-semibold text-fg-faint uppercase">
        <span>{label}</span>
        <span className="text-[13px] text-fg">{value}</span>
      </span>
      <input type="range" min={min} max={max} value={value} onChange={(e) => set(Number(e.target.value))} className="mt-1 w-full accent-[var(--accent)]" />
    </label>
  );
}

const CELL = "inline-block h-6 min-w-6 rounded-sm border px-1 text-center font-mono text-[10px] leading-6";

function Picture({ enc, n, kind, len }: { enc: Enc; n: number; kind: Kind; len: number }) {
  const shown = Math.min(n, 14);
  const more = n - shown;
  const box = "rounded-lg border border-border-base bg-bg p-3";

  if (enc === "listpack" || enc === "intset") {
    const per = kind === "hash" ? 2 : kind === "zset" ? 2 : 1;
    return (
      <div className={box}>
        <div className="flex flex-wrap gap-0.5 rounded border border-accent p-1">
          <span className={`${CELL} border-border-strong text-fg-faint`}>hdr</span>
          {Array.from({ length: shown * per }, (_, i) => (
            <span key={i} className={`${CELL} ${i % per ? "border-insight-border text-insight" : "border-accent text-accent"}`}>
              {per === 1 ? (enc === "intset" ? i * 7 + 3 : `e${i}`) : i % 2 ? (kind === "zset" ? "s" : "v") : kind === "zset" ? "m" : "f"}
            </span>
          ))}
          {more > 0 && <span className={`${CELL} border-transparent text-fg-faint`}>… +{more}</span>}
        </div>
        <p className="mt-1.5 mb-0 font-mono text-[10.5px] text-fg-faint">one allocation · no pointers between elements</p>
      </div>
    );
  }

  if (enc === "quicklist") {
    const nodes = Math.max(2, Math.ceil((n * (len + 2)) / LIST_NODE_BYTES));
    const show = Math.min(nodes, 5);
    return (
      <div className={`${box} flex flex-wrap items-center gap-1 font-mono text-[10.5px]`}>
        {Array.from({ length: show }, (_, i) => (
          <span key={i} className="flex items-center gap-1">
            <span className={`rounded border px-2 py-1 ${i === 0 || i === show - 1 ? "border-accent text-accent" : "border-border-strong text-fg-faint"}`}>
              block {i === show - 1 && nodes > show ? nodes : i + 1}
              {i !== 0 && i !== show - 1 ? " (compressible)" : ""}
            </span>
            {i < show - 1 && <span className="text-fg-faint">{i === show - 2 && nodes > show ? "⇄ … ⇄" : "⇄"}</span>}
          </span>
        ))}
      </div>
    );
  }

  if (enc === "skiplist") {
    const levels = [3, 2, 1, 0];
    const cols = 8;
    const height = [3, 0, 1, 0, 2, 0, 1, 0];
    return (
      <div className={`${box} grid gap-2 md:grid-cols-[1fr_9rem]`}>
        <div className="space-y-0.5 font-mono text-[10px]">
          {levels.map((lv) => (
            <div key={lv} className="flex gap-0.5">
              <span className="w-6 text-fg-faint">L{lv}</span>
              {Array.from({ length: cols }, (_, c) => (
                <span key={c} className={`h-4 flex-1 rounded-sm border ${height[c] >= lv ? "border-accent bg-accent-soft" : "border-transparent"}`} />
              ))}
            </div>
          ))}
          <p className="mt-1 mb-0 text-fg-faint">skiplist, ordered by score</p>
        </div>
        <div className="font-mono text-[10px]">
          {["asha → 980", "ravi → 870", "meera → 610"].map((r) => (
            <div key={r} className="mb-0.5 rounded-sm border border-insight-border px-1.5 py-0.5 text-insight">{r}</div>
          ))}
          <p className="mt-1 mb-0 text-fg-faint">hash table: member → score</p>
        </div>
      </div>
    );
  }

  const buckets = 8;
  return (
    <div className={`${box} font-mono text-[10px]`}>
      <div className="grid grid-cols-8 gap-0.5">
        {Array.from({ length: buckets }, (_, b) => (
          <div key={b} className="space-y-0.5">
            <div className="rounded-sm border border-border-strong text-center text-fg-faint">{b}</div>
            {Array.from({ length: (b * 5 + 3) % 3 }, (_, i) => (
              <div key={i} className="rounded-sm border border-accent text-center text-accent">↓ e</div>
            ))}
          </div>
        ))}
      </div>
      <p className="mt-1.5 mb-0 text-fg-faint">bucket array → separately allocated entries, each with pointers</p>
    </div>
  );
}
