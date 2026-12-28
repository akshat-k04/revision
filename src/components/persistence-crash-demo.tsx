"use client";

import { useEffect, useState } from "react";

/* ------------------------------------------------------------------ *
 * <PersistenceCrashDemo> — pick a persistence mode, let writes stream
 * in, then crash, and see which writes survive the restart.
 *
 * Two kinds of crash, because they differ: if only the Redis process
 * dies, anything already handed to the OS still reaches the disk; if
 * the machine loses power, only what was flushed (fsync'd) survives.
 * Time is simulated: one tick = one second, two writes per second.
 * Snapshots every 10 s; the OS flushes on its own every 30 s.
 * ------------------------------------------------------------------ */

type Mode = "none" | "snapshot" | "aof-always" | "aof-everysec" | "aof-os" | "hybrid";
type CrashKind = "process" | "power";

const MODES: { id: Mode; label: string; restart: string; cost: string }[] = [
  { id: "none", label: "no persistence", restart: "instant — and empty", cost: "none" },
  { id: "snapshot", label: "snapshots every 10 s", restart: "fast: load one compact file", cost: "a fork per snapshot; memory headroom" },
  { id: "aof-always", label: "log · flush every write", restart: "slow: replay every logged write", cost: "every write waits for the disk" },
  { id: "aof-everysec", label: "log · flush every second", restart: "slow: replay every logged write", cost: "one background flush a second" },
  { id: "aof-os", label: "log · OS decides when", restart: "slow: replay every logged write", cost: "cheapest log" },
  { id: "hybrid", label: "hybrid (snapshot + log)", restart: "fast: load snapshot part, replay a short tail", cost: "as flush-every-second" },
];

const SNAP_EVERY = 10;
const OS_FLUSH_EVERY = 30;
const PER_TICK = 2;
const BTN = "rounded-md border px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors";

interface Write {
  id: number;
  t: number;
}

/** Does this write survive a crash of this kind at time `now`? */
function survives(w: Write, mode: Mode, kind: CrashKind, now: number): boolean {
  switch (mode) {
    case "none":
      return false;
    case "snapshot":
      return w.t < Math.floor(now / SNAP_EVERY) * SNAP_EVERY;
    case "aof-always":
      return true;
    case "aof-everysec":
    case "hybrid":
      return kind === "process" || w.t < now; // the current second isn't flushed yet
    case "aof-os":
      return kind === "process" || w.t < Math.floor(now / OS_FLUSH_EVERY) * OS_FLUSH_EVERY;
  }
}

export function PersistenceCrashDemo() {
  const [mode, setMode] = useState<Mode>("snapshot");
  const [kind, setKind] = useState<CrashKind>("power");
  const [now, setNow] = useState(0);
  const [running, setRunning] = useState(false);
  const [crashed, setCrashed] = useState(false);

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setNow((t) => t + 1), 450);
    return () => clearInterval(id);
  }, [running]);

  const writes: Write[] = Array.from({ length: (now + 1) * PER_TICK }, (_, i) => ({ id: i + 1, t: Math.floor(i / PER_TICK) }));
  const shown = writes.slice(-48);
  const lost = writes.filter((w) => !survives(w, mode, kind, now));
  const m = MODES.find((x) => x.id === mode)!;

  const reset = () => {
    setNow(0);
    setRunning(false);
    setCrashed(false);
  };
  const crash = () => {
    setRunning(false);
    setCrashed(true);
  };

  const marker =
    mode === "snapshot"
      ? `last snapshot at t=${Math.floor(now / SNAP_EVERY) * SNAP_EVERY}s`
      : mode === "aof-everysec" || mode === "hybrid"
        ? `last flush to disk at t=${now}s (start of this second)`
        : mode === "aof-os"
          ? `last OS flush at t=${Math.floor(now / OS_FLUSH_EVERY) * OS_FLUSH_EVERY}s`
          : mode === "aof-always"
            ? "every write flushed before its reply"
            : "nothing is ever written to disk";

  return (
    <figure className="not-prose my-6 overflow-hidden rounded-xl border border-border-base bg-bg-raised text-[14px]">
      <figcaption className="flex flex-wrap items-center justify-between gap-2 border-b border-border-base px-4 py-2">
        <span className="font-mono text-[11px] font-semibold tracking-[0.06em] text-fg-muted uppercase">
          Crash test · t = {now}s · {writes.length} acknowledged writes
        </span>
        <button type="button" onClick={reset} className={`${BTN} border-border-strong text-fg-muted hover:text-fg`}>
          reset
        </button>
      </figcaption>

      <div className="space-y-4 p-4">
        <div className="flex flex-wrap gap-1">
          {MODES.map((x) => (
            <button
              type="button"
              key={x.id}
              onClick={() => setMode(x.id)}
              className={`${BTN} ${mode === x.id ? "border-accent bg-accent text-accent-fg" : "border-border-strong text-fg-muted hover:text-fg"}`}
            >
              {x.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[10.5px] font-semibold text-fg-faint uppercase">Crash type</span>
          {(["process", "power"] as const).map((k) => (
            <button
              type="button"
              key={k}
              onClick={() => setKind(k)}
              className={`${BTN} ${kind === k ? "border-pitfall-border bg-pitfall-bg text-pitfall" : "border-border-strong text-fg-muted hover:text-fg"}`}
            >
              {k === "process" ? "Redis process killed" : "machine loses power"}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!crashed && (
            <>
              <button type="button" onClick={() => setRunning(!running)} className={`${BTN} border-proof-border text-proof hover:bg-proof-bg`}>
                {running ? "❚❚ pause" : "▶ run"}
              </button>
              <button type="button" onClick={() => setNow(now + 1)} className={`${BTN} border-border-strong text-fg`}>
                +1 s
              </button>
              <button type="button" onClick={crash} className={`${BTN} border-pitfall-border text-pitfall hover:bg-pitfall-bg`}>
                💥 crash now
              </button>
            </>
          )}
          <span className="font-mono text-[11.5px] text-insight">{marker}</span>
        </div>

        <div>
          <div className="mb-1.5 font-mono text-[10.5px] font-semibold text-fg-faint uppercase">
            {crashed ? "after restart" : "writes so far"} {writes.length > shown.length && `(last ${shown.length})`}
          </div>
          <div className="flex flex-wrap gap-1">
            {shown.map((w) => {
              const ok = survives(w, mode, kind, now);
              const cls = crashed
                ? ok
                  ? "border-proof-border bg-proof-bg text-proof"
                  : "border-pitfall-border bg-pitfall-bg text-pitfall line-through"
                : ok
                  ? "border-proof-border text-proof"
                  : "border-border-strong text-fg-muted";
              return (
                <span key={w.id} title={`written at t=${w.t}s`} className={`rounded border px-1.5 py-0.5 font-mono text-[11px] ${cls}`}>
                  w{w.id}
                </span>
              );
            })}
          </div>
          {!crashed && (
            <p className="mt-1.5 mb-0 font-mono text-[10.5px] text-fg-faint">
              <span className="text-proof">green</span> = would survive this crash type right now · grey = would be lost
            </p>
          )}
        </div>

        {crashed && (
          <div
            className={`rounded-md border px-3 py-2 text-[13.5px] ${
              lost.length ? "border-pitfall-border bg-pitfall-bg text-fg" : "border-proof-border bg-proof-bg text-fg"
            }`}
          >
            <b className={lost.length ? "text-pitfall" : "text-proof"}>
              {lost.length ? `Lost ${lost.length} of ${writes.length} acknowledged writes.` : `Lost nothing — all ${writes.length} writes survived.`}
            </b>{" "}
            {kind === "process" && mode.startsWith("aof")
              ? "Only the Redis process died: writes it had already handed to the OS were still flushed to disk by the OS."
              : kind === "process" && mode === "hybrid"
                ? "Only the Redis process died: the OS still flushed what Redis had handed it."
                : ""}
          </div>
        )}

        <dl className="m-0 grid gap-x-3 gap-y-1 text-[13px] sm:grid-cols-[6rem_1fr]">
          <dt className="font-mono text-[10.5px] font-semibold text-fg-faint uppercase">Restart</dt>
          <dd className="m-0 text-fg-muted">{m.restart}</dd>
          <dt className="font-mono text-[10.5px] font-semibold text-fg-faint uppercase">Ongoing cost</dt>
          <dd className="m-0 text-fg-muted">{m.cost}</dd>
        </dl>
      </div>
    </figure>
  );
}
