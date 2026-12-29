"use client";

import { useState } from "react";

/* ------------------------------------------------------------------ *
 * <LoadBalancerDemo> — one VIP, an edge router spreading connections
 * across L4 load-balancer nodes (ECMP), and each node picking a backend.
 *
 * Every connection was opened when the site had 3 LB nodes and 4 backends
 * (the baseline). Kill an LB node, kill or add a backend, and see which
 * established connections now land on a different backend — those break,
 * because the new backend has never heard of them.
 *
 * Backend choice is either plain modulo hashing or rendezvous hashing
 * (a consistent-hashing scheme: only connections whose backend vanished
 * move). Maglev uses a lookup table instead, with the same property.
 * ------------------------------------------------------------------ */

const CONNS = [
  "49.36.10.5:51001",
  "49.36.10.5:51002",
  "103.21.4.9:40112",
  "117.96.2.44:55310",
  "157.48.3.7:61022",
  "182.69.8.1:49700",
  "27.4.200.6:50555",
  "106.51.7.30:58881",
  "122.172.9.2:43210",
  "223.187.5.5:60001",
  "59.95.33.8:52525",
  "152.58.1.19:47474",
];
const LBS = ["LB-1", "LB-2", "LB-3"];
const BASE_BACKENDS = ["app-1", "app-2", "app-3", "app-4"];
const ALL_BACKENDS = ["app-1", "app-2", "app-3", "app-4", "app-5", "app-6"];
const BTN = "rounded-md border px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors";

type Mode = "modulo" | "consistent";

/** FNV-1a, 32-bit. Deterministic and good enough to spread demo keys. */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function pickBackend(conn: string, backends: string[], mode: Mode): string | null {
  if (backends.length === 0) return null;
  if (mode === "modulo") return backends[hash(conn) % backends.length];
  // rendezvous: every backend gets a score for this connection; highest wins
  let best = backends[0];
  let bestScore = -1;
  for (const b of backends) {
    const s = hash(`${conn}|${b}`);
    if (s > bestScore) {
      bestScore = s;
      best = b;
    }
  }
  return best;
}

function route(conn: string, lbs: string[], backends: string[], mode: Mode) {
  const lb = lbs.length ? lbs[hash(`ecmp|${conn}`) % lbs.length] : null;
  return { lb, backend: lb ? pickBackend(conn, backends, mode) : null };
}

export function LoadBalancerDemo() {
  const [mode, setMode] = useState<Mode>("consistent");
  const [lbUp, setLbUp] = useState<Record<string, boolean>>({ "LB-1": true, "LB-2": true, "LB-3": true });
  const [backends, setBackends] = useState<string[]>(BASE_BACKENDS);

  const liveLbs = LBS.filter((l) => lbUp[l]);
  const reset = () => {
    setLbUp({ "LB-1": true, "LB-2": true, "LB-3": true });
    setBackends(BASE_BACKENDS);
  };
  const toggleBackend = (b: string) =>
    setBackends(backends.includes(b) ? backends.filter((x) => x !== b) : ALL_BACKENDS.filter((x) => backends.includes(x) || x === b));

  const rows = CONNS.map((c) => {
    const before = route(c, LBS, BASE_BACKENDS, mode);
    const now = route(c, liveLbs, backends, mode);
    let tone: "ok" | "info" | "bad" | "lost";
    let text: string;
    if (!now.lb || !now.backend) {
      tone = "lost";
      text = "no LB node or backend left";
    } else if (!backends.includes(before.backend!)) {
      tone = "lost";
      text = `its backend ${before.backend} is gone — unavoidable`;
    } else if (now.backend !== before.backend) {
      tone = "bad";
      text = `broken: now sent to ${now.backend}, which has no such connection → reset`;
    } else if (now.lb !== before.lb) {
      tone = "info";
      text = `survives: different LB node, same backend`;
    } else {
      tone = "ok";
      text = "unchanged";
    }
    return { c, before, now, tone, text };
  });

  const count = (t: string) => rows.filter((r) => r.tone === t).length;
  const toneClass = { ok: "text-proof", info: "text-insight", bad: "text-pitfall", lost: "text-fg-faint" };

  return (
    <figure className="not-prose my-6 overflow-hidden rounded-xl border border-border-base bg-bg-raised text-[14px]">
      <figcaption className="flex flex-wrap items-center justify-between gap-2 border-b border-border-base px-4 py-2">
        <span className="font-mono text-[11px] font-semibold tracking-[0.06em] text-fg-muted uppercase">
          One VIP · ECMP → LB nodes → backends
        </span>
        <span className="flex flex-wrap gap-1.5">
          {(["modulo", "consistent"] as Mode[]).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={`${BTN} ${mode === m ? "border-accent bg-accent-soft text-accent" : "border-border-strong text-fg-muted hover:text-fg"}`}
            >
              {m === "modulo" ? "modulo hash" : "consistent hash"}
            </button>
          ))}
          <button type="button" onClick={reset} className={`${BTN} border-border-strong text-fg-muted hover:text-fg`}>
            reset
          </button>
        </span>
      </figcaption>

      <div className="space-y-4 p-4">
        <div className="grid gap-3 md:grid-cols-2">
          <div>
            <div className="mb-1 font-mono text-[10.5px] font-semibold text-fg-faint uppercase">
              LB nodes (all announce the VIP) — click to kill / revive
            </div>
            <div className="flex flex-wrap gap-1.5">
              {LBS.map((l) => (
                <button
                  key={l}
                  type="button"
                  onClick={() => setLbUp({ ...lbUp, [l]: !lbUp[l] })}
                  className={`${BTN} ${lbUp[l] ? "border-accent bg-accent-soft text-accent" : "border-pitfall-border bg-pitfall-bg text-pitfall line-through"}`}
                >
                  {l}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="mb-1 font-mono text-[10.5px] font-semibold text-fg-faint uppercase">
              Backends — click to remove / add
            </div>
            <div className="flex flex-wrap gap-1.5">
              {ALL_BACKENDS.map((b) => {
                const on = backends.includes(b);
                const base = BASE_BACKENDS.includes(b);
                return (
                  <button
                    key={b}
                    type="button"
                    onClick={() => toggleBackend(b)}
                    className={`${BTN} ${
                      on
                        ? base
                          ? "border-proof-border bg-proof-bg text-proof"
                          : "border-insight-border bg-insight-bg text-insight"
                        : base
                          ? "border-pitfall-border bg-pitfall-bg text-pitfall line-through"
                          : "border-dashed border-border-strong text-fg-faint"
                    }`}
                  >
                    {on || base ? b : `+ ${b}`}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto rounded-lg border border-border-base">
          <table className="w-full border-collapse font-mono text-[12px]">
            <thead>
              <tr className="bg-bg-sunken text-left text-[10.5px] text-fg-faint uppercase">
                <th className="px-3 py-2 font-semibold">client ip:port</th>
                <th className="px-3 py-2 font-semibold">opened on</th>
                <th className="px-3 py-2 font-semibold">now</th>
                <th className="px-3 py-2 font-semibold">what happens</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.c} className="border-t border-border-base align-top">
                  <td className="px-3 py-1.5 text-fg">{r.c}</td>
                  <td className="px-3 py-1.5 whitespace-nowrap text-fg-muted">
                    {r.before.lb} → {r.before.backend}
                  </td>
                  <td className="px-3 py-1.5 whitespace-nowrap text-fg">
                    {r.now.lb ?? "—"} → {r.now.backend ?? "—"}
                  </td>
                  <td className={`px-3 py-1.5 ${toneClass[r.tone]}`}>{r.text}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11.5px]">
          <span className="text-proof">{count("ok")} unchanged</span>
          <span className="text-insight">{count("info")} moved LB node, kept backend</span>
          <span className="text-pitfall">{count("bad")} broken by re-hashing</span>
          <span className="text-fg-faint">{count("lost")} lost with their backend</span>
        </div>

        <p className="m-0 text-[13.5px] leading-relaxed text-fg-muted">
          Every LB node runs the same hash over the same backend list, so whichever node ECMP picks, it chooses the
          same backend — killing an LB node costs nothing. The difference is what happens when the{" "}
          <strong className="text-fg">backend list</strong> changes. With modulo hashing, adding one backend changes
          the answer for most connections. With consistent hashing (here rendezvous hashing; Maglev uses a lookup
          table with the same property) only the connections that belonged to a removed backend move, and adding a
          backend takes only its fair share.
        </p>
      </div>
    </figure>
  );
}
