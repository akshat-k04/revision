"use client";

import { useState } from "react";

/* ------------------------------------------------------------------ *
 * <SchedulerDemo> — the textbook CPU-scheduling algorithms on one core.
 *
 * Edit the processes, pick an algorithm, read the Gantt chart and the
 * per-process times. Time is in abstract units.
 * ------------------------------------------------------------------ */

export type SchedAlgo = "FCFS" | "SJF" | "SRTF" | "PRIO" | "PRIO-P" | "RR";

export interface Proc {
  name: string;
  arrival: number;
  burst: number;
  priority: number;
}

export interface Slice {
  name: string | null; // null = idle
  start: number;
  end: number;
}

export interface ProcResult extends Proc {
  completion: number;
  turnaround: number;
  waiting: number;
  response: number;
}

export interface SchedResult {
  slices: Slice[];
  results: ProcResult[];
  switches: number;
}

/** Tie-break: earlier arrival, then name. */
function byArrivalName(a: Proc, b: Proc) {
  return a.arrival - b.arrival || a.name.localeCompare(b.name);
}

export function schedule(algo: SchedAlgo, procs: Proc[], quantum = 2): SchedResult {
  const ps = [...procs].sort(byArrivalName);
  const remaining = new Map(ps.map((p) => [p.name, p.burst]));
  const firstRun = new Map<string, number>();
  const completion = new Map<string, number>();
  const slices: Slice[] = [];
  const push = (name: string | null, start: number, end: number) => {
    if (end <= start) return;
    const last = slices[slices.length - 1];
    if (last && last.name === name && last.end === start) last.end = end;
    else slices.push({ name, start, end });
    if (name !== null && !firstRun.has(name)) firstRun.set(name, start);
  };
  const n = ps.length;
  let t = 0;
  const arrived = (time: number) => ps.filter((p) => p.arrival <= time && (remaining.get(p.name) ?? 0) > 0);

  if (algo === "RR") {
    const queue: Proc[] = [];
    let next = 0; // index into ps of the next arrival to enqueue
    const admit = (time: number) => {
      while (next < n && ps[next].arrival <= time) queue.push(ps[next++]);
    };
    admit(t);
    while (completion.size < n) {
      if (queue.length === 0) {
        const at = ps[next].arrival;
        push(null, t, at);
        t = at;
        admit(t);
        continue;
      }
      const p = queue.shift()!;
      const run = Math.min(quantum, remaining.get(p.name)!);
      push(p.name, t, t + run);
      t += run;
      remaining.set(p.name, remaining.get(p.name)! - run);
      admit(t); // arrivals during the slice join before the preempted process
      if (remaining.get(p.name)! > 0) queue.push(p);
      else completion.set(p.name, t);
    }
  } else if (algo === "FCFS" || algo === "SJF" || algo === "PRIO") {
    while (completion.size < n) {
      const ready = arrived(t);
      if (ready.length === 0) {
        const at = Math.min(...ps.filter((p) => !completion.has(p.name)).map((p) => p.arrival));
        push(null, t, at);
        t = at;
        continue;
      }
      const key = (p: Proc) => (algo === "FCFS" ? p.arrival : algo === "SJF" ? p.burst : p.priority);
      ready.sort((a, b) => key(a) - key(b) || byArrivalName(a, b));
      const p = ready[0];
      push(p.name, t, t + p.burst);
      t += p.burst;
      remaining.set(p.name, 0);
      completion.set(p.name, t);
    }
  } else {
    // preemptive: SRTF or PRIO-P, one time unit at a time
    while (completion.size < n) {
      const ready = arrived(t);
      if (ready.length === 0) {
        const at = Math.min(...ps.filter((p) => !completion.has(p.name)).map((p) => p.arrival));
        push(null, t, at);
        t = at;
        continue;
      }
      const key = (p: Proc) => (algo === "SRTF" ? remaining.get(p.name)! : p.priority);
      ready.sort((a, b) => key(a) - key(b) || byArrivalName(a, b));
      const p = ready[0];
      push(p.name, t, t + 1);
      t += 1;
      remaining.set(p.name, remaining.get(p.name)! - 1);
      if (remaining.get(p.name) === 0) completion.set(p.name, t);
    }
  }

  const results = procs.map((p) => {
    const c = completion.get(p.name)!;
    return {
      ...p,
      completion: c,
      turnaround: c - p.arrival,
      waiting: c - p.arrival - p.burst,
      response: firstRun.get(p.name)! - p.arrival,
    };
  });
  const running = slices.filter((s) => s.name !== null);
  let switches = 0;
  for (let i = 1; i < running.length; i++) if (running[i].name !== running[i - 1].name) switches++;
  return { slices, results, switches };
}

const DEFAULT: Proc[] = [
  { name: "P1", arrival: 0, burst: 8, priority: 3 },
  { name: "P2", arrival: 1, burst: 4, priority: 1 },
  { name: "P3", arrival: 2, burst: 9, priority: 4 },
  { name: "P4", arrival: 3, burst: 5, priority: 2 },
];

const ALGOS: { id: SchedAlgo; label: string; note: string }[] = [
  { id: "FCFS", label: "FCFS", note: "First come, first served. Non-preemptive. One long job makes everyone behind it wait (convoy effect)." },
  { id: "SJF", label: "SJF", note: "Shortest job first, non-preemptive: when the CPU frees up, run the shortest ready burst. Minimises average waiting time — but needs burst lengths in advance, and long jobs can starve." },
  { id: "SRTF", label: "SRTF", note: "Shortest remaining time first (preemptive SJF): a newly arrived shorter job takes the CPU at once." },
  { id: "PRIO", label: "Priority", note: "Non-preemptive priority (lower number = higher priority). Low-priority jobs can starve; aging raises their priority over time." },
  { id: "PRIO-P", label: "Priority (preemptive)", note: "A higher-priority arrival preempts the running job." },
  { id: "RR", label: "Round robin", note: "Each job runs at most one quantum, then goes to the back of the queue (arrivals during a slice queue ahead of it). Good response time; too small a quantum means constant context switches." },
];

const COLORS = ["#4f7cff", "#e0703c", "#3aa676", "#b45ad6", "#d4a72c", "#d1495b"];
const BTN = "rounded-md border px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors";
const on = "border-accent bg-accent-soft text-accent";
const off = "border-border-strong text-fg-muted hover:text-fg";
const NUM = "w-14 rounded border border-border-strong bg-bg px-1.5 py-0.5 font-mono text-[12px] text-fg outline-none focus:border-accent";

export function SchedulerDemo() {
  const [procs, setProcs] = useState<Proc[]>(DEFAULT);
  const [algo, setAlgo] = useState<SchedAlgo>("FCFS");
  const [quantum, setQuantum] = useState(2);

  const valid =
    procs.length > 0 &&
    procs.every((p) => Number.isInteger(p.arrival) && p.arrival >= 0 && p.arrival <= 50 && Number.isInteger(p.burst) && p.burst >= 1 && p.burst <= 30 && Number.isInteger(p.priority)) &&
    quantum >= 1 &&
    quantum <= 20;
  const res = valid ? schedule(algo, procs, quantum) : null;
  const total = res ? res.slices[res.slices.length - 1].end : 0;
  const colorOf = (name: string) => COLORS[procs.findIndex((p) => p.name === name) % COLORS.length];
  const avg = (k: "turnaround" | "waiting" | "response") =>
    res ? (res.results.reduce((s, r) => s + r[k], 0) / res.results.length).toFixed(2) : "";

  const update = (i: number, k: keyof Proc, v: string) =>
    setProcs((cur) => cur.map((p, j) => (j === i ? { ...p, [k]: k === "name" ? v : Number(v) } : p)));
  const addRow = () =>
    setProcs((cur) => {
      if (cur.length >= 6) return cur;
      let k = cur.length + 1;
      while (cur.some((p) => p.name === `P${k}`)) k++;
      return [...cur, { name: `P${k}`, arrival: cur.length ? Math.max(...cur.map((p) => p.arrival)) + 1 : 0, burst: 3, priority: 3 }];
    });

  return (
    <figure className="not-prose my-6 overflow-hidden rounded-xl border border-border-base bg-bg-raised text-[14px]">
      <figcaption className="border-b border-border-base px-4 py-2 font-mono text-[11px] font-semibold tracking-[0.06em] text-fg-muted uppercase">
        CPU scheduling · one core, your processes
      </figcaption>

      <div className="space-y-4 p-4">
        <div className="overflow-x-auto rounded-lg border border-border-base">
          <table className="w-full border-collapse font-mono text-[12px]">
            <thead>
              <tr className="bg-bg-sunken text-left text-[10.5px] text-fg-faint uppercase">
                <th className="px-2 py-1.5 font-semibold">process</th>
                <th className="px-2 py-1.5 font-semibold">arrival</th>
                <th className="px-2 py-1.5 font-semibold">burst</th>
                <th className="px-2 py-1.5 font-semibold">priority</th>
                <th className="px-2 py-1.5" />
              </tr>
            </thead>
            <tbody>
              {procs.map((p, i) => (
                <tr key={i} className="border-t border-border-base">
                  <td className="px-2 py-1">
                    <span className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm align-middle" style={{ background: COLORS[i % COLORS.length] }} />
                    <span className="text-fg">{p.name}</span>
                  </td>
                  {(["arrival", "burst", "priority"] as const).map((k) => (
                    <td key={k} className="px-2 py-1">
                      <input type="number" aria-label={`${p.name} ${k}`} value={p[k]} onChange={(e) => update(i, k, e.target.value)} className={NUM} />
                    </td>
                  ))}
                  <td className="px-2 py-1 text-right">
                    <button
                      type="button"
                      onClick={() => setProcs((cur) => cur.filter((_, j) => j !== i))}
                      disabled={procs.length <= 1}
                      className="font-mono text-[11px] text-fg-faint hover:text-pitfall disabled:opacity-30"
                    >
                      remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={addRow} disabled={procs.length >= 6} className={`${BTN} ${off} disabled:opacity-40`}>
            + process
          </button>
          <button type="button" onClick={() => setProcs(DEFAULT)} className={`${BTN} ${off}`}>
            reset
          </button>
          <span className="mx-1 h-4 w-px bg-border-base" />
          {ALGOS.map((a) => (
            <button key={a.id} type="button" onClick={() => setAlgo(a.id)} className={`${BTN} ${algo === a.id ? on : off}`}>
              {a.label}
            </button>
          ))}
          {algo === "RR" && (
            <label className="flex items-center gap-1.5 font-mono text-[11px] text-fg-faint uppercase">
              quantum
              <input type="number" value={quantum} min={1} onChange={(e) => setQuantum(Number(e.target.value))} className={NUM} />
            </label>
          )}
        </div>

        <p className="m-0 text-[13px] leading-relaxed text-fg-muted">{ALGOS.find((a) => a.id === algo)!.note}</p>

        {!res ? (
          <p className="m-0 text-[13px] text-pitfall">Arrival 0–50, burst 1–30, whole numbers; quantum 1–20.</p>
        ) : (
          <>
            <div className="overflow-x-auto pb-1">
              <div className="min-w-[480px] px-3">
                <div className="flex h-9 overflow-hidden rounded-md border border-border-base">
                  {res.slices.map((s, i) => (
                    <div
                      key={i}
                      title={`${s.name ?? "idle"} ${s.start}–${s.end}`}
                      className={`flex items-center justify-center border-r border-bg-raised font-mono text-[11px] font-semibold last:border-r-0 ${
                        s.name ? "text-white" : "bg-bg-sunken text-fg-faint"
                      }`}
                      style={{ width: `${((s.end - s.start) / total) * 100}%`, background: s.name ? colorOf(s.name) : undefined }}
                    >
                      {s.end - s.start >= total / 40 ? (s.name ?? "idle") : ""}
                    </div>
                  ))}
                </div>
                <div className="relative h-4 font-mono text-[10px] text-fg-faint">
                  {[0, ...res.slices.map((s) => s.end)].map((tk, i) => (
                    <span key={i} className="absolute -translate-x-1/2" style={{ left: `${(tk / total) * 100}%` }}>
                      {tk}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <div className="overflow-x-auto rounded-lg border border-border-base">
              <table className="w-full border-collapse font-mono text-[12px]">
                <thead>
                  <tr className="bg-bg-sunken text-left text-[10.5px] text-fg-faint uppercase">
                    <th className="px-2 py-1.5 font-semibold">process</th>
                    <th className="px-2 py-1.5 font-semibold">completion</th>
                    <th className="px-2 py-1.5 font-semibold">turnaround</th>
                    <th className="px-2 py-1.5 font-semibold">waiting</th>
                    <th className="px-2 py-1.5 font-semibold">response</th>
                  </tr>
                </thead>
                <tbody>
                  {res.results.map((r) => (
                    <tr key={r.name} className="border-t border-border-base text-fg-muted">
                      <td className="px-2 py-1 text-fg">{r.name}</td>
                      <td className="px-2 py-1">{r.completion}</td>
                      <td className="px-2 py-1">{r.turnaround}</td>
                      <td className="px-2 py-1">{r.waiting}</td>
                      <td className="px-2 py-1">{r.response}</td>
                    </tr>
                  ))}
                  <tr className="border-t border-border-strong bg-bg-sunken font-semibold text-fg">
                    <td className="px-2 py-1">average</td>
                    <td className="px-2 py-1" />
                    <td className="px-2 py-1">{avg("turnaround")}</td>
                    <td className="px-2 py-1">{avg("waiting")}</td>
                    <td className="px-2 py-1">{avg("response")}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <p className="m-0 text-[12.5px] leading-relaxed text-fg-faint">
              Context switches (one process giving the CPU to another): <b className="text-fg">{res.switches}</b>. Turnaround =
              completion − arrival; waiting = turnaround − burst; response = first run − arrival. Ties go to the earlier arrival,
              then the lower name.
            </p>
          </>
        )}
      </div>
    </figure>
  );
}
