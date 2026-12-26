"use client";

import { useState } from "react";

/* ------------------------------------------------------------------ *
 * <RebalanceDemo> — eager vs cooperative, partition by partition.
 *
 * Eager uses the Range assignor (contiguous blocks, recomputed from
 * scratch); cooperative uses sticky assignment (keep what you can, move
 * the minimum). The point is what each one stops while it rebalances.
 * ------------------------------------------------------------------ */

const PARTS = ["P0", "P1", "P2", "P3", "P4", "P5"];
const NAMES = ["C1", "C2", "C3", "C4", "C5", "C6", "C7"];
type Assign = Record<string, string | null>;

function range(consumers: string[]): Assign {
  const out: Assign = {};
  const sorted = [...consumers].sort();
  const per = Math.floor(PARTS.length / sorted.length);
  const extra = PARTS.length % sorted.length;
  let i = 0;
  sorted.forEach((c, ci) => {
    const n = per + (ci < extra ? 1 : 0);
    for (let k = 0; k < n; k++) out[PARTS[i++]] = c;
  });
  for (const p of PARTS) out[p] ??= null;
  return out;
}

function sticky(prev: Assign, consumers: string[]): Assign {
  const n = consumers.length;
  const quota = (c: string) => Math.floor(PARTS.length / n) + (consumers.indexOf(c) < PARTS.length % n ? 1 : 0);
  const out: Assign = {};
  const count: Record<string, number> = Object.fromEntries(consumers.map((c) => [c, 0]));
  const free: string[] = [];
  for (const p of PARTS) {
    const owner = prev[p];
    if (owner && consumers.includes(owner) && count[owner] < quota(owner)) {
      out[p] = owner;
      count[owner]++;
    } else free.push(p);
  }
  for (const p of free) {
    const c = consumers.filter((x) => count[x] < quota(x)).sort((a, b) => count[a] - count[b])[0] ?? null;
    out[p] = c;
    if (c) count[c]++;
  }
  return out;
}

interface Change {
  mode: "eager" | "cooperative";
  what: string;
  before: Assign;
  after: Assign;
}

const BTN = "rounded-md border px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors";

export function RebalanceDemo() {
  const [mode, setMode] = useState<"eager" | "cooperative">("eager");
  const [consumers, setConsumers] = useState(["C1", "C2", "C3"]);
  const [assign, setAssign] = useState<Assign>(() => range(["C1", "C2", "C3"]));
  const [change, setChange] = useState<Change | null>(null);

  const apply = (next: string[], what: string) => {
    if (!next.length) return;
    const after = mode === "eager" ? range(next) : sticky(assign, next);
    setChange({ mode, what, before: assign, after });
    setAssign(after);
    setConsumers(next);
  };

  const add = () => {
    const name = NAMES.find((n) => !consumers.includes(n));
    if (name) apply([...consumers, name], `${name} joins`);
  };
  const remove = (c: string) => apply(consumers.filter((x) => x !== c), `${c} leaves`);

  const moved = change ? PARTS.filter((p) => change.before[p] !== change.after[p]) : [];
  const stopped = change ? (change.mode === "eager" ? PARTS.filter((p) => change.before[p]) : moved.filter((p) => change.before[p])) : [];

  return (
    <figure className="not-prose my-6 overflow-hidden rounded-xl border border-border-base bg-bg-raised text-[14px]">
      <figcaption className="flex flex-wrap items-center justify-between gap-2 border-b border-border-base px-4 py-2">
        <span className="font-mono text-[11px] font-semibold tracking-[0.06em] text-fg-muted uppercase">Rebalance · 6 partitions</span>
        <span className="flex gap-1">
          {(["eager", "cooperative"] as const).map((m) => (
            <button
              type="button"
              key={m}
              onClick={() => {
                setMode(m);
                setChange(null);
              }}
              className={`${BTN} ${mode === m ? "border-accent bg-accent text-accent-fg" : "border-border-strong text-fg-muted hover:text-fg"}`}
            >
              {m === "eager" ? "eager (range)" : "cooperative (sticky)"}
            </button>
          ))}
        </span>
      </figcaption>

      <div className="space-y-4 p-4">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 font-mono text-[10.5px] font-semibold text-fg-faint uppercase">Group</span>
          {consumers.map((c) => (
            <button
              type="button"
              key={c}
              onClick={() => remove(c)}
              disabled={consumers.length === 1}
              title="remove this consumer"
              className={`${BTN} border-border-strong text-fg hover:border-pitfall-border hover:text-pitfall disabled:opacity-40`}
            >
              {c} ✕
            </button>
          ))}
          <button type="button" onClick={add} disabled={consumers.length >= 7} className={`${BTN} border-proof-border text-proof hover:bg-proof-bg disabled:opacity-40`}>
            + add consumer
          </button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          {(change ? [["Before", change.before], ["After", change.after]] : [["Now", assign]]).map(([label, a]) => (
            <Grid key={label as string} label={label as string} a={a as Assign} moved={label === "After" ? moved : []} stopped={label === "Before" ? stopped : []} />
          ))}
        </div>

        {change ? (
          <div className="rounded-lg border border-border-base bg-bg p-3 text-[13px] leading-snug text-fg-muted">
            <p className="m-0 font-semibold text-fg">{change.what} — {change.mode} rebalance</p>
            {change.mode === "eager" ? (
              <ul className="mt-1.5 mb-0 space-y-1 pl-4">
                <li>
                  <b className="text-pitfall">Every consumer revokes every partition</b> ({stopped.length} of 6) before rejoining. Nothing in the
                  group is consumed until the new assignment arrives.
                </li>
                <li>
                  Range recomputes from scratch: {moved.length} of 6 partitions ended up with a different owner
                  {moved.length ? ` (${moved.join(", ")})` : ""} — each new owner starts from the last commit and rebuilds any local state.
                </li>
              </ul>
            ) : (
              <ul className="mt-1.5 mb-0 space-y-1 pl-4">
                <li>
                  <b className="text-fg">Round 1:</b> everyone rejoins <b>keeping</b> their partitions. Only the ones that must move are revoked
                  {stopped.length ? `: ${stopped.join(", ")}` : " — none here"}.
                </li>
                <li>
                  <b className="text-fg">Round 2:</b> those partitions are given to their new owners. The other {6 - moved.length} were consumed
                  the whole time.
                </li>
              </ul>
            )}
          </div>
        ) : (
          <p className="m-0 text-[13px] text-fg-faint">Add or remove a consumer, then switch modes and do the same — compare what stops.</p>
        )}
      </div>
    </figure>
  );
}

function Grid({ label, a, moved, stopped }: { label: string; a: Assign; moved: string[]; stopped: string[] }) {
  const owners = [...new Set(Object.values(a).filter(Boolean))] as string[];
  return (
    <div className="rounded-lg border border-border-base bg-bg p-3">
      <div className="mb-2 font-mono text-[10.5px] font-semibold text-fg-faint uppercase">{label}</div>
      <div className="space-y-1.5">
        {owners.sort().map((c) => (
          <div key={c} className="flex items-center gap-2">
            <span className="w-8 font-mono text-[12px] font-bold text-fg">{c}</span>
            <span className="flex flex-wrap gap-1">
              {PARTS.filter((p) => a[p] === c).map((p) => (
                <span
                  key={p}
                  className={`rounded border px-1.5 font-mono text-[11.5px] font-semibold ${
                    moved.includes(p)
                      ? "border-insight-border bg-insight-bg text-insight"
                      : stopped.includes(p)
                        ? "border-pitfall-border bg-pitfall-bg text-pitfall line-through"
                        : "border-accent text-accent"
                  }`}
                >
                  {p}
                </span>
              ))}
            </span>
          </div>
        ))}
      </div>
      {(moved.length > 0 || stopped.length > 0) && (
        <p className="mt-2 mb-0 font-mono text-[10.5px] text-fg-faint">{stopped.length ? "struck = revoked (not consumed)" : "yellow = new owner"}</p>
      )}
    </div>
  );
}
