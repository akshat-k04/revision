"use client";

import { useState } from "react";

/* ------------------------------------------------------------------ *
 * <EvictionDemo> — fill an 8-key memory, pick a maxmemory-policy, and
 * watch which key goes when one more is written.
 *
 * Time is a logical clock: every command is one tick. TTL keys expire a
 * few ticks after they are written, but — like real Redis — an expired
 * key keeps its memory until something touches it (lazy) or the active
 * expiry cycle samples it. Victims are picked exactly (Redis samples
 * `maxmemory-samples` keys and approximates; the ranking is the same idea).
 * ------------------------------------------------------------------ */

const POLICIES = [
  "noeviction",
  "allkeys-lru",
  "allkeys-lfu",
  "allkeys-random",
  "volatile-lru",
  "volatile-lfu",
  "volatile-random",
  "volatile-ttl",
] as const;
type Policy = (typeof POLICIES)[number];

const CAP = 8;
const BTN = "rounded-md border px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors";

interface Key {
  name: string;
  expireAt: number | null; // tick at which it is logically gone
  lastAccess: number;
  hits: number;
}

interface State {
  tick: number;
  keys: Key[];
  next: number;
  log: { tone: "ok" | "bad" | "info"; text: string }[];
}

function seed(): State {
  const keys: Key[] = [
    { name: "user:1", expireAt: null, lastAccess: 1, hits: 9 },
    { name: "user:2", expireAt: null, lastAccess: 6, hits: 1 },
    { name: "sess:a", expireAt: 14, lastAccess: 2, hits: 3 },
    { name: "sess:b", expireAt: 9, lastAccess: 5, hits: 1 },
    { name: "cfg", expireAt: null, lastAccess: 3, hits: 40 },
    { name: "sess:c", expireAt: 20, lastAccess: 7, hits: 2 },
  ];
  return { tick: 8, keys, next: 1, log: [{ tone: "info", text: "6 of 8 slots used. Write keys until memory is full." }] };
}

const expired = (k: Key, tick: number) => k.expireAt !== null && k.expireAt <= tick;

function pickVictim(policy: Policy, keys: Key[], tick: number): Key | null {
  if (policy === "noeviction") return null;
  const pool = policy.startsWith("volatile") ? keys.filter((k) => k.expireAt !== null) : keys;
  if (!pool.length) return null;
  const by = (f: (k: Key) => number) => pool.reduce((a, b) => (f(b) < f(a) ? b : a));
  if (policy.endsWith("random")) return pool[Math.floor(Math.random() * pool.length)];
  if (policy.endsWith("lru")) return by((k) => k.lastAccess);
  if (policy.endsWith("lfu")) return by((k) => k.hits);
  return by((k) => (k.expireAt ?? Infinity) - tick); // volatile-ttl
}

export function EvictionDemo() {
  const [policy, setPolicy] = useState<Policy>("allkeys-lru");
  const [withTtl, setWithTtl] = useState(true);
  const [s, setS] = useState<State>(seed);

  const push = (st: State, tone: State["log"][number]["tone"], text: string) => ({
    ...st,
    log: [{ tone, text }, ...st.log].slice(0, 6),
  });

  const write = () =>
    setS((prev) => {
      const tick = prev.tick + 1;
      const name = `${withTtl ? "tmp" : "key"}:${prev.next}`;
      let st: State = { ...prev, tick, next: prev.next + 1 };
      let keys = prev.keys;
      if (keys.length >= CAP) {
        const victim = pickVictim(policy, keys, tick);
        if (!victim) {
          const why =
            policy === "noeviction"
              ? "noeviction never deletes"
              : "no key has a TTL, so volatile-* has nothing it may evict";
          return push(st, "bad", `write ${name} → refused: out of memory — ${why}. Reads still work.`);
        }
        keys = keys.filter((k) => k !== victim);
        const was = expired(victim, tick) ? " (it had already expired — lazy expiry never got to it)" : "";
        st = push(st, "info", `evicted ${victim.name}${was}`);
      }
      const key: Key = { name, expireAt: withTtl ? tick + 6 : null, lastAccess: tick, hits: 1 };
      return push({ ...st, keys: [...keys, key] }, "ok", `write ${name}${withTtl ? " (TTL 6 ticks)" : " (no TTL)"} → OK`);
    });

  const get = (name: string) =>
    setS((prev) => {
      const tick = prev.tick + 1;
      const k = prev.keys.find((x) => x.name === name);
      if (!k) return prev;
      if (expired(k, tick)) {
        const st = { ...prev, tick, keys: prev.keys.filter((x) => x !== k) };
        return push(st, "info", `read ${name} → not found · it had expired, so it was deleted on access (lazy expiry) and its memory freed`);
      }
      const keys = prev.keys.map((x) => (x === k ? { ...x, lastAccess: tick, hits: x.hits + 1 } : x));
      return push({ ...prev, tick, keys }, "ok", `read ${name} → value`);
    });

  const activeCycle = () =>
    setS((prev) => {
      const tick = prev.tick + 1;
      const gone = prev.keys.filter((k) => expired(k, tick));
      const st = { ...prev, tick, keys: prev.keys.filter((k) => !expired(k, tick)) };
      return push(st, "info", gone.length ? `active expiry removed ${gone.map((k) => k.name).join(", ")}` : "active expiry: nothing expired");
    });

  const used = s.keys.length;

  return (
    <figure className="not-prose my-6 overflow-hidden rounded-xl border border-border-base bg-bg-raised text-[14px]">
      <figcaption className="flex flex-wrap items-center justify-between gap-2 border-b border-border-base px-4 py-2">
        <span className="font-mono text-[11px] font-semibold tracking-[0.06em] text-fg-muted uppercase">
          maxmemory = {CAP} keys · clock t={s.tick}
        </span>
        <button type="button" onClick={() => setS(seed())} className={`${BTN} border-border-strong text-fg-muted hover:text-fg`}>
          reset
        </button>
      </figcaption>

      <div className="space-y-4 p-4">
        <div className="flex flex-wrap gap-1">
          {POLICIES.map((p) => (
            <button
              type="button"
              key={p}
              onClick={() => setPolicy(p)}
              className={`${BTN} ${policy === p ? "border-accent bg-accent text-accent-fg" : "border-border-strong text-fg-muted hover:text-fg"}`}
            >
              {p}
            </button>
          ))}
        </div>

        <div>
          <div className="mb-1.5 flex justify-between font-mono text-[10.5px] font-semibold text-fg-faint uppercase">
            <span>Memory · click a key to read it</span>
            <span className={used >= CAP ? "text-pitfall" : ""}>
              {used}/{CAP} used
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {Array.from({ length: CAP }, (_, i) => {
              const k = s.keys[i];
              if (!k)
                return (
                  <div key={i} className="rounded-md border border-dashed border-border-base px-2 py-2 font-mono text-[11px] text-fg-faint">
                    free
                  </div>
                );
              const dead = expired(k, s.tick);
              return (
                <button
                  type="button"
                  key={k.name}
                  onClick={() => get(k.name)}
                  title="read this key"
                  className={`rounded-md border px-2 py-1.5 text-left font-mono text-[11px] transition-colors hover:border-accent ${
                    dead ? "border-pitfall-border bg-pitfall-bg text-pitfall" : "border-border-strong bg-bg text-fg"
                  }`}
                >
                  <b className="block text-[12px]">{k.name}</b>
                  <span className="text-fg-faint">
                    last t={k.lastAccess} · hits {k.hits}
                    <br />
                    {k.expireAt === null ? "no TTL" : dead ? "expired, still in memory" : `ttl ${k.expireAt - s.tick}`}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={write} className={`${BTN} border-proof-border text-proof hover:bg-proof-bg`}>
            write a new key
          </button>
          <label className="flex items-center gap-1.5 font-mono text-[11px] text-fg-muted">
            <input type="checkbox" checked={withTtl} onChange={(e) => setWithTtl(e.target.checked)} />
            with a TTL (6 ticks)
          </label>
          <button type="button" onClick={activeCycle} className={`${BTN} border-insight-border text-insight`}>
            run active expiry cycle
          </button>
        </div>

        <ol className="m-0 list-none space-y-1 p-0 font-mono text-[12px]">
          {s.log.map((l, i) => (
            <li
              key={`${s.tick}-${i}`}
              className={`${l.tone === "bad" ? "text-pitfall" : l.tone === "ok" ? "text-proof" : "text-insight"} ${i ? "opacity-60" : ""}`}
            >
              {l.text}
            </li>
          ))}
        </ol>
      </div>
    </figure>
  );
}
