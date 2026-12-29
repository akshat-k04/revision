"use client";

import { useState } from "react";

/* ------------------------------------------------------------------ *
 * <FdTableDemo> — what a file descriptor points at.
 *
 * Three columns: each process's descriptor table → open file descriptions
 * (with reference counts) → the kernel objects. Click a number to trace
 * its path. Buttons run fork / close / open / accept so the rules on the
 * page become visible: lowest free number, sharing after fork, and close
 * releasing the number but not the socket until the last reference goes.
 * ------------------------------------------------------------------ */

interface Desc {
  id: number;
  kind: string; // "terminal", "socket", "file"
  flags: string;
  object: string;
}
interface Proc {
  name: string;
  fds: Record<number, number>; // fd number → description id
}
interface State {
  procs: Proc[];
  descs: Desc[];
  nextDesc: number;
  nextPort: number;
  closed: string[]; // objects that lost their last reference
  log: string;
}

const INITIAL: State = {
  procs: [{ name: "server (pid 100)", fds: { 0: 1, 1: 1, 2: 1, 3: 2, 4: 3, 5: 4 } }],
  descs: [
    { id: 1, kind: "terminal", flags: "read/write", object: "the terminal device" },
    { id: 2, kind: "socket", flags: "non-blocking", object: "listening socket 0.0.0.0:8080" },
    { id: 3, kind: "socket", flags: "read/write", object: "connected socket 10.0.0.7:51544 ↔ :8080" },
    { id: 4, kind: "file", flags: "append, offset 4096", object: "app.log on disk" },
  ],
  nextDesc: 5,
  nextPort: 51600,
  closed: [],
  log: "The process holds only the numbers on the left. Click one to follow it into the kernel.",
};

const ROW = 40;
const TOP = 34;
const BTN = "rounded-md border px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors disabled:opacity-40";

const lowestFree = (fds: Record<number, number>) => {
  let n = 0;
  while (n in fds) n++;
  return n;
};

const refCount = (s: State, id: number) =>
  s.procs.reduce((acc, p) => acc + Object.values(p.fds).filter((d) => d === id).length, 0);

/** Remove descriptions nobody references; report the objects that just closed. */
function collect(s: State): State {
  const gone = s.descs.filter((d) => refCount(s, d.id) === 0);
  if (!gone.length) return s;
  return {
    ...s,
    descs: s.descs.filter((d) => refCount(s, d.id) > 0),
    closed: [...s.closed, ...gone.map((d) => d.object)],
  };
}

export function FdTableDemo() {
  const [s, setS] = useState<State>(INITIAL);
  const [sel, setSel] = useState<{ proc: number; fd: number } | null>(null);

  const parent = s.procs[0];
  const child = s.procs[1];

  const doFork = () => {
    setS({
      ...s,
      procs: [parent, { name: "child (pid 101)", fds: { ...parent.fds } }],
      log: "fork() copied the table. Both processes' numbers now point at the same descriptions — every reference count went up.",
    });
    setSel(null);
  };

  const doClose = (pi: number, fd: number) => {
    const p = s.procs[pi];
    if (!(fd in p.fds)) return;
    const id = p.fds[fd];
    const fds = { ...p.fds };
    delete fds[fd];
    const procs = s.procs.map((q, i) => (i === pi ? { ...q, fds } : q));
    const next = collect({ ...s, procs });
    const desc = s.descs.find((d) => d.id === id)!;
    const left = refCount(next, id);
    next.log =
      left > 0
        ? `close(${fd}) in ${p.name.split(" ")[0]} freed the number ${fd} only. ${left} other reference${left > 1 ? "s" : ""} remain, so the ${desc.kind} stays open — no FIN is sent.`
        : desc.kind === "socket"
          ? `close(${fd}) dropped the last reference. Now the socket itself closes and TCP sends its FIN.`
          : `close(${fd}) dropped the last reference; the ${desc.kind} is released.`;
    setS(next);
    setSel(null);
  };

  const doOpen = () => {
    const fd = lowestFree(parent.fds);
    const d: Desc = { id: s.nextDesc, kind: "file", flags: "read, offset 0", object: "data.csv on disk" };
    setS({
      ...s,
      procs: s.procs.map((q, i) => (i === 0 ? { ...q, fds: { ...q.fds, [fd]: d.id } } : q)),
      descs: [...s.descs, d],
      nextDesc: s.nextDesc + 1,
      log: `open() got ${fd} — the lowest free number${fd < 6 ? ", reusing one that was just closed" : ""}.`,
    });
    setSel({ proc: 0, fd });
  };

  const doAccept = () => {
    const fd = lowestFree(parent.fds);
    const d: Desc = {
      id: s.nextDesc,
      kind: "socket",
      flags: "read/write",
      object: `connected socket 10.0.0.9:${s.nextPort} ↔ :8080`,
    };
    setS({
      ...s,
      procs: s.procs.map((q, i) => (i === 0 ? { ...q, fds: { ...q.fds, [fd]: d.id } } : q)),
      descs: [...s.descs, d],
      nextDesc: s.nextDesc + 1,
      nextPort: s.nextPort + 1,
      log: `accept() created a new connected socket and gave it number ${fd}. The listening socket (3) is unchanged.`,
    });
    setSel({ proc: 0, fd });
  };

  const reset = () => {
    setS(INITIAL);
    setSel(null);
  };

  // ---- layout -------------------------------------------------------
  type Slot = { proc: number; fd: number; y: number };
  const slots: Slot[] = [];
  const headers: { name: string; y: number }[] = [];
  let y = TOP;
  s.procs.forEach((p, pi) => {
    headers.push({ name: p.name, y });
    y += 22;
    Object.keys(p.fds)
      .map(Number)
      .sort((a, b) => a - b)
      .forEach((fd) => {
        slots.push({ proc: pi, fd, y });
        y += ROW;
      });
    y += 10;
  });
  const descY: Record<number, number> = {};
  s.descs.forEach((d, i) => (descY[d.id] = TOP + 22 + i * ROW));
  const height = Math.max(y, TOP + 22 + s.descs.length * ROW) + 6;

  const selDesc = sel ? s.procs[sel.proc]?.fds[sel.fd] : undefined;
  const STD = ["stdin", "stdout", "stderr"];

  // columns (viewBox units)
  const L = { x: 8, w: 150 };
  const M = { x: 250, w: 236 };
  const R = { x: 548, w: 262 };

  return (
    <figure className="not-prose my-6 overflow-hidden rounded-xl border border-border-base bg-bg-raised text-[14px]">
      <figcaption className="flex flex-wrap items-center justify-between gap-2 border-b border-border-base px-4 py-2">
        <span className="font-mono text-[11px] font-semibold tracking-[0.06em] text-fg-muted uppercase">
          File descriptors · three levels
        </span>
        <span className="flex flex-wrap gap-1.5">
          <button type="button" onClick={doFork} disabled={!!child} className={`${BTN} border-accent bg-accent-soft text-accent`}>
            fork()
          </button>
          <button type="button" onClick={doAccept} className={`${BTN} border-border-strong text-fg-muted hover:text-fg`}>
            accept()
          </button>
          <button type="button" onClick={doOpen} className={`${BTN} border-border-strong text-fg-muted hover:text-fg`}>
            open(&quot;data.csv&quot;)
          </button>
          <button type="button" onClick={reset} className={`${BTN} border-border-strong text-fg-muted hover:text-fg`}>
            reset
          </button>
        </span>
      </figcaption>

      <div className="space-y-3 p-4">
        <div className="overflow-x-auto">
          <svg viewBox={`0 0 818 ${height}`} className="block w-full min-w-[40rem]" role="img" aria-label="Descriptor tables pointing to open file descriptions pointing to kernel objects">
            {/* column titles */}
            {[
              { x: L.x, t: "PROCESS · descriptor table" },
              { x: M.x, t: "KERNEL · open file descriptions" },
              { x: R.x, t: "KERNEL · the objects" },
            ].map((c) => (
              <text key={c.t} x={c.x} y={14} fontSize={10.5} fontFamily="ui-monospace, monospace" fontWeight={600} fill="var(--fg-faint)">
                {c.t}
              </text>
            ))}
            <line x1={205} y1={4} x2={205} y2={height - 4} stroke="var(--border-base)" strokeDasharray="4 4" />
            <text x={209} y={28} fontSize={9.5} fontFamily="ui-monospace, monospace" fill="var(--fg-faint)">
              user | kernel
            </text>

            {/* links: fd → description */}
            {slots.map((sl) => {
              const d = s.procs[sl.proc].fds[sl.fd];
              const y2 = descY[d] + 15;
              const y1 = sl.y + 15;
              const hot = selDesc === d;
              return (
                <path
                  key={`l-${sl.proc}-${sl.fd}`}
                  d={`M ${L.x + L.w} ${y1} C ${L.x + L.w + 50} ${y1}, ${M.x - 50} ${y2}, ${M.x} ${y2}`}
                  fill="none"
                  stroke={hot ? "var(--accent)" : "var(--border-strong)"}
                  strokeWidth={hot ? 2.2 : 1.2}
                />
              );
            })}

            {/* process headers + fd slots */}
            {headers.map((h) => (
              <text key={h.name} x={L.x} y={h.y + 13} fontSize={11} fontWeight={600} fill="var(--fg)">
                {h.name}
              </text>
            ))}
            {slots.map((sl) => {
              const isSel = sel?.proc === sl.proc && sel?.fd === sl.fd;
              const hot = selDesc === s.procs[sl.proc].fds[sl.fd];
              return (
                <g key={`s-${sl.proc}-${sl.fd}`} onClick={() => setSel(isSel ? null : { proc: sl.proc, fd: sl.fd })} className="cursor-pointer">
                  <rect
                    x={L.x}
                    y={sl.y}
                    width={L.w}
                    height={30}
                    rx={6}
                    fill={hot ? "var(--accent-soft)" : "var(--bg)"}
                    stroke={hot ? "var(--accent)" : "var(--border-strong)"}
                  />
                  <text x={L.x + 12} y={sl.y + 20} fontSize={14} fontWeight={700} fontFamily="ui-monospace, monospace" fill={hot ? "var(--accent)" : "var(--fg)"}>
                    {sl.fd}
                  </text>
                  <text x={L.x + 38} y={sl.y + 19} fontSize={11} fill="var(--fg-muted)">
                    {sl.fd < 3 ? STD[sl.fd] : ""}
                  </text>
                  {/* close button */}
                  <g
                    onClick={(e) => {
                      e.stopPropagation();
                      doClose(sl.proc, sl.fd);
                    }}
                  >
                    <rect x={L.x + L.w - 50} y={sl.y + 6} width={42} height={18} rx={4} fill="var(--pitfall-bg)" stroke="var(--pitfall-border)" />
                    <text x={L.x + L.w - 29} y={sl.y + 19} fontSize={10} textAnchor="middle" fontFamily="ui-monospace, monospace" fill="var(--pitfall)">
                      close
                    </text>
                  </g>
                </g>
              );
            })}

            {/* descriptions → objects */}
            {s.descs.map((d) => {
              const dy = descY[d.id];
              const hot = selDesc === d.id;
              const refs = refCount(s, d.id);
              return (
                <g key={`d-${d.id}`}>
                  <line x1={M.x + M.w} y1={dy + 15} x2={R.x} y2={dy + 15} stroke={hot ? "var(--accent)" : "var(--border-strong)"} strokeWidth={hot ? 2.2 : 1.2} />
                  <rect x={M.x} y={dy} width={M.w} height={30} rx={6} fill={hot ? "var(--accent-soft)" : "var(--bg)"} stroke={hot ? "var(--accent)" : "var(--border-strong)"} />
                  <text x={M.x + 10} y={dy + 19} fontSize={11.5} fontWeight={600} fill="var(--fg)">
                    {d.kind}
                  </text>
                  <text x={M.x + 70} y={dy + 19} fontSize={10.5} fill="var(--fg-muted)">
                    {d.flags}
                  </text>
                  <rect x={M.x + M.w - 34} y={dy + 6} width={28} height={18} rx={9} fill={refs > 1 ? "var(--insight-bg)" : "var(--bg-sunken)"} stroke={refs > 1 ? "var(--insight-border)" : "var(--border-base)"} />
                  <text x={M.x + M.w - 20} y={dy + 19} fontSize={10.5} textAnchor="middle" fontFamily="ui-monospace, monospace" fontWeight={700} fill={refs > 1 ? "var(--insight)" : "var(--fg-muted)"}>
                    ×{refs}
                  </text>

                  <rect x={R.x} y={dy} width={R.w} height={30} rx={6} fill={hot ? "var(--accent-soft)" : "var(--bg-sunken)"} stroke={hot ? "var(--accent)" : "var(--border-base)"} />
                  <text x={R.x + 10} y={dy + 19} fontSize={11} fill="var(--fg)">
                    {d.object}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] text-fg-faint">
          <span>
            <span className="rounded bg-insight-bg px-1 text-insight ring-1 ring-insight-border">×2</span> = reference count (how many
            numbers point here)
          </span>
          <span>click a number to trace it · close drops one reference</span>
        </div>

        <p className="m-0 text-[13.5px] leading-relaxed text-fg-muted">{s.log}</p>

        {s.closed.length > 0 && (
          <div className="rounded-md border border-border-base bg-bg-sunken px-3 py-2 font-mono text-[11.5px] text-fg-muted">
            <span className="font-semibold text-fg-faint uppercase">released: </span>
            {s.closed.join(" · ")}
          </div>
        )}
      </div>
    </figure>
  );
}
