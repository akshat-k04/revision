"use client";

import { useState } from "react";

/* ------------------------------------------------------------------ *
 * <PageReplacementDemo> — FIFO, LRU, Optimal and Clock run on the same
 * reference string with the same number of frames.
 *
 * Each column is one memory reference: the frames after it, whether it
 * was a hit or a fault, and which page was evicted.
 * ------------------------------------------------------------------ */

export type Algo = "FIFO" | "LRU" | "Optimal" | "Clock";

export interface PRStep {
  page: number;
  frames: (number | null)[];
  hit: boolean;
  evicted: number | null;
  /** slot that changed (loaded) on a fault */
  slot: number | null;
  /** Clock only: reference bits and hand position after the step */
  refBits?: boolean[];
  hand?: number;
}

export function simulate(algo: Algo, refs: number[], nFrames: number): PRStep[] {
  const frames: (number | null)[] = Array(nFrames).fill(null);
  const loadedAt: number[] = Array(nFrames).fill(-1); // FIFO: time loaded
  const lastUsed: number[] = Array(nFrames).fill(-1); // LRU: time last used
  const refBits: boolean[] = Array(nFrames).fill(false); // Clock
  let hand = 0;
  const out: PRStep[] = [];

  refs.forEach((page, t) => {
    const at = frames.indexOf(page);
    if (at !== -1) {
      lastUsed[at] = t;
      refBits[at] = true;
      out.push({ page, frames: [...frames], hit: true, evicted: null, slot: null, refBits: [...refBits], hand });
      return;
    }
    let slot = frames.indexOf(null);
    let evicted: number | null = null;
    if (slot === -1) {
      if (algo === "FIFO") {
        slot = loadedAt.indexOf(Math.min(...loadedAt));
      } else if (algo === "LRU") {
        slot = lastUsed.indexOf(Math.min(...lastUsed));
      } else if (algo === "Optimal") {
        // evict the page used furthest in the future (never again = infinitely far); ties → lowest slot
        let best = -1;
        let bestDist = -1;
        frames.forEach((p, i) => {
          const next = refs.indexOf(p as number, t + 1);
          const dist = next === -1 ? Infinity : next;
          if (dist > bestDist) {
            bestDist = dist;
            best = i;
          }
        });
        slot = best;
      } else {
        // Clock (second chance): skip pages with the reference bit set, clearing it
        while (refBits[hand]) {
          refBits[hand] = false;
          hand = (hand + 1) % nFrames;
        }
        slot = hand;
        hand = (hand + 1) % nFrames;
      }
      evicted = frames[slot];
    } else if (algo === "Clock") {
      hand = (slot + 1) % nFrames;
    }
    frames[slot] = page;
    loadedAt[slot] = t;
    lastUsed[slot] = t;
    refBits[slot] = true;
    out.push({ page, frames: [...frames], hit: false, evicted, slot, refBits: [...refBits], hand });
  });
  return out;
}

export function parseRefs(s: string): number[] | null {
  const parts = s.trim().split(/[\s,]+/).filter(Boolean);
  if (parts.length === 0 || parts.length > 40) return null;
  const nums = parts.map(Number);
  return nums.every((n) => Number.isInteger(n) && n >= 0 && n <= 99) ? nums : null;
}

const DEFAULT_REFS = "7 0 1 2 0 3 0 4 2 3 0 3 2 1 2 0 1 7 0 1";
const BELADY_REFS = "1 2 3 4 1 2 5 1 2 3 4 5";
const ALGOS: Algo[] = ["FIFO", "LRU", "Optimal", "Clock"];
const WHY: Record<Algo, string> = {
  FIFO: "evict the page loaded longest ago",
  LRU: "evict the page used longest ago",
  Optimal: "evict the page needed furthest in the future — impossible in practice, the benchmark",
  Clock: "FIFO with a second chance: a page whose reference bit is set gets it cleared and is skipped — Linux-style LRU approximation",
};

const BTN = "rounded-md border px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors";
const on = "border-accent bg-accent-soft text-accent";
const off = "border-border-strong text-fg-muted hover:text-fg";

function Grid({ algo, refs, nFrames }: { algo: Algo; refs: number[]; nFrames: number }) {
  const steps = simulate(algo, refs, nFrames);
  const faults = steps.filter((s) => !s.hit).length;
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <span className="font-mono text-[12px] font-semibold text-fg">{algo}</span>
        <span className="font-mono text-[11px] text-pitfall">{faults} faults</span>
        <span className="font-mono text-[11px] text-proof">
          {steps.length - faults} hits · hit ratio {((100 * (steps.length - faults)) / steps.length).toFixed(0)}%
        </span>
        <span className="text-[12px] text-fg-faint">{WHY[algo]}</span>
      </div>
      <div className="overflow-x-auto rounded-lg border border-border-base">
        <table className="border-collapse font-mono text-[11.5px]">
          <tbody>
            <tr className="bg-bg-sunken">
              <th className="sticky left-0 bg-bg-sunken px-2 py-1 text-left text-[10px] font-semibold text-fg-faint uppercase">
                ref
              </th>
              {steps.map((s, i) => (
                <td key={i} className="min-w-[26px] px-1 py-1 text-center font-semibold text-fg">
                  {s.page}
                </td>
              ))}
            </tr>
            {Array.from({ length: nFrames }, (_, f) => (
              <tr key={f} className="border-t border-border-base">
                <th className="sticky left-0 bg-bg-raised px-2 py-0.5 text-left text-[10px] font-semibold text-fg-faint">
                  frame {f}
                </th>
                {steps.map((s, i) => {
                  const loaded = !s.hit && s.slot === f;
                  const usedHit = s.hit && s.frames[f] === s.page;
                  return (
                    <td
                      key={i}
                      className={`px-1 py-0.5 text-center ${
                        loaded ? "bg-pitfall-bg font-semibold text-pitfall" : usedHit ? "bg-proof-bg text-proof" : "text-fg-muted"
                      }`}
                    >
                      {s.frames[f] ?? ""}
                      {algo === "Clock" && s.frames[f] !== null && s.refBits?.[f] ? (
                        <sup className="text-[8px] text-fg-faint">•</sup>
                      ) : null}
                    </td>
                  );
                })}
              </tr>
            ))}
            <tr className="border-t border-border-base">
              <th className="sticky left-0 bg-bg-raised px-2 py-0.5 text-left text-[10px] font-semibold text-fg-faint">
                result
              </th>
              {steps.map((s, i) => (
                <td key={i} className={`px-1 py-0.5 text-center text-[10px] ${s.hit ? "text-proof" : "font-semibold text-pitfall"}`}>
                  {s.hit ? "hit" : "F"}
                </td>
              ))}
            </tr>
            <tr className="border-t border-border-base">
              <th className="sticky left-0 bg-bg-raised px-2 py-0.5 text-left text-[10px] font-semibold text-fg-faint">
                evicted
              </th>
              {steps.map((s, i) => (
                <td key={i} className="px-1 py-0.5 text-center text-[10px] text-fg-faint">
                  {s.evicted ?? ""}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function PageReplacementDemo() {
  const [text, setText] = useState(DEFAULT_REFS);
  const [nFrames, setNFrames] = useState(3);
  const [shown, setShown] = useState<Algo[]>(ALGOS);
  const refs = parseRefs(text);
  const belady = text.trim() === BELADY_REFS;

  const toggle = (a: Algo) =>
    setShown((cur) => (cur.includes(a) ? (cur.length > 1 ? cur.filter((x) => x !== a) : cur) : ALGOS.filter((x) => cur.includes(x) || x === a)));

  return (
    <figure className="not-prose my-6 overflow-hidden rounded-xl border border-border-base bg-bg-raised text-[14px]">
      <figcaption className="border-b border-border-base px-4 py-2 font-mono text-[11px] font-semibold tracking-[0.06em] text-fg-muted uppercase">
        Page replacement · same references, same frames, four policies
      </figcaption>

      <div className="space-y-4 p-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="pr-refs" className="font-mono text-[11px] font-semibold text-fg-faint uppercase">
              references
            </label>
            <input
              id="pr-refs"
              value={text}
              onChange={(e) => setText(e.target.value)}
              spellCheck={false}
              className="min-w-0 flex-1 rounded-md border border-border-strong bg-bg px-2 py-1 font-mono text-[13px] text-fg outline-none focus:border-accent"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[11px] font-semibold text-fg-faint uppercase">frames</span>
            {[1, 2, 3, 4, 5, 6, 7].map((n) => (
              <button key={n} type="button" onClick={() => setNFrames(n)} className={`${BTN} ${nFrames === n ? on : off}`}>
                {n}
              </button>
            ))}
            <span className="mx-1 h-4 w-px bg-border-base" />
            {ALGOS.map((a) => (
              <button key={a} type="button" onClick={() => toggle(a)} className={`${BTN} ${shown.includes(a) ? on : off}`}>
                {a}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[11px] font-semibold text-fg-faint uppercase">presets</span>
            <button
              type="button"
              onClick={() => {
                setText(DEFAULT_REFS);
                setNFrames(3);
                setShown(ALGOS);
              }}
              className={`${BTN} ${text.trim() === DEFAULT_REFS ? on : off}`}
            >
              textbook string
            </button>
            <button
              type="button"
              onClick={() => {
                setText(BELADY_REFS);
                setNFrames(3);
                setShown(["FIFO"]);
              }}
              className={`${BTN} ${belady && nFrames === 3 ? on : off}`}
            >
              Bélády · FIFO, 3 frames
            </button>
            <button
              type="button"
              onClick={() => {
                setText(BELADY_REFS);
                setNFrames(4);
                setShown(["FIFO"]);
              }}
              className={`${BTN} ${belady && nFrames === 4 ? on : off}`}
            >
              Bélády · FIFO, 4 frames
            </button>
          </div>
        </div>

        {refs === null ? (
          <p className="m-0 text-[13px] text-pitfall">Enter 1–40 page numbers (0–99) separated by spaces or commas.</p>
        ) : (
          <>
            {shown.map((a) => (
              <Grid key={a} algo={a} refs={refs} nFrames={nFrames} />
            ))}
            <p className="m-0 text-[12.5px] leading-relaxed text-fg-muted">
              <span className="rounded bg-pitfall-bg px-1 text-pitfall">red</span> = page loaded on a fault,{" "}
              <span className="rounded bg-proof-bg px-1 text-proof">green</span> = hit.
              {shown.includes("Clock") ? " In Clock, • marks a set reference bit." : ""}
              {belady
                ? ` Bélády's anomaly: FIFO has ${simulate("FIFO", refs, 3).filter((s) => !s.hit).length} faults with 3 frames and ${
                    simulate("FIFO", refs, 4).filter((s) => !s.hit).length
                  } with 4 — more memory, more faults. LRU and Optimal can't do this.`
                : ""}
            </p>
          </>
        )}
      </div>
    </figure>
  );
}
