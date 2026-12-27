"use client";

import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { NodeView, Panel, Step, View } from "@/lib/dblab/engine";
import { SCENARIOS, defaults, type Scenario } from "@/lib/dblab/scenarios";

/* ------------------------------------------------------------------ *
 * <DbLab> — the Database Lab.
 *
 *   <DbLab />                       full lab with the scenario catalog
 *   <DbLab scenario="deadlock" />   one scenario, embedded in a notes page
 *
 * Steps come from a real (tiny) engine; this file only draws them.
 * ------------------------------------------------------------------ */

const TX_TONE: Record<string, string> = {
  T1: "border-accent bg-accent-soft text-accent",
  T2: "border-insight-border bg-insight-bg text-insight",
  T3: "border-proof-border bg-proof-bg text-proof",
};
const tone = (tx?: string) => (tx && TX_TONE[tx]) || "border-border-strong bg-bg-sunken text-fg-muted";

const PANEL_TITLE: Record<Panel, string> = {
  sessions: "Sessions",
  pipeline: "Query pipeline",
  PRIMARY: "PRIMARY — clustered index (the table)",
  idx_city: "idx_city — secondary index (city, id)",
  pool: "Buffer pool",
  wal: "Redo log (WAL)",
  locks: "Lock manager",
  mvcc: "MVCC — version chains (InnoDB)",
  pg: "Same rows in Postgres — heap tuples",
  disk: "Disk vs memory",
};

const WIDE: Panel[] = ["PRIMARY", "idx_city", "sessions"];
const BTN = "rounded-md border px-2.5 py-1 font-mono text-[11.5px] font-semibold transition-colors disabled:opacity-35";

export function DbLab({ scenario }: { scenario?: string }) {
  const locked = scenario ? SCENARIOS.find((s) => s.id === scenario) : undefined;
  const [sid, setSid] = useState(locked?.id ?? SCENARIOS[0].id);
  const sc = SCENARIOS.find((s) => s.id === sid)!;
  const [params, setParams] = useState<Record<string, string>>(() => defaults(locked ?? SCENARIOS[0]));
  const [i, setI] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const steps = useMemo(() => sc.build(params), [sc, params]);
  const step = steps[Math.min(i, steps.length - 1)];

  useEffect(() => {
    if (!playing || i >= steps.length - 1) return;
    const t = setTimeout(() => {
      setI(i + 1);
      if (i + 1 >= steps.length - 1) setPlaying(false);
    }, 2200);
    return () => clearTimeout(t);
  }, [playing, i, steps.length]);

  // The full lab mirrors its state in the URL hash, so a step can be linked to:
  //   /database/lab/#lab=deadlock&step=12&order=opposite
  const hashReady = useRef(false);
  useEffect(() => {
    if (locked) return;
    const apply = () => {
      const h = new URLSearchParams(window.location.hash.replace(/^#/, ""));
      const s = SCENARIOS.find((x) => x.id === h.get("lab"));
      if (s) {
        const p = defaults(s);
        for (const prm of s.params) {
          const v = h.get(prm.key);
          if (v && prm.options.some((o) => o.value === v)) p[prm.key] = v;
        }
        setSid(s.id);
        setParams(p);
        setI(Math.max(0, Number(h.get("step") ?? 1) - 1));
      }
      hashReady.current = true;
    };
    const t = setTimeout(apply, 0);
    window.addEventListener("hashchange", apply);
    return () => {
      clearTimeout(t);
      window.removeEventListener("hashchange", apply);
    };
  }, [locked]);
  useEffect(() => {
    if (locked || !hashReady.current) return;
    const q = new URLSearchParams({ lab: sid, step: String(Math.min(i, steps.length - 1) + 1), ...params });
    window.history.replaceState(null, "", `#${q.toString()}`);
  }, [locked, sid, i, params, steps.length]);

  useEffect(() => {
    if (!expanded) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setExpanded(false);
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [expanded]);

  const pick = (s: Scenario) => {
    setSid(s.id);
    setParams(defaults(s));
    setI(0);
    setPlaying(false);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).tagName === "SELECT") return;
    if (e.key === "ArrowRight") setI((x) => Math.min(steps.length - 1, x + 1));
    if (e.key === "ArrowLeft") setI((x) => Math.max(0, x - 1));
  };

  const groups = [...new Set(SCENARIOS.map((s) => s.group))];

  const lab = (
    <figure
      tabIndex={0}
      onKeyDown={onKey}
      className={`not-prose overflow-hidden border border-border-base bg-bg-raised text-[14px] outline-none ${expanded ? "mx-auto max-w-[1600px] rounded-2xl" : "my-6 rounded-xl"}`}
    >
      {/* header */}
      <figcaption className="flex flex-wrap items-center justify-between gap-2 border-b border-border-base px-4 py-2.5">
        <span className="font-mono text-[11.5px] font-semibold tracking-[0.06em] text-fg-muted uppercase">
          Database lab {locked ? `· ${sc.title}` : ""}
        </span>
        <button type="button" onClick={() => setExpanded(!expanded)} className={`${BTN} border-insight-border bg-insight-bg text-insight`}>
          {expanded ? "✕ close" : "⤢ expand"}
        </button>
      </figcaption>

      <div className={`grid gap-0 ${!locked ? "lg:grid-cols-[15rem_1fr]" : ""}`}>
        {/* catalog */}
        {!locked && (
          <nav className="border-b border-border-base p-3 lg:border-r lg:border-b-0">
            {groups.map((g) => (
              <div key={g} className="mb-3 last:mb-0">
                <div className="mb-1 font-mono text-[10.5px] font-semibold tracking-wide text-fg-faint uppercase">{g}</div>
                <ul className="m-0 list-none space-y-0.5 p-0">
                  {SCENARIOS.filter((s) => s.group === g).map((s) => (
                    <li key={s.id}>
                      <button
                        type="button"
                        onClick={() => pick(s)}
                        className={`w-full rounded-md px-2 py-1 text-left text-[13px] leading-snug transition-colors ${
                          s.id === sid ? "bg-accent-soft font-semibold text-accent" : "text-fg-muted hover:bg-bg-sunken hover:text-fg"
                        }`}
                      >
                        {s.title}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        )}

        <div className="min-w-0 space-y-3 p-3 sm:p-4">
          {/* scenario + params */}
          <div>
            {!locked && <h3 className="m-0 text-[16px] font-semibold text-fg">{sc.title}</h3>}
            <p className="m-0 mt-0.5 text-[13px] text-fg-muted">{sc.blurb}</p>
            {sc.params.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-3">
                {sc.params.map((p) => (
                  <label key={p.key} className="flex items-center gap-1.5">
                    <span className="font-mono text-[10.5px] font-semibold text-fg-faint uppercase">{p.label}</span>
                    <select
                      value={params[p.key]}
                      onChange={(e) => {
                        setParams({ ...params, [p.key]: e.target.value });
                        setI(0);
                        setPlaying(false);
                      }}
                      className="rounded-md border border-border-strong bg-bg px-2 py-1 font-mono text-[12px] text-fg outline-none focus:border-accent"
                    >
                      {p.options.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            )}
          </div>

          {/* controls */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" onClick={() => { setI(0); setPlaying(false); }} disabled={i === 0} className={`${BTN} border-border-strong text-fg-muted hover:text-fg`}>⏮</button>
            <button type="button" onClick={() => setI(Math.max(0, i - 1))} disabled={i === 0} className={`${BTN} border-border-strong text-fg hover:bg-bg-sunken`}>◂ back</button>
            <button type="button" onClick={() => setI(Math.min(steps.length - 1, i + 1))} disabled={i >= steps.length - 1} className={`${BTN} border-accent bg-accent text-accent-fg`}>step ▸</button>
            <button type="button" onClick={() => setPlaying(!playing)} disabled={i >= steps.length - 1 && !playing} className={`${BTN} border-border-strong text-fg hover:bg-bg-sunken`}>{playing ? "⏸ pause" : "▶ play"}</button>
            <span className="ml-1 font-mono text-[11.5px] text-fg-faint">
              {i + 1} / {steps.length}
            </span>
            <div className="flex min-w-[8rem] flex-1 gap-[2px]">
              {steps.map((s, k) => (
                <button
                  type="button"
                  key={k}
                  aria-label={`step ${k + 1}: ${s.title}`}
                  title={s.title}
                  onClick={() => setI(k)}
                  className={`h-2 flex-1 rounded-sm ${k === i ? "bg-accent" : k < i ? "bg-accent/40" : "bg-border-strong"}`}
                />
              ))}
            </div>
          </div>

          {/* narration */}
          <div className="rounded-xl border border-accent/50 bg-accent-soft/30 p-3">
            <div className="flex flex-wrap items-center gap-2">
              {step.actor && <span className={`rounded border px-1.5 font-mono text-[11px] font-bold ${tone(step.actor)}`}>{step.actor}</span>}
              <span className="text-[15px] font-semibold text-fg">{step.title}</span>
            </div>
            <Rich text={step.text} className="mt-1.5 text-[13.5px] leading-relaxed text-fg-muted" />
          </div>

          {/* panels */}
          <div className="grid gap-3 xl:grid-cols-2">
            {sc.panels.map((p) => (
              <PanelBox key={p} id={p} lit={step.focus.includes(p)} wide={WIDE.includes(p) || sc.panels.length < 3}>
                <PanelBody id={p} view={step.view} />
              </PanelBox>
            ))}
          </div>
          <p className="m-0 font-mono text-[10.5px] text-fg-faint">← → keys step through · panels outlined in blue changed in this step</p>
        </div>
      </div>
    </figure>
  );

  if (!expanded) return lab;
  return (
    <>
      <div className="not-prose my-6 rounded-xl border border-dashed border-border-strong p-6 text-center text-sm text-fg-muted">
        The database lab is open full screen.{" "}
        <button type="button" onClick={() => setExpanded(false)} className="font-semibold text-accent">
          Close it
        </button>
      </div>
      {createPortal(<div className="content-dark fixed inset-0 z-[100] overflow-auto bg-bg/95 p-3 backdrop-blur-sm sm:p-6">{lab}</div>, document.body)}
    </>
  );
}

/* ------------------------------------------------------------------ */

function PanelBox({ id, lit, wide, children }: { id: Panel; lit: boolean; wide: boolean; children: ReactNode }) {
  return (
    <section
      className={`min-w-0 rounded-xl border p-3 transition-colors ${wide ? "xl:col-span-2" : ""} ${
        lit ? "border-accent bg-bg shadow-[0_0_0_1px_var(--accent)]" : "border-border-base bg-bg"
      }`}
    >
      <h4 className="m-0 mb-2 flex items-center gap-2 font-mono text-[10.5px] font-semibold tracking-[0.06em] text-fg-faint uppercase">
        {lit && <span className="size-1.5 rounded-full bg-accent" />}
        {PANEL_TITLE[id]}
      </h4>
      {children}
    </section>
  );
}

function PanelBody({ id, view }: { id: Panel; view: View }) {
  switch (id) {
    case "sessions":
      return <Sessions view={view} />;
    case "pipeline":
      return <Pipeline view={view} />;
    case "PRIMARY":
    case "idx_city":
      return <Tree view={view} index={id} />;
    case "pool":
      return <Pool view={view} />;
    case "wal":
      return <Wal view={view} />;
    case "locks":
      return <Locks view={view} />;
    case "mvcc":
      return <Mvcc view={view} />;
    case "pg":
      return <Pg view={view} />;
    case "disk":
      return <Disk view={view} />;
  }
}

/* ---------------- panels ---------------- */

const STATE_TONE: Record<string, string> = {
  active: "text-fg-muted",
  waiting: "text-insight font-bold",
  committed: "text-proof",
  aborted: "text-pitfall",
};

function Sessions({ view }: { view: View }) {
  if (!view.txns.length) return <Empty>No transactions.</Empty>;
  return (
    <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${view.txns.length}, minmax(0, 1fr))` }}>
      {view.txns.map((t) => (
        <div key={t.name} className={`min-w-0 rounded-lg border p-2 ${t.state === "waiting" ? "border-insight-border bg-insight-bg/40" : "border-border-base"}`}>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={`rounded border px-1.5 font-mono text-[11px] font-bold ${tone(t.name)}`}>{t.name}</span>
            <span className="font-mono text-[10.5px] text-fg-faint">trx {t.trxId}</span>
            <span className="font-mono text-[10.5px] text-fg-faint">{t.iso.replace("REPEATABLE READ", "RR").replace("READ COMMITTED", "RC").replace("READ UNCOMMITTED", "RU")}</span>
            <span className={`ml-auto font-mono text-[10.5px] uppercase ${STATE_TONE[t.state]}`}>{t.state === "waiting" ? "⏳ waiting" : t.state}</span>
          </div>
          <ol className="m-0 mt-1.5 list-none space-y-1 p-0">
            {t.stmts.map((s, k) => (
              <li key={k} className="font-mono text-[11.5px] leading-snug">
                <span className={s.status === "failed" ? "text-pitfall" : s.status === "running" ? "text-fg" : "text-fg-muted"}>
                  {s.status === "running" ? (t.state === "waiting" ? "⏳ " : "▸ ") : s.status === "failed" ? "✗ " : "✓ "}
                  {s.sql}
                </span>
                {s.result && <div className={`pl-4 ${s.status === "failed" ? "text-pitfall" : "text-proof"}`}>→ {s.result}</div>}
              </li>
            ))}
          </ol>
        </div>
      ))}
    </div>
  );
}

function Pipeline({ view }: { view: View }) {
  const p = view.pipeline;
  if (!p) return <Empty>Not started.</Empty>;
  const stages = ["Parse", "Optimize", "Execute", "Return"];
  const max = Math.max(...(p.plans ?? []).map((x) => x.cost), 1);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1">
        {stages.map((s, k) => (
          <Fragment key={s}>
            <span
              className={`rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold ${
                k === p.stage ? "border-accent bg-accent text-accent-fg" : k < p.stage ? "border-accent text-accent" : "border-border-strong text-fg-faint"
              }`}
            >
              {s}
            </span>
            {k < stages.length - 1 && <span className="text-fg-faint">→</span>}
          </Fragment>
        ))}
      </div>
      <div className="rounded-md bg-bg-sunken px-2 py-1 font-mono text-[11.5px] text-fg">{p.sql}</div>
      {p.plans && (
        <table className="w-full border-collapse font-mono text-[11.5px]">
          <tbody>
            {p.plans.map((pl) => (
              <tr key={pl.name} className={pl.chosen ? "text-fg" : "text-fg-faint"}>
                <td className="py-0.5 pr-2 whitespace-nowrap">{pl.chosen ? "▸ " : "  "}{pl.name}</td>
                <td className="w-full py-0.5">
                  <span className={`inline-block h-2 rounded-sm align-middle ${pl.chosen ? "bg-accent" : "bg-border-strong"}`} style={{ width: `${(pl.cost / max) * 100}%` }} />
                </td>
                <td className="py-0.5 pl-2 text-right">{pl.cost}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function Tree({ view, index }: { view: View; index: "PRIMARY" | "idx_city" }) {
  const t = view.trees[index];
  return (
    <div className="overflow-x-auto pb-1">
      <div className="min-w-max space-y-3">
        {t.levels.map((lvl, d) => (
          <div key={d} className="flex items-start justify-center gap-2">
            {lvl.map((n, k) => (
              <Fragment key={n.id}>
                <TreeNode n={n} />
                {n.leaf && k < lvl.length - 1 && <span className="self-center font-mono text-[11px] text-fg-faint">→</span>}
              </Fragment>
            ))}
          </div>
        ))}
      </div>
      <p className="m-0 mt-2 font-mono text-[10.5px] text-fg-faint">
        height {t.height} · {index === "PRIMARY" ? "leaves hold the full rows" : "leaves hold (city, id) — the id leads back to PRIMARY"}
      </p>
    </div>
  );
}

function TreeNode({ n }: { n: NodeView }) {
  return (
    <div
      className={`relative min-w-[3.5rem] rounded-md border px-1.5 pt-0.5 pb-1 transition-colors ${
        n.hl ? "border-accent bg-accent-soft shadow-[0_0_0_1px_var(--accent)]" : n.leaf ? "border-border-strong bg-bg-raised" : "border-border-strong bg-bg-sunken"
      }`}
    >
      <div className="flex items-center justify-between gap-1">
        <span className="font-mono text-[9.5px] text-fg-faint">{n.id}</span>
        <span className="flex gap-0.5">
          {n.latches.map((l, k) => (
            <span key={k} title={`${l.tx} holds an ${l.mode}-latch`} className={`rounded border px-0.5 font-mono text-[9px] leading-tight font-bold ${tone(l.tx)}`}>
              🔒{l.mode}·{l.tx}
            </span>
          ))}
        </span>
      </div>
      <div className="mt-0.5 flex gap-0.5">
        {n.keys.length === 0 && <span className="font-mono text-[11px] text-fg-faint">∅</span>}
        {n.keys.map((k, j) => (
          <span
            key={j}
            className={`rounded px-1 font-mono text-[11px] leading-snug font-semibold ${
              k.hl ? "bg-accent text-accent-fg" : k.deleted ? "text-pitfall line-through" : n.leaf ? "bg-bg-sunken text-fg" : "text-fg-muted"
            }`}
          >
            {k.label}
          </span>
        ))}
      </div>
    </div>
  );
}

function Pool({ view }: { view: View }) {
  const { capacity, frames, stats } = view.pool;
  const slots = Array.from({ length: capacity }, (_, k) => frames[k]);
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6">
        {slots.map((f, k) =>
          f ? (
            <div
              key={k}
              className={`rounded-md border px-1.5 py-1 font-mono text-[11px] ${f.hl ? "border-accent bg-accent-soft" : f.dirty ? "border-insight-border bg-insight-bg/50" : "border-border-strong bg-bg-raised"}`}
            >
              <div className="flex items-center justify-between">
                <span className="font-bold text-fg">{f.page}</span>
                {f.dirty && <span title="dirty: newer in memory than on disk" className="text-insight">●</span>}
              </div>
              <div className="text-[9.5px] text-fg-faint">
                {f.pin ? `pin ${f.pin} · ` : ""}LSN {f.lsn}
              </div>
            </div>
          ) : (
            <div key={k} className="rounded-md border border-dashed border-border-base px-1.5 py-1 font-mono text-[10px] text-fg-faint">
              free
            </div>
          ),
        )}
      </div>
      <p className="m-0 font-mono text-[10.5px] text-fg-faint">
        MRU → LRU · hits {stats.hits} · misses {stats.misses} · disk reads {stats.reads} · page writes {stats.writes} · <span className="text-insight">●</span> dirty
      </p>
    </div>
  );
}

function Wal({ view }: { view: View }) {
  const { records, flushed, checkpoint } = view.wal;
  if (!records.length) return <Empty>Empty. Every change will be described here before it may reach a data page on disk.</Empty>;
  return (
    <div className="max-h-[16rem] overflow-y-auto">
      <table className="w-full border-collapse font-mono text-[11px]">
        <tbody>
          {records.map((r) => (
            <Fragment key={r.lsn}>
              <tr className={`${r.hl ? "bg-accent-soft" : ""} ${r.lost ? "text-pitfall line-through" : r.lsn <= flushed ? "text-fg" : "text-fg-muted"}`}>
                <td className="py-0.5 pr-2 text-fg-faint">{r.lsn}</td>
                <td className="py-0.5 pr-2">
                  <span className={`rounded border px-1 text-[10px] font-bold ${tone(r.tx)}`}>{r.tx}</span>
                </td>
                <td className="py-0.5 pr-2 font-bold">{r.type}</td>
                <td className="py-0.5">{r.desc}</td>
                <td className="py-0.5 pl-2 text-right text-[9.5px] whitespace-nowrap text-fg-faint">{r.lost ? "lost" : r.lsn <= flushed ? "on disk" : "log buffer"}</td>
              </tr>
              {r.lsn === checkpoint && checkpoint > 0 && (
                <tr>
                  <td colSpan={5} className="py-0.5 text-center text-[9.5px] text-proof">── checkpoint ──</td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
      <p className="m-0 mt-1 font-mono text-[10.5px] text-fg-faint">flushed (fsync&apos;d) up to LSN {flushed}</p>
    </div>
  );
}

function Locks({ view }: { view: View }) {
  return (
    <div className="space-y-2">
      {view.deadlock && (
        <div className="rounded-md border border-pitfall-border bg-pitfall-bg px-2 py-1 font-mono text-[11.5px] font-bold text-pitfall">
          DEADLOCK: {view.deadlock.join(" → ")}
        </div>
      )}
      {view.locks.length ? (
        <table className="w-full border-collapse font-mono text-[11.5px]">
          <thead>
            <tr className="text-left text-[10px] text-fg-faint uppercase">
              <th className="pb-1 font-semibold">resource</th>
              <th className="pb-1 font-semibold">lock</th>
              <th className="pb-1 font-semibold">txn</th>
              <th className="pb-1 font-semibold">status</th>
            </tr>
          </thead>
          <tbody>
            {view.locks.map((l) => (
              <tr key={l.id} className={`${l.hl ? "bg-accent-soft" : ""} ${l.granted ? "" : "text-insight"}`}>
                <td className="py-0.5 pr-2">{l.res}</td>
                <td className="py-0.5 pr-2">{l.kind}</td>
                <td className="py-0.5 pr-2">
                  <span className={`rounded border px-1 text-[10px] font-bold ${tone(l.tx)}`}>{l.tx}</span>
                </td>
                <td className="py-0.5 font-bold">{l.granted ? "granted" : "⏳ WAITING"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <Empty>No locks held.</Empty>
      )}
      {view.waits.length > 0 && (
        <p className="m-0 font-mono text-[11.5px] text-insight">wait-for: {view.waits.map(([a, b]) => `${a} → ${b}`).join(", ")}</p>
      )}
    </div>
  );
}

function VisBadges({ vis }: { vis: Record<string, { ok: boolean; why: string }> }) {
  const entries = Object.entries(vis);
  if (!entries.length) return null;
  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {entries.map(([tx, v]) => (
        <span key={tx} title={v.why} className={`rounded border px-1 font-mono text-[10px] font-bold ${v.ok ? "border-proof-border bg-proof-bg text-proof" : "border-pitfall-border bg-pitfall-bg text-pitfall"}`}>
          {tx} {v.ok ? "sees" : "skips"}
        </span>
      ))}
    </div>
  );
}

function Mvcc({ view }: { view: View }) {
  const rvs = view.txns.filter((t) => t.rv && t.state !== "committed" && t.state !== "aborted");
  return (
    <div className="space-y-2.5">
      {view.chains.map((c) => (
        <div key={c.id}>
          <div className="mb-1 font-mono text-[10.5px] text-fg-faint">row id {c.id}</div>
          {c.versions.length ? (
            <div className="flex flex-wrap items-stretch gap-1">
              {c.versions.map((v, k) => (
                <Fragment key={k}>
                  {k > 0 && <span className="self-center font-mono text-[10px] text-fg-faint">roll_ptr →</span>}
                  <div className={`rounded-md border px-2 py-1 ${k === 0 ? "border-border-strong bg-bg-raised" : "border-dashed border-border-strong bg-bg-sunken"}`}>
                    <div className="font-mono text-[9.5px] text-fg-faint">
                      {v.where} · trx {v.trxId}
                    </div>
                    <div className={`font-mono text-[11.5px] font-semibold ${v.deleted ? "text-pitfall" : "text-fg"}`}>{v.label}</div>
                    <VisBadges vis={v.vis} />
                  </div>
                </Fragment>
              ))}
            </div>
          ) : (
            <Empty>purged — gone from the index</Empty>
          )}
        </div>
      ))}
      {rvs.length > 0 && (
        <div className="space-y-0.5 border-t border-border-base pt-2">
          {rvs.map((t) => (
            <p key={t.name} className="m-0 font-mono text-[11px] text-fg-muted">
              <span className={`mr-1 rounded border px-1 text-[10px] font-bold ${tone(t.name)}`}>{t.name}</span>
              read view: active [{t.rv!.ids.join(", ") || "none"}], up_limit {t.rv!.up}, low_limit {t.rv!.low}
            </p>
          ))}
        </div>
      )}
      <p className="m-0 font-mono text-[10px] text-fg-faint">hover a badge for the visibility rule that decided it</p>
    </div>
  );
}

function Pg({ view }: { view: View }) {
  const ids = new Set(view.chains.map((c) => c.id));
  const rows = view.pg.filter((t) => !ids.size || ids.has(t.id));
  if (!rows.length) return <Empty>—</Empty>;
  return (
    <table className="w-full border-collapse font-mono text-[11.5px]">
      <thead>
        <tr className="text-left text-[10px] text-fg-faint uppercase">
          <th className="pb-1 font-semibold">ctid</th>
          <th className="pb-1 font-semibold">row</th>
          <th className="pb-1 font-semibold">xmin</th>
          <th className="pb-1 font-semibold">xmax</th>
          <th className="pb-1 font-semibold">visible to</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((t) => (
          <tr key={t.ctid} className={t.removed ? "text-fg-faint line-through" : "text-fg"}>
            <td className="py-0.5 pr-2">{t.ctid}</td>
            <td className="py-0.5 pr-2">{t.label}</td>
            <td className="py-0.5 pr-2">{t.xmin}</td>
            <td className="py-0.5 pr-2">{t.xmax ?? "—"}</td>
            <td className="py-0.5">{t.removed ? "vacuumed" : <VisBadges vis={t.vis} />}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Disk({ view }: { view: View }) {
  if (!view.disk) return null;
  return (
    <table className="w-full border-collapse font-mono text-[12px]">
      <thead>
        <tr className="text-left text-[10px] text-fg-faint uppercase">
          <th className="pb-1 font-semibold">row</th>
          <th className="pb-1 font-semibold">on disk (data file)</th>
          <th className="pb-1 font-semibold">in memory (buffer pool)</th>
        </tr>
      </thead>
      <tbody>
        {view.disk.map((d) => (
          <tr key={d.id}>
            <td className="py-0.5 pr-2 text-fg-faint">id {d.id}</td>
            <td className="py-0.5 pr-2 font-bold text-fg">{d.disk}</td>
            <td className={`py-0.5 font-bold ${d.mem === "lost" ? "text-pitfall" : d.mem !== d.disk ? "text-insight" : "text-fg-muted"}`}>{d.mem}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="m-0 font-mono text-[11.5px] text-fg-faint">{children}</p>;
}

/* ---------------- a very small markdown: **bold**, *em*, `code`, • bullets ---------------- */

function inline(s: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push(s.slice(last, m.index));
    const t = m[0];
    if (t.startsWith("**")) out.push(<strong key={k++} className="font-semibold text-fg">{t.slice(2, -2)}</strong>);
    else if (t.startsWith("`")) out.push(<code key={k++} className="rounded bg-bg-sunken px-1 font-mono text-[0.9em] text-fg">{t.slice(1, -1)}</code>);
    else out.push(<em key={k++}>{t.slice(1, -1)}</em>);
    last = m.index + t.length;
  }
  if (last < s.length) out.push(s.slice(last));
  return out;
}

function Rich({ text, className }: { text: string; className?: string }) {
  const lines = text.split("\n");
  return (
    <div className={className}>
      {lines.map((l, k) =>
        l.trim() === "" ? (
          <div key={k} className="h-1.5" />
        ) : l.startsWith("• ") ? (
          <div key={k} className="pl-3 font-mono text-[12px] leading-snug">
            {inline(l)}
          </div>
        ) : (
          <div key={k}>{inline(l)}</div>
        ),
      )}
    </div>
  );
}

export type { Step };
