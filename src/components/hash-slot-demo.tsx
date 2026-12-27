"use client";

import { useState } from "react";
import { hashTag, keySlot } from "@/lib/redis-slot";

/* ------------------------------------------------------------------ *
 * <HashSlotDemo> — which node does a key live on, and what does the
 * client hear back while a slot is moving?
 *
 * Real CRC16 slots (lib/redis-slot.ts). Three masters with the default
 * even split. The client keeps its own cached slot map, separate from the
 * cluster's truth, so a finished migration shows up as MOVED until the
 * client refreshes, and a key already copied mid-migration shows ASK.
 * ------------------------------------------------------------------ */

const NODES = ["A", "B", "C"] as const;
type Node = (typeof NODES)[number];
const DEFAULT_KEYS = "user:1000:cart\n{user:1000}:cart\n{user:1000}:orders\nfoo\nbar\nsession:42";
const BTN = "rounded-md border px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors";

/** Default `redis-cli --cluster create` split for three masters. */
function defaultOwner(slot: number): Node {
  return slot <= 5460 ? "A" : slot <= 10922 ? "B" : "C";
}
const RANGES: Record<Node, string> = { A: "0 – 5460", B: "5461 – 10922", C: "10923 – 16383" };

interface Migration {
  slot: number;
  from: Node;
  to: Node;
  moved: string[]; // keys already MIGRATEd to the target
}

export function HashSlotDemo() {
  const [text, setText] = useState(DEFAULT_KEYS);
  // Slots whose ownership changed after a finished migration — server truth vs client cache.
  const [server, setServer] = useState<Record<number, Node>>({});
  const [client, setClient] = useState<Record<number, Node>>({});
  const [mig, setMig] = useState<Migration | null>(null);

  const keys = [...new Set(text.split("\n").map((k) => k.trim()).filter(Boolean))].slice(0, 10);
  const owner = (slot: number) => server[slot] ?? defaultOwner(slot);
  const cached = (slot: number) => client[slot] ?? defaultOwner(slot);

  const start = (key: string) => {
    const slot = keySlot(key);
    const from = owner(slot);
    const to = NODES[(NODES.indexOf(from) + 1) % NODES.length];
    setMig({ slot, from, to, moved: [] });
  };
  const moveKey = (key: string) => mig && setMig({ ...mig, moved: [...mig.moved, key] });
  const finish = () => {
    if (!mig) return;
    setServer({ ...server, [mig.slot]: mig.to });
    setMig(null);
  };
  const refresh = () => setClient({ ...server });
  const reset = () => {
    setServer({});
    setClient({});
    setMig(null);
  };

  const rows = keys.map((k) => {
    const slot = keySlot(k);
    const tag = hashTag(k);
    const sendTo = cached(slot);
    let outcome: { tone: "ok" | "moved" | "ask"; text: string };
    if (mig && mig.slot === slot && sendTo === mig.from) {
      outcome = mig.moved.includes(k)
        ? { tone: "ask", text: `ASK → ${mig.to}: this key already moved; client asks ${mig.to} once, keeps its map` }
        : { tone: "ok", text: `served by ${mig.from} (key not migrated yet)` };
    } else if (sendTo !== owner(slot)) {
      outcome = { tone: "moved", text: `MOVED → ${owner(slot)}: slot has a new owner; client retries there and updates its map` };
    } else outcome = { tone: "ok", text: `served by ${sendTo}` };
    return { k, slot, tag, sendTo, outcome };
  });

  const stale = Object.keys(server).some((s) => server[+s] !== cached(+s));
  const sameSlot = new Set(rows.map((r) => r.slot)).size < rows.length;

  return (
    <figure className="not-prose my-6 overflow-hidden rounded-xl border border-border-base bg-bg-raised text-[14px]">
      <figcaption className="flex flex-wrap items-center justify-between gap-2 border-b border-border-base px-4 py-2">
        <span className="font-mono text-[11px] font-semibold tracking-[0.06em] text-fg-muted uppercase">
          Hash slots · 3 masters · real CRC16
        </span>
        <button type="button" onClick={reset} className={`${BTN} border-border-strong text-fg-muted hover:text-fg`}>
          reset cluster
        </button>
      </figcaption>

      <div className="grid gap-4 p-4 md:grid-cols-[12rem_1fr]">
        <div className="space-y-3">
          <label className="block">
            <span className="font-mono text-[10.5px] font-semibold text-fg-faint uppercase">Keys, one per line</span>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={7}
              spellCheck={false}
              className="mt-1 w-full resize-y rounded-md border border-border-strong bg-bg px-2 py-1.5 font-mono text-[12.5px] text-fg outline-none focus:border-accent"
            />
          </label>
          <div className="space-y-1 font-mono text-[11.5px]">
            {NODES.map((n) => (
              <div key={n} className="flex justify-between rounded border border-border-base px-2 py-1">
                <b className="text-accent">{n}</b>
                <span className="text-fg-muted">{RANGES[n]}</span>
              </div>
            ))}
            {Object.entries(server).map(([s, n]) => (
              <div key={s} className="rounded border border-insight-border bg-insight-bg px-2 py-1 text-insight">
                slot {s} → {n}
              </div>
            ))}
          </div>
        </div>

        <div className="min-w-0 space-y-3">
          <div className="overflow-x-auto rounded-lg border border-border-base">
            <table className="w-full border-collapse font-mono text-[12px]">
              <thead>
                <tr className="bg-bg-sunken text-left text-[10.5px] text-fg-faint uppercase">
                  <th className="px-3 py-2 font-semibold">key</th>
                  <th className="px-3 py-2 font-semibold">hashed</th>
                  <th className="px-3 py-2 font-semibold">slot</th>
                  <th className="px-3 py-2 font-semibold">client → reply</th>
                  <th className="px-3 py-2 font-semibold" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.k} className="border-t border-border-base align-top">
                    <td className="px-3 py-1.5 text-fg">{r.k}</td>
                    <td className="px-3 py-1.5 text-fg-muted">{r.tag ? <span className="text-insight">{`{${r.tag}}`}</span> : "whole key"}</td>
                    <td className="px-3 py-1.5 font-semibold text-fg">{r.slot}</td>
                    <td className="px-3 py-1.5">
                      <span className="text-fg-faint">→ {r.sendTo}: </span>
                      <span
                        className={
                          r.outcome.tone === "ok" ? "text-proof" : r.outcome.tone === "ask" ? "text-insight" : "text-pitfall"
                        }
                      >
                        {r.outcome.text}
                      </span>
                    </td>
                    <td className="px-3 py-1.5 whitespace-nowrap">
                      {!mig && (
                        <button type="button" onClick={() => start(r.k)} className={`${BTN} border-border-strong text-fg-muted hover:text-fg`}>
                          migrate slot
                        </button>
                      )}
                      {mig && mig.slot === r.slot && !mig.moved.includes(r.k) && (
                        <button type="button" onClick={() => moveKey(r.k)} className={`${BTN} border-insight-border text-insight`}>
                          move this key
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {mig && (
              <>
                <span className="font-mono text-[12px] text-insight">
                  slot {mig.slot}: {mig.from} → {mig.to} migration in progress · {mig.moved.length} key(s) moved
                </span>
                <button type="button" onClick={finish} className={`${BTN} border-proof-border text-proof hover:bg-proof-bg`}>
                  finish migration → {mig.to} owns it
                </button>
              </>
            )}
            {stale && (
              <button type="button" onClick={refresh} className={`${BTN} border-accent text-accent`}>
                client refreshes slot map
              </button>
            )}
          </div>

          <ul className="space-y-1.5 text-[13px] leading-snug text-fg-muted">
            <li>
              Only the text inside the <b className="text-fg">first non-empty {"{…}"}</b> is hashed, so keys sharing a tag share a slot — and
              only then can one command or transaction touch them together.
              {sameSlot && <b className="text-proof"> Some of your keys share a slot right now.</b>}
            </li>
            <li>
              <b className="text-insight">ASK</b> is a one-off detour for a key that has already moved during a migration;{" "}
              <b className="text-pitfall">MOVED</b> means the slot has a new permanent owner and the client should update its map.
            </li>
          </ul>
        </div>
      </div>
    </figure>
  );
}
