"use client";

import { useState } from "react";

/* ------------------------------------------------------------------ *
 * <VisibilityLab> — how a snapshot decides which row version you see.
 *
 * One row, four transactions that touch it over time. Pick "now" and
 * when the reader's snapshot was taken; see the snapshot itself
 * (Postgres xmin/xmax/xip, InnoDB read view), the commit log, every
 * version, and the visibility rule applied to each.
 * ------------------------------------------------------------------ */

type Status = "not started" | "in progress" | "committed" | "aborted";
type Xact = { xid: number; begin: number; write: number; value: number; end?: { t: number; status: "committed" | "aborted" } };

const XACTS: Xact[] = [
  { xid: 100, begin: 0, write: 0, value: 500, end: { t: 0, status: "committed" } },
  { xid: 101, begin: 1, write: 1, value: 600, end: { t: 3, status: "committed" } },
  { xid: 102, begin: 2, write: 4, value: 700, end: { t: 5, status: "aborted" } },
  { xid: 103, begin: 6, write: 6, value: 800 },
];
const EVENTS = [
  "xid 100 inserts the row (₹500) and commits.",
  "xid 101 begins and updates the row to ₹600.",
  "xid 102 begins (it hasn't touched the row yet).",
  "xid 101 commits.",
  "xid 102 updates the row to ₹700.",
  "xid 102 rolls back.",
  "xid 103 begins and updates the row to ₹800 — still running.",
];
const MAX_T = EVENTS.length - 1;

const status = (x: Xact, t: number): Status => (x.begin > t ? "not started" : x.end && x.end.t <= t ? x.end.status : "in progress");
const byXid = (xid: number) => XACTS.find((x) => x.xid === xid)!;

function snapshotAt(s: number) {
  const started = XACTS.filter((x) => x.begin <= s);
  const xmax = Math.max(...started.map((x) => x.xid)) + 1;
  const xip = started.filter((x) => status(x, s) === "in progress").map((x) => x.xid);
  const xmin = xip.length ? Math.min(...xip) : xmax;
  return { xmin, xmax, xip };
}
type Snap = ReturnType<typeof snapshotAt>;

/* ---------------- Postgres ---------------- */

type Tuple = { xmin: number; xmax?: number; value: number };

function pgTuples(t: number): Tuple[] {
  const tuples: Tuple[] = [];
  for (const w of [...XACTS].filter((x) => x.write <= t).sort((a, b) => a.write - b.write)) {
    // an UPDATE targets the newest version whose creator had committed at that moment
    const target = [...tuples].reverse().find((tp) => status(byXid(tp.xmin), w.write) === "committed");
    if (target) target.xmax = w.xid; // overwrites an aborted updater's xmax
    tuples.push({ xmin: w.xid, value: w.value });
  }
  return tuples;
}

function pgSees(x: number, snap: Snap, t: number): { yes: boolean; why: string } {
  if (x >= snap.xmax) return { yes: false, why: `${x} ≥ xmax (${snap.xmax}): it started after the snapshot` };
  if (snap.xip.includes(x)) return { yes: false, why: `${x} is in xip: it was running when the snapshot was taken` };
  const st = status(byXid(x), t);
  if (st === "aborted") return { yes: false, why: `pg_xact says ${x} aborted` };
  return { yes: true, why: `${x} < xmax, not in xip, pg_xact says committed` };
}

/* ---------------- InnoDB ---------------- */

function innoChain(t: number): Xact[] {
  // versions that exist at time t, newest first; a rolled-back version is gone (undo rewrote the record)
  return XACTS.filter((x) => x.write <= t && status(x, t) !== "aborted").sort((a, b) => b.write - a.write);
}

function innoSees(trx: number, snap: Snap): { yes: boolean; why: string } {
  const up = snap.xmin;
  if (trx < up) return { yes: true, why: `${trx} < up_limit_id (${up}): committed before the view` };
  if (trx >= snap.xmax) return { yes: false, why: `${trx} ≥ low_limit_id (${snap.xmax}): started after the view` };
  if (snap.xip.includes(trx)) return { yes: false, why: `${trx} is in m_ids: active when the view was created` };
  return { yes: true, why: `${trx} is not in m_ids: it had committed` };
}

/** walk newest → oldest, stopping at the first visible version */
function walkChain(chain: Xact[], snap: Snap) {
  const out: { x: Xact; v?: { yes: boolean; why: string } }[] = [];
  let found = false;
  for (const x of chain) {
    if (found) {
      out.push({ x });
      continue;
    }
    const v = innoSees(x.xid, snap);
    found = v.yes;
    out.push({ x, v });
  }
  return out;
}

/* ---------------- UI ---------------- */

const BTN = "rounded-md border px-2.5 py-1 font-mono text-[11.5px] font-semibold transition-colors";
const ON = "border-accent bg-accent-soft text-accent";
const OFF = "border-border-strong text-fg-muted hover:text-fg";
const LABEL = "font-mono text-[10.5px] font-semibold tracking-[0.04em] text-fg-faint uppercase";
const ST_TONE: Record<Status, string> = {
  "not started": "text-fg-faint",
  "in progress": "text-insight",
  committed: "text-proof",
  aborted: "text-pitfall",
};
const BAR_TONE: Record<Status, string> = {
  "not started": "",
  "in progress": "bg-insight-bg border-insight-border",
  committed: "bg-proof-bg border-proof-border",
  aborted: "bg-pitfall-bg border-pitfall-border",
};

export function VisibilityLab() {
  const [engine, setEngine] = useState<"postgres" | "mysql">("postgres");
  const [level, setLevel] = useState<"RC" | "RR">("RR");
  const [now, setNow] = useState(4);
  const [snapT, setSnapT] = useState(2);
  const s = level === "RC" ? now : Math.min(snapT, now);
  const snap = snapshotAt(s);
  const pg = engine === "postgres";

  const pgRows = pgTuples(now).map((tp) => {
    const a = pgSees(tp.xmin, snap, now);
    const d = tp.xmax ? pgSees(tp.xmax, snap, now) : undefined;
    return { tp, a, d, vis: a.yes && !(d && d.yes) };
  });
  const innoRows = walkChain(innoChain(now), snap);
  const sees = pg ? pgRows.find((r) => r.vis)?.tp.value : innoRows.find((r) => r.v?.yes)?.x.value;

  return (
    <figure className="not-prose my-6 overflow-hidden rounded-xl border border-border-base bg-bg-raised text-[14px]">
      <figcaption className="border-b border-border-base px-4 py-2 font-mono text-[11px] font-semibold tracking-[0.06em] text-fg-muted uppercase">
        Snapshot explorer · which version of the row does a reader see?
      </figcaption>

      <div className="flex flex-wrap gap-x-6 gap-y-3 border-b border-border-base p-4">
        <div>
          <div className={LABEL}>Engine</div>
          <div className="mt-1 flex gap-1.5">
            <button type="button" onClick={() => setEngine("postgres")} className={`${BTN} ${pg ? ON : OFF}`}>
              PostgreSQL
            </button>
            <button type="button" onClick={() => setEngine("mysql")} className={`${BTN} ${!pg ? ON : OFF}`}>
              MySQL InnoDB
            </button>
          </div>
        </div>
        <div>
          <div className={LABEL}>Reader&apos;s isolation level</div>
          <div className="mt-1 flex gap-1.5">
            <button type="button" onClick={() => setLevel("RC")} className={`${BTN} ${level === "RC" ? ON : OFF}`}>
              READ COMMITTED
            </button>
            <button type="button" onClick={() => setLevel("RR")} className={`${BTN} ${level === "RR" ? ON : OFF}`}>
              REPEATABLE READ
            </button>
          </div>
        </div>
      </div>

      <div className="space-y-4 p-4">
        {/* timeline */}
        <div>
          <div className={LABEL}>Timeline — drag “now”{level === "RR" ? " and when the reader took its snapshot" : ""}</div>
          <div className="mt-2 overflow-x-auto">
            <div className="min-w-[34rem]">
              <div className="grid grid-cols-[4.5rem_repeat(7,1fr)] font-mono text-[10.5px] text-fg-faint">
                <div />
                {EVENTS.map((_, t) => (
                  <div key={t} className={`border-l border-border-base px-1 ${t === now ? "font-bold text-accent" : ""}`}>
                    t{t}
                  </div>
                ))}
              </div>
              {XACTS.map((x) => (
                <div key={x.xid} className="grid grid-cols-[4.5rem_repeat(7,1fr)] items-center py-0.5 font-mono text-[11px]">
                  <div className="text-fg">xid {x.xid}</div>
                  {EVENTS.map((_, t) => {
                    const st = status(x, t);
                    const live = t <= now && st !== "not started" && !(x.end && t > x.end.t);
                    return (
                      <div key={t} className="relative h-6 border-l border-border-base">
                        {live && (
                          <div className={`absolute inset-x-0 inset-y-1 border-y ${BAR_TONE[st]} flex items-center px-1 text-[10px]`}>
                            {t === x.write && <span className="font-semibold text-fg">₹{x.value}</span>}
                            {x.end && t === x.end.t && t !== x.write && <span className={ST_TONE[x.end.status]}>{x.end.status}</span>}
                          </div>
                        )}
                        {t === s && <div className="absolute inset-y-0 left-1/2 w-0.5 bg-insight" title="snapshot" />}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="font-mono text-[11px] font-semibold text-accent">now = t{now}</span>
              <input type="range" min={0} max={MAX_T} value={now} onChange={(e) => setNow(Number(e.target.value))} className="w-full accent-[var(--color-accent)]" />
              <span className="block text-[12.5px] text-fg-muted">{EVENTS[now]}</span>
            </label>
            {level === "RR" ? (
              <label className="block">
                <span className="font-mono text-[11px] font-semibold text-insight">snapshot taken at t{s} (the reader&apos;s first statement)</span>
                <input type="range" min={0} max={now} value={s} onChange={(e) => setSnapT(Number(e.target.value))} className="w-full accent-[var(--color-insight)]" />
                <span className="block text-[12.5px] text-fg-muted">REPEATABLE READ keeps this snapshot for the whole transaction.</span>
              </label>
            ) : (
              <p className="text-[12.5px] leading-snug text-fg-muted">
                <b className="text-insight">READ COMMITTED</b> takes a new snapshot for every statement, so the snapshot is always “now”.
              </p>
            )}
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-[15rem_minmax(0,1fr)]">
          {/* snapshot + clog */}
          <div className="space-y-3">
            <div className="rounded-lg border border-insight-border bg-insight-bg p-3 font-mono text-[12px]">
              <div className={LABEL}>{pg ? "The snapshot" : "The read view"}</div>
              {pg ? (
                <ul className="mt-1 space-y-0.5 text-fg">
                  <li>
                    xmin = <b>{snap.xmin}</b> <span className="text-fg-faint">— oldest still running</span>
                  </li>
                  <li>
                    xmax = <b>{snap.xmax}</b> <span className="text-fg-faint">— next xid to be handed out</span>
                  </li>
                  <li>
                    xip = <b>[{snap.xip.join(", ")}]</b> <span className="text-fg-faint">— in progress at that moment</span>
                  </li>
                </ul>
              ) : (
                <ul className="mt-1 space-y-0.5 text-fg">
                  <li>
                    up_limit_id = <b>{snap.xmin}</b> <span className="text-fg-faint">— oldest active</span>
                  </li>
                  <li>
                    low_limit_id = <b>{snap.xmax}</b> <span className="text-fg-faint">— next trx id</span>
                  </li>
                  <li>
                    m_ids = <b>[{snap.xip.join(", ")}]</b> <span className="text-fg-faint">— active at that moment</span>
                  </li>
                </ul>
              )}
              <p className="mt-2 font-sans text-[12px] leading-snug text-fg-muted">
                Taken at t{s}. It never changes afterwards, even while the transactions in it finish.
              </p>
            </div>
            <div>
              <div className={LABEL}>{pg ? "pg_xact (commit log) at now" : "Transaction states at now"}</div>
              <ul className="mt-1 space-y-0.5 font-mono text-[12px]">
                {XACTS.map((x) => (
                  <li key={x.xid}>
                    {x.xid}: <span className={ST_TONE[status(x, now)]}>{status(x, now)}</span>
                  </li>
                ))}
              </ul>
              {!pg && (
                <p className="mt-1 text-[11.5px] leading-snug text-fg-faint">
                  InnoDB doesn&apos;t look these up while reading: the read view alone decides, and aborted changes are already undone.
                </p>
              )}
            </div>
          </div>

          {/* versions */}
          <div className="min-w-0">
            {pg ? (
              <>
                <div className={LABEL}>Heap tuples for this row — every version sits in the table</div>
                <div className="mt-1 overflow-x-auto rounded-lg border border-border-base">
                  <table className="w-full min-w-[30rem] border-collapse text-[12.5px]">
                    <thead>
                      <tr className="bg-bg-sunken text-left font-mono text-[10.5px] text-fg-faint uppercase">
                        <th className="px-2 py-1.5 font-semibold">balance</th>
                        <th className="px-2 py-1.5 font-semibold">xmin (created by)</th>
                        <th className="px-2 py-1.5 font-semibold">xmax (replaced by)</th>
                        <th className="px-2 py-1.5 font-semibold">visible?</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pgRows.map(({ tp, a, d, vis }) => (
                        <tr key={tp.xmin} className={`border-t border-border-base align-top ${vis ? "bg-proof-bg" : ""}`}>
                          <td className="px-2 py-1.5 font-mono font-semibold text-fg">₹{tp.value}</td>
                          <td className="px-2 py-1.5">
                            <span className="font-mono text-fg">{tp.xmin}</span>
                            <div className={`text-[11.5px] leading-snug ${a.yes ? "text-proof" : "text-pitfall"}`}>{a.why}</div>
                          </td>
                          <td className="px-2 py-1.5">
                            {tp.xmax ? (
                              <>
                                <span className="font-mono text-fg">{tp.xmax}</span>
                                <div className={`text-[11.5px] leading-snug ${d!.yes ? "text-pitfall" : "text-fg-muted"}`}>
                                  {d!.why}
                                  {d!.yes ? " → the replacement counts" : " → the replacement doesn't count"}
                                </div>
                              </>
                            ) : (
                              <span className="font-mono text-fg-faint">0 (live)</span>
                            )}
                          </td>
                          <td className={`px-2 py-1.5 font-mono font-bold ${vis ? "text-proof" : "text-fg-faint"}`}>{vis ? "✓ yes" : "no"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="mt-2 text-[12px] leading-snug text-fg-muted">
                  Rule: a tuple is visible if its <b className="text-fg">creator</b> (xmin) counts for this snapshot and its <b className="text-fg">replacer</b>{" "}
                  (xmax) doesn&apos;t. Exactly one version passes. An aborted version stays in the table as garbage until VACUUM.
                </p>
              </>
            ) : (
              <>
                <div className={LABEL}>The record and its undo chain — newest first, walked until one is visible</div>
                <ol className="mt-1 space-y-1">
                  {innoRows.map(({ x, v }, k) => (
                    <li key={x.xid}>
                      <div
                        className={`rounded-md border px-3 py-1.5 ${v?.yes ? "border-proof-border bg-proof-bg" : v ? "border-border-strong bg-bg" : "border-border-base opacity-45"}`}
                      >
                        <div className="flex flex-wrap items-baseline gap-x-3 font-mono text-[12px]">
                          <span className="text-fg-faint">{k === 0 ? "record on the page" : "undo log"}</span>
                          <b className="text-fg">₹{x.value}</b>
                          <span className="text-fg">DB_TRX_ID = {x.xid}</span>
                          {v && <span className={`font-bold ${v.yes ? "text-proof" : "text-fg-faint"}`}>{v.yes ? "✓ visible — stop" : "not visible"}</span>}
                        </div>
                        {v && <div className={`text-[11.5px] leading-snug ${v.yes ? "text-proof" : "text-fg-muted"}`}>{v.why}</div>}
                        {!v && <div className="text-[11.5px] text-fg-faint">not reached</div>}
                      </div>
                      {k < innoRows.length - 1 && <div className="ml-4 font-mono text-[10.5px] text-fg-faint">↓ DB_ROLL_PTR</div>}
                    </li>
                  ))}
                </ol>
                <p className="mt-2 text-[12px] leading-snug text-fg-muted">
                  Only the newest version lives on the page; older ones are rebuilt from the undo log. xid 102&apos;s ₹700 disappears at t5: InnoDB&apos;s
                  rollback physically restores the old value, so there&apos;s nothing to skip.
                </p>
              </>
            )}
          </div>
        </div>

        <div className="rounded-lg border border-proof-border bg-proof-bg px-3 py-2 text-[13.5px] text-fg">
          A {level === "RC" ? "READ COMMITTED" : "REPEATABLE READ"} reader at t{now} (snapshot from t{s}) sees{" "}
          <b className="font-mono">{sees === undefined ? "no row" : `₹${sees}`}</b>.
          {level === "RR" && s < now && " Move the snapshot slider to “now” to see what a fresh snapshot would show."}
        </div>
      </div>
    </figure>
  );
}
