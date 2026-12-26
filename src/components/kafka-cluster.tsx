"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  GROUP,
  LAYOUTS,
  allParts,
  initial,
  kill,
  nameOf,
  preferred,
  restart,
  stores,
  votes,
  type Highlight,
  type KNode,
  type Layout,
  type Selection,
  type State,
} from "@/components/kafka-cluster-model";

/* ------------------------------------------------------------------ *
 * <KafkaCluster> — an interactive system diagram of a KRaft cluster.
 *
 * Three tiers (clients · brokers · controller quorum) joined by the real
 * connections between them. Sizes are in `em`, so the expanded view just
 * raises the base font size. Lines are an SVG overlay measured from the
 * DOM, re-measured on every state change and resize.
 * ------------------------------------------------------------------ */

type EdgeKind = "data" | "coord" | "meta" | "repl" | "boot";

interface Edge {
  from: string;
  to: string;
  kind: EdgeKind;
}

const EDGE: Record<EdgeKind, { label: string; short: string; color: string; dash?: string; width: number }> = {
  data: { label: "produce / fetch → partition leaders", short: "produce/fetch", color: "var(--accent)", width: 2 },
  coord: { label: "consumer → group coordinator", short: "coordinator", color: "var(--proof)", dash: "7 5", width: 2 },
  meta: { label: "metadata from the active controller", short: "metadata", color: "var(--insight)", dash: "2 5", width: 2 },
  repl: { label: "followers pull from the leader", short: "replication", color: "var(--fg-muted)", width: 1.5 },
  boot: { label: "bootstrap: first contact", short: "bootstrap", color: "var(--accent)", dash: "2 4", width: 1.5 },
};

type Rect = { x: number; y: number; w: number; h: number };

const BTN = "rounded-md border px-[0.7em] py-[0.3em] font-mono text-[0.78em] font-semibold transition-colors";

export function KafkaCluster() {
  const [mode, setMode] = useState<"dedicated" | "combined">("dedicated");
  const L = LAYOUTS[mode];
  const [state, setState] = useState<State>(() => initial(LAYOUTS.dedicated));
  const [hl, setHl] = useState<Highlight>(null);
  const [sel, setSel] = useState<Selection>(null);
  const [show, setShow] = useState<Record<EdgeKind, boolean>>({ data: true, coord: true, meta: true, repl: false, boot: false });
  const [expanded, setExpanded] = useState(false);

  const switchMode = (m: "dedicated" | "combined") => {
    setMode(m);
    setState(initial(LAYOUTS[m]));
    setSel(null);
    setHl(null);
  };

  // Escape closes, and the page behind must not scroll while expanded.
  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setExpanded(false);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [expanded]);

  const isDown = (id: string) => state.down.includes(id);
  const alive = (id: string | null | undefined): id is string => !!id && !isDown(id);
  const coordinator = state.leaders[L.offsets.key];
  const leads = (id: string) => allParts(L).some((p) => state.leaders[p.key] === id);
  const liveBootstrap = L.bootstrap.filter((b) => !isDown(b));

  /* ---------------- which nodes are lit ---------------- */

  const nodeMatches = (n: KNode): boolean => {
    if (sel?.type === "part") return allParts(L).find((p) => p.key === sel.key)!.replicas.includes(n.id);
    if (sel?.type === "node") return true;
    switch (hl) {
      case "leaders": return leads(n.id);
      case "controllers": return votes(n.kind);
      case "coordinator": return coordinator === n.id;
      case "bootstrap": return L.bootstrap.includes(n.id);
      default: return true;
    }
  };

  /* ---------------- edges ---------------- */

  const edges: Edge[] = [];
  const uniq = (ids: (string | null)[]) => [...new Set(ids.filter(alive))];

  if (show.boot && liveBootstrap.length) edges.push({ from: "producer", to: liveBootstrap[0], kind: "boot" });
  if (show.data) {
    for (const b of uniq(L.parts.map((p) => state.leaders[p.key]))) edges.push({ from: "producer", to: b, kind: "data" });
    for (const b of uniq(L.parts.filter((p) => p.topic === "orders").map((p) => state.leaders[p.key])))
      edges.push({ from: "consumer", to: b, kind: "data" });
  }
  if (show.coord && alive(coordinator)) edges.push({ from: "consumer", to: coordinator, kind: "coord" });
  if (show.meta && alive(state.active))
    for (const n of L.nodes) if (n.id !== state.active && !isDown(n.id)) edges.push({ from: state.active, to: n.id, kind: "meta" });
  const replParts = sel?.type === "part" ? allParts(L).filter((p) => p.key === sel.key) : show.repl ? allParts(L) : [];
  for (const p of replParts) {
    const leader = state.leaders[p.key];
    if (!alive(leader)) continue;
    for (const r of p.replicas) if (r !== leader && !isDown(r)) edges.push({ from: r, to: leader, kind: "repl" });
  }

  /* ---------------- measuring ---------------- */

  const box = useRef<HTMLDivElement>(null);
  // A stable mutable map (not a ref) so callback refs can register into it.
  const [anchors] = useState(() => new Map<string, HTMLElement | null>());
  const [rects, setRects] = useState<Record<string, Rect>>({});
  const reg = (id: string) => (el: HTMLElement | null) => {
    anchors.set(id, el);
  };

  const measure = useCallback(() => {
    const root = box.current;
    if (!root) return;
    const o = root.getBoundingClientRect();
    const next: Record<string, Rect> = {};
    for (const [id, el] of anchors) {
      if (!el || !el.isConnected) continue;
      const r = el.getBoundingClientRect();
      next[id] = { x: r.left - o.left + root.scrollLeft, y: r.top - o.top, w: r.width, h: r.height };
    }
    setRects((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
  }, [anchors]);

  useLayoutEffect(measure, [measure, mode, state, sel, hl, show, expanded]);
  useEffect(() => {
    const root = box.current;
    if (!root) return;
    const ro = new ResizeObserver(measure);
    ro.observe(root);
    return () => ro.disconnect();
  }, [measure, expanded]);

  /* ---------------- render pieces ---------------- */

  const nodeCard = (n: KNode) => {
    const down = isDown(n.id);
    const active = state.active === n.id;
    const dim = !nodeMatches(n);
    const selected = sel?.type === "node" && sel.id === n.id;
    const toggleSel = () => setSel(selected ? null : { type: "node", id: n.id });
    return (
      <div
        key={n.id}
        ref={reg(n.id)}
        role="button"
        tabIndex={0}
        onClick={toggleSel}
        onKeyDown={(e) => e.key === "Enter" && toggleSel()}
        className={`relative z-10 cursor-pointer rounded-xl border-2 p-[0.8em] text-left shadow-sm transition-opacity ${
          down
            ? "border-pitfall-border bg-pitfall-bg"
            : selected
              ? "border-accent bg-accent-soft"
              : active
                ? "border-insight-border bg-bg"
                : "border-border-strong bg-bg"
        } ${dim ? "opacity-25" : ""}`}
      >
        <div className="flex items-start justify-between gap-[0.5em]">
          <div className="min-w-0">
            <div className={`font-mono text-[1em] font-bold ${down ? "text-pitfall line-through" : "text-fg"}`}>{n.name}</div>
            <div className="font-mono text-[0.78em] text-fg-faint">{n.host}</div>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setState(down ? restart(L, state, n.id) : kill(L, state, n.id));
            }}
            className={`shrink-0 rounded-md border px-[0.5em] py-[0.15em] font-mono text-[0.74em] font-semibold ${
              down ? "border-proof-border text-proof hover:bg-proof-bg" : "border-pitfall-border text-pitfall hover:bg-pitfall-bg"
            }`}
          >
            {down ? "restart" : "kill"}
          </button>
        </div>

        <div className="mt-[0.6em] flex flex-wrap gap-[0.3em]">
          {stores(n.kind) && <Badge tone="muted">broker</Badge>}
          {votes(n.kind) &&
            (active ? <Badge tone="insight">★ active controller</Badge> : <Badge tone="muted">{down ? "controller" : "controller · standby"}</Badge>)}
          {L.bootstrap.includes(n.id) && <Badge tone="accent">bootstrap</Badge>}
          {coordinator === n.id && !down && <Badge tone="proof">coordinator · {GROUP}</Badge>}
          {down && <Badge tone="bad">DOWN</Badge>}
        </div>

        {stores(n.kind) && (
          <div className="mt-[0.6em] border-t border-border-base pt-[0.6em]">
            <div className="mb-[0.35em] font-mono text-[0.68em] tracking-wide text-fg-faint uppercase">replicas</div>
            <div className="flex flex-wrap gap-[0.3em]">
              {allParts(L)
                .filter((p) => p.replicas.includes(n.id))
                .map((p) => {
                  const isLeader = state.leaders[p.key] === n.id && !down;
                  const lag = p.lag?.includes(n.id);
                  const partSel = sel?.type === "part" && sel.key === p.key;
                  const offsets = p === L.offsets;
                  return (
                    <button
                      type="button"
                      key={p.key}
                      title={`${p.key}: ${isLeader ? "leader" : lag ? "follower, out of ISR" : "follower, in sync"}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSel(partSel ? null : { type: "part", key: p.key });
                      }}
                      className={`rounded-md border px-[0.45em] py-[0.1em] font-mono text-[0.8em] font-semibold ${
                        isLeader
                          ? offsets
                            ? "border-proof bg-proof text-bg"
                            : "border-accent bg-accent text-accent-fg"
                          : lag
                            ? "border-dashed border-fg-faint text-fg-faint"
                            : offsets
                              ? "border-proof text-proof"
                              : "border-accent text-accent"
                      } ${partSel ? "ring-2 ring-insight ring-offset-2 ring-offset-bg" : ""}`}
                    >
                      {p.key}
                      {isLeader ? " ★" : ""}
                    </button>
                  );
                })}
            </div>
          </div>
        )}
      </div>
    );
  };

  const voters = L.nodes.filter((n) => votes(n.kind));
  const aliveVoters = voters.filter((v) => !isDown(v.id)).length;
  const quorumNote = `${aliveVoters}/${voters.length} voters alive${state.active ? "" : " · NO QUORUM"}`;
  const controllerOnly = L.nodes.filter((n) => n.kind === "controller");
  const dataNodes = L.nodes.filter((n) => stores(n.kind));

  const diagram = (
    <figure
      className={`not-prose overflow-hidden border border-border-base bg-bg-raised ${expanded ? "mx-auto max-w-[1500px] rounded-2xl" : "my-6 rounded-xl"}`}
      style={{ fontSize: expanded ? 17 : 14.5 }}
    >
      {/* toolbar */}
      <figcaption className="flex flex-wrap items-center justify-between gap-[0.6em] border-b border-border-base px-[1.1em] py-[0.6em]">
        <span className="font-mono text-[0.8em] font-semibold tracking-[0.06em] text-fg-muted uppercase">Kafka cluster · system map</span>
        <span className="flex flex-wrap gap-[0.35em]">
          {(["dedicated", "combined"] as const).map((m) => (
            <button
              type="button"
              key={m}
              onClick={() => switchMode(m)}
              className={`${BTN} ${mode === m ? "border-accent bg-accent text-accent-fg" : "border-border-strong text-fg-muted hover:text-fg"}`}
            >
              {LAYOUTS[m].label}
            </button>
          ))}
          <button type="button" onClick={() => setExpanded(!expanded)} className={`${BTN} border-insight-border bg-insight-bg text-insight`}>
            {expanded ? "✕ close" : "⤢ expand"}
          </button>
        </span>
      </figcaption>

      <div className="space-y-[1em] p-[1.1em]">
        <p className="m-0 text-[0.9em] text-fg-muted">
          {L.blurb} <span className="text-fg-faint">Click any node or partition. Kill things and read the log.</span>
        </p>

        {/* controls */}
        <div className="grid gap-[0.6em] xl:grid-cols-2">
          <Controls label="Highlight">
            {(
              [
                ["leaders", "partition leaders"],
                ["controllers", "controller quorum"],
                ["coordinator", "group coordinator"],
                ["bootstrap", "bootstrap servers"],
              ] as const
            ).map(([k, label]) => (
              <button
                type="button"
                key={k}
                onClick={() => {
                  setHl(hl === k ? null : k);
                  setSel(null);
                }}
                className={`${BTN} ${hl === k ? "border-insight bg-insight-bg text-insight" : "border-border-strong text-fg-muted hover:text-fg"}`}
              >
                {label}
              </button>
            ))}
          </Controls>
          <Controls label="Lines">
            {(Object.keys(EDGE) as EdgeKind[]).map((k) => (
              <button
                type="button"
                key={k}
                onClick={() => setShow({ ...show, [k]: !show[k] })}
                className={`${BTN} flex items-center gap-[0.4em] ${show[k] ? "border-border-strong text-fg" : "border-border-base text-fg-faint line-through"}`}
                title={EDGE[k].label}
              >
                <svg width="22" height="8" aria-hidden>
                  <line x1="1" y1="4" x2="21" y2="4" stroke={EDGE[k].color} strokeWidth={EDGE[k].width + 0.5} strokeDasharray={EDGE[k].dash} />
                </svg>
                {EDGE[k].short}
              </button>
            ))}
          </Controls>
        </div>

        {/* the system */}
        <div ref={box} className="relative overflow-x-auto rounded-xl border border-border-base bg-bg-sunken/60 p-[1em]">
          <div className="min-w-[44em]">
            <Tier label="Clients — your services">
              <div className="flex flex-wrap justify-center gap-[3em]">
                <ClientCard
                  anchor={reg("producer")}
                  name="Producer"
                  sub="order-service"
                  lines={[
                    `bootstrap.servers = ${L.bootstrap.map((b) => L.nodes.find((n) => n.id === b)!.host).join(",")}`,
                    liveBootstrap.length ? "writes orders + payments → their partition leaders" : "CANNOT START — no bootstrap address answers",
                  ]}
                  bad={!liveBootstrap.length}
                />
                <ClientCard
                  anchor={reg("consumer")}
                  name="Consumer"
                  sub={`group.id = ${GROUP}`}
                  lines={[
                    "reads orders → its partition leaders",
                    alive(coordinator) ? `coordinator → ${nameOf(L, coordinator)}` : "NO COORDINATOR — cannot join or commit",
                  ]}
                  bad={!alive(coordinator)}
                />
              </div>
            </Tier>

            <div className="h-[4.5em]" />

            <Tier label={controllerOnly.length ? "Data plane — brokers" : `Brokers + controllers (combined mode) — quorum ${quorumNote}`}>
              <div className="grid grid-cols-[repeat(auto-fit,minmax(13em,1fr))] gap-[1.4em]">{dataNodes.map(nodeCard)}</div>
            </Tier>

            {controllerOnly.length > 0 && (
              <>
                <div className="h-[4.5em]" />
                <Tier label={`Control plane — KRaft controller quorum · ${quorumNote}`}>
                  <div className="mx-auto grid max-w-[48em] grid-cols-[repeat(auto-fit,minmax(12em,1fr))] gap-[1.4em]">
                    {controllerOnly.map(nodeCard)}
                  </div>
                </Tier>
              </>
            )}
            <div className="h-[1.5em]" />
          </div>

          <Lines
            edges={edges}
            rects={rects}
            dimmed={(id) => {
              const n = L.nodes.find((x) => x.id === id);
              return !!n && !nodeMatches(n);
            }}
          />
        </div>

        <p className="m-0 flex flex-wrap gap-x-[1.2em] gap-y-[0.3em] font-mono text-[0.75em] text-fg-faint">
          <span>
            <Swatch cls="border-accent bg-accent" /> partition leader ★
          </span>
          <span>
            <Swatch cls="border-accent" /> follower, in ISR
          </span>
          <span>
            <Swatch cls="border-dashed border-fg-faint" /> follower, out of ISR
          </span>
          <span>
            <Swatch cls="border-proof" /> __consumer_offsets partition of {GROUP}
          </span>
        </p>

        <div className="grid gap-[1em] lg:grid-cols-2">
          <Details L={L} state={state} sel={sel} />
          <EventLog log={state.log} onPreferred={() => setState(preferred(L, state))} onReset={() => setState(initial(L))} />
        </div>
      </div>
    </figure>
  );

  if (!expanded) return diagram;
  return (
    <>
      <div className="not-prose my-6 rounded-xl border border-dashed border-border-strong p-6 text-center text-sm text-fg-muted">
        The cluster map is open full screen.{" "}
        <button type="button" onClick={() => setExpanded(false)} className="font-semibold text-accent">
          Close it
        </button>
      </div>
      {createPortal(
        <div className="content-dark fixed inset-0 z-[100] overflow-auto bg-bg/95 p-3 backdrop-blur-sm sm:p-6">{diagram}</div>,
        document.body,
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */

function Lines({ edges, rects, dimmed }: { edges: Edge[]; rects: Record<string, Rect>; dimmed: (id: string) => boolean }) {
  // Several lines leaving or entering one card are spread along its edge,
  // ordered by where the other end is, so they don't cross at the card.
  const outs: Record<string, Edge[]> = {};
  const ins: Record<string, Edge[]> = {};
  for (const e of edges) {
    (outs[e.from] ??= []).push(e);
    (ins[e.to] ??= []).push(e);
  }
  const cx = (id: string) => (rects[id] ? rects[id].x + rects[id].w / 2 : 0);
  const spread = (r: Rect, list: Edge[], e: Edge, other: "from" | "to") => {
    const sorted = [...list].sort((a, b) => cx(a[other]) - cx(b[other]));
    const i = sorted.indexOf(e);
    return r.x + r.w * 0.12 + (r.w * 0.76 * (i + 1)) / (sorted.length + 1);
  };

  return (
    <svg aria-hidden className="pointer-events-none absolute top-0 left-0 overflow-visible" style={{ zIndex: 5, width: 1, height: 1 }}>
      <defs>
        {(Object.keys(EDGE) as EdgeKind[]).map((k) => (
          <marker key={k} id={`kc-arrow-${k}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill={EDGE[k].color} />
          </marker>
        ))}
      </defs>
      {edges.map((e, i) => {
        const a = rects[e.from];
        const b = rects[e.to];
        if (!a || !b) return null;
        const ax = spread(a, outs[e.from], e, "to");
        const bx = spread(b, ins[e.to], e, "from");
        let d: string;
        if (Math.abs(a.y - b.y) < 20) {
          // same tier: dip below both cards
          const y1 = a.y + a.h;
          const y2 = b.y + b.h;
          const dip = Math.max(y1, y2) + 26 + (i % 3) * 7;
          d = `M${ax},${y1} C${ax},${dip} ${bx},${dip} ${bx},${y2}`;
        } else if (a.y < b.y) {
          const y1 = a.y + a.h;
          const y2 = b.y;
          const m = (y1 + y2) / 2;
          d = `M${ax},${y1} C${ax},${m} ${bx},${m} ${bx},${y2}`;
        } else {
          const y1 = a.y;
          const y2 = b.y + b.h;
          const m = (y1 + y2) / 2;
          d = `M${ax},${y1} C${ax},${m} ${bx},${m} ${bx},${y2}`;
        }
        const s = EDGE[e.kind];
        const faded = dimmed(e.from) || dimmed(e.to);
        return (
          <path
            key={`${e.kind}-${e.from}-${e.to}`}
            d={d}
            fill="none"
            stroke={s.color}
            strokeWidth={s.width}
            strokeDasharray={s.dash}
            strokeLinecap="round"
            markerEnd={`url(#kc-arrow-${e.kind})`}
            opacity={faded ? 0.12 : 0.85}
          />
        );
      })}
    </svg>
  );
}

function Details({ L, state, sel }: { L: Layout; state: State; sel: Selection }) {
  if (!sel)
    return (
      <div className="rounded-xl border border-dashed border-border-strong p-[0.9em] text-[0.88em] text-fg-faint">
        Click a node to see every job it does, or a partition chip to see all its copies and the replication lines between them.
      </div>
    );
  const rows: string[] = [];
  let title = "";

  if (sel.type === "part") {
    const p = allParts(L).find((x) => x.key === sel.key)!;
    const leader = state.leaders[p.key];
    const isr = p.replicas.filter((r) => !state.down.includes(r) && !p.lag?.includes(r));
    title = p.key;
    if (p === L.offsets)
      rows.push(
        `A partition of the internal __consumer_offsets topic. Group "${GROUP}" hashes here (hash(group.id) % 50), so its committed offsets live in this partition — and whichever broker leads it is the group's coordinator.`,
      );
    else
      rows.push(
        `Partition ${p.key.split("-").pop()} of topic "${p.topic}". One ordered, append-only log, copied ${p.replicas.length} times (replication factor ${p.replicas.length}).`,
      );
    rows.push(`Replicas: ${p.replicas.map((r) => nameOf(L, r)).join(", ")}. The first one is the preferred leader.`);
    rows.push(
      leader && !state.down.includes(leader)
        ? `Leader: ${nameOf(L, leader)} — every Produce and Fetch for this partition goes to it. The grey lines are followers pulling from it.`
        : "Leader: none — the partition is OFFLINE. Writes and reads fail.",
    );
    rows.push(`ISR: ${isr.map((r) => nameOf(L, r)).join(", ") || "empty"}. Only these may become leader.`);
    if (p.lag?.length)
      rows.push(`${p.lag.map((r) => nameOf(L, r)).join(", ")}: still a replica, but fell behind — out of the ISR, so it is not eligible to lead.`);
  } else {
    const n = L.nodes.find((x) => x.id === sel.id)!;
    title = `${n.name} · ${n.host}`;
    if (state.down.includes(n.id)) rows.push("DOWN. Restart it to see it rejoin.");
    if (n.kind === "controller")
      rows.push(
        "Controller-only node. A voter in the KRaft quorum: it stores the metadata log (topics, partitions, leaders, ISR, brokers). It serves NO client traffic — it cannot be a bootstrap server, and never holds partition data.",
      );
    if (n.kind === "broker")
      rows.push(
        "Broker-only node. Stores partition replicas and serves Produce and Fetch. Not a quorum voter: it follows the metadata log and keeps a full copy of cluster metadata — which is why any broker can answer a client's Metadata request.",
      );
    if (n.kind === "combined")
      rows.push(
        "Combined node: a broker (stores partitions, serves clients) AND a controller voter (stores the metadata log). Fewer machines, but one crash removes a broker and a voter together.",
      );
    if (state.active === n.id)
      rows.push(
        "★ Active controller: the Raft leader of the quorum. The only node that writes metadata changes — e.g. electing a new partition leader when a broker dies. Brokers and standby controllers pull the metadata log from it (yellow lines).",
      );
    else if (votes(n.kind) && !state.down.includes(n.id))
      rows.push("Standby controller: replicates the metadata log; becomes active if the current active controller dies.");

    if (n.kind !== "controller") {
      const led = allParts(L).filter((p) => state.leaders[p.key] === n.id);
      const followed = allParts(L).filter((p) => p.replicas.includes(n.id) && state.leaders[p.key] !== n.id && !p.lag?.includes(n.id));
      const lagging = allParts(L).filter((p) => p.lag?.includes(n.id));
      if (led.length) rows.push(`Partition leader of: ${led.map((p) => p.key).join(", ")}.`);
      if (followed.length) rows.push(`Follower (in sync) of: ${followed.map((p) => p.key).join(", ")} — pulls from those leaders.`);
      if (lagging.length) rows.push(`Out-of-sync follower of: ${lagging.map((p) => p.key).join(", ")}.`);
      if (state.leaders[L.offsets.key] === n.id)
        rows.push(`Group coordinator for "${GROUP}" — not a separate election: it leads ${L.offsets.key}, the partition that group hashes to.`);
    }
    if (L.bootstrap.includes(n.id))
      rows.push("Bootstrap server: listed in the clients' bootstrap.servers. Only used for the first Metadata request — it has no special role inside the cluster.");
  }

  return (
    <div className="rounded-xl border border-accent bg-accent-soft/40 p-[0.9em]">
      <div className="font-mono text-[0.9em] font-bold text-accent">{title}</div>
      <ul className="m-0 mt-[0.5em] list-none space-y-[0.4em] p-0 text-[0.88em] leading-snug text-fg-muted">
        {rows.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
    </div>
  );
}

function EventLog({ log, onPreferred, onReset }: { log: string[][]; onPreferred: () => void; onReset: () => void }) {
  return (
    <div className="rounded-xl border border-border-base bg-bg">
      <div className="flex flex-wrap items-center justify-between gap-[0.5em] border-b border-border-base px-[0.8em] py-[0.45em]">
        <span className="font-mono text-[0.75em] font-semibold text-fg-faint uppercase">What just happened</span>
        <span className="flex gap-[0.35em]">
          <button type="button" onClick={onPreferred} className={`${BTN} border-border-strong text-fg-muted hover:text-fg`}>
            preferred leader election
          </button>
          <button type="button" onClick={onReset} className={`${BTN} border-border-strong text-fg-muted hover:text-fg`}>
            reset
          </button>
        </span>
      </div>
      <ol className="m-0 max-h-[18em] list-none space-y-[0.6em] overflow-y-auto p-[0.8em] text-[0.86em] leading-snug text-fg-muted">
        {log.length ? (
          log.map((group, i) => (
            <li
              key={log.length - i}
              className={`space-y-[0.2em] ${i === 0 ? "text-fg" : "opacity-55"} ${i > 0 ? "border-t border-border-base pt-[0.5em]" : ""}`}
            >
              {group.map((l, j) => (
                <p key={j} className={`m-0 ${j === 0 ? "font-semibold" : "pl-[1em]"}`}>
                  {j === 0 ? l : `→ ${l}`}
                </p>
              ))}
            </li>
          ))
        ) : (
          <li className="text-fg-faint">
            Nothing yet. Try killing Broker 2 — it leads a partition, leads the coordinator&apos;s partition, and is a bootstrap server.
          </li>
        )}
      </ol>
    </div>
  );
}

function Tier({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="relative">
      <h4 className="m-0 mb-[0.7em]">
        <span className="relative z-20 inline-block rounded bg-bg-raised px-[0.4em] py-[0.1em] font-mono text-[0.72em] font-semibold tracking-[0.07em] text-fg-faint uppercase">
          {label}
        </span>
      </h4>
      {children}
    </section>
  );
}

function Controls({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-[0.35em]">
      <span className="mr-[0.3em] w-[5.5em] font-mono text-[0.72em] font-semibold text-fg-faint uppercase">{label}</span>
      {children}
    </div>
  );
}

function ClientCard({
  anchor,
  name,
  sub,
  lines,
  bad,
}: {
  anchor: (el: HTMLElement | null) => void;
  name: string;
  sub: string;
  lines: string[];
  bad?: boolean;
}) {
  return (
    <div
      ref={anchor}
      className={`relative z-10 w-[19em] max-w-full rounded-xl border-2 p-[0.8em] shadow-sm ${
        bad ? "border-pitfall-border bg-pitfall-bg" : "border-accent/60 bg-bg"
      }`}
    >
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-mono text-[1em] font-bold text-fg">{name}</span>
        <span className="font-mono text-[0.75em] text-fg-faint">{sub}</span>
      </div>
      {lines.map((l) => (
        <div key={l} className={`mt-[0.3em] font-mono text-[0.76em] leading-snug ${bad ? "font-semibold text-pitfall" : "text-fg-muted"}`}>
          {l}
        </div>
      ))}
    </div>
  );
}

const BADGE = {
  muted: "border-border-strong text-fg-muted",
  insight: "border-insight-border bg-insight-bg text-insight",
  accent: "border-accent text-accent",
  proof: "border-proof-border bg-proof-bg text-proof",
  bad: "border-pitfall-border bg-pitfall-bg text-pitfall",
};

function Badge({ tone, children }: { tone: keyof typeof BADGE; children: ReactNode }) {
  return <span className={`rounded-md border px-[0.45em] py-[0.1em] font-mono text-[0.72em] font-semibold ${BADGE[tone]}`}>{children}</span>;
}

function Swatch({ cls }: { cls: string }) {
  return <span className={`inline-block size-[0.8em] rounded-sm border align-middle ${cls}`} />;
}
