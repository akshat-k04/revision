"use client";

import { Fragment, useMemo, useState, type ReactNode } from "react";
import {
  ANOMALIES,
  ENGINE_NAME,
  LEVELS,
  LEVEL_NAME,
  simulate,
  type Engine,
  type Level,
  type SimEvent,
  type Verdict,
} from "@/lib/dblab/anomalies";

/* ------------------------------------------------------------------ *
 * Interactive pieces for the ACID page.
 *
 *   <IsolationLab />                    all anomalies, pick engine + level
 *   <IsolationLab scenario="phantom" />  one anomaly
 *   <CommitCrash />                      crash a transfer at any point
 * ------------------------------------------------------------------ */

const BTN = "rounded-md border px-2.5 py-1 font-mono text-[11.5px] font-semibold transition-colors disabled:opacity-35";
const ON = "border-accent bg-accent-soft text-accent";
const OFF = "border-border-strong text-fg-muted hover:text-fg";
const LABEL = "font-mono text-[10.5px] font-semibold tracking-[0.04em] text-fg-faint uppercase";

const TX_TONE = {
  T1: "border-accent bg-accent-soft text-accent",
  T2: "border-insight-border bg-insight-bg text-insight",
} as const;

const VERDICT_TONE: Record<Verdict["kind"], string> = {
  anomaly: "border-pitfall-border bg-pitfall-bg text-pitfall",
  safe: "border-proof-border bg-proof-bg text-proof",
  abort: "border-insight-border bg-insight-bg text-insight",
};

/** **bold** and `code` only — enough for the narration strings. */
function Rich({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return (
    <>
      {parts.map((p, k) =>
        p.startsWith("**") ? (
          <b key={k} className="text-fg">
            {p.slice(2, -2)}
          </b>
        ) : p.startsWith("`") ? (
          <code key={k} className="rounded bg-bg-sunken px-1 font-mono text-[0.92em]">
            {p.slice(1, -1)}
          </code>
        ) : (
          <Fragment key={k}>{p}</Fragment>
        ),
      )}
    </>
  );
}

function Seg<T extends string>({ value, set, options }: { value: T; set: (v: T) => void; options: { v: T; label: string }[] }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button key={o.v} type="button" onClick={() => set(o.v)} className={`${BTN} ${value === o.v ? ON : OFF}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* ================================================================== *
 * Isolation lab
 * ================================================================== */

export function IsolationLab({ scenario, engine: e0, level: l0 }: { scenario?: string; engine?: string; level?: string }) {
  const locked = ANOMALIES.find((a) => a.id === scenario);
  const [sid, setSid] = useState(locked?.id ?? ANOMALIES[0].id);
  const [engine, setEngine] = useState<Engine>(e0 === "postgres" ? "postgres" : "mysql");
  const [level, setLevel] = useState<Level>((LEVELS as string[]).includes(l0 ?? "") ? (l0 as Level) : "RR");
  const sc = ANOMALIES.find((a) => a.id === sid)!;
  const key = `${sid}|${engine}|${level}`;
  const [pos, setPos] = useState({ key, i: 0 });

  const res = useMemo(() => simulate(sc, engine, level), [sc, engine, level]);
  const matrix = useMemo(
    () =>
      (["mysql", "postgres"] as Engine[]).map((e) => ({
        e,
        cells: LEVELS.map((l) => ({ l, v: sc.verdict(simulate(sc, e, l)) })),
      })),
    [sc],
  );
  const n = res.events.length;
  const i = Math.min(pos.key === key ? pos.i : 0, n - 1);
  const go = (to: number) => setPos({ key, i: Math.max(0, Math.min(n - 1, to)) });
  const ev = res.events[i];
  const done = i === n - 1;
  const verdict = sc.verdict(res);

  return (
    <figure className="not-prose my-6 overflow-hidden rounded-xl border border-border-base bg-bg-raised text-[14px]">
      <figcaption className="border-b border-border-base px-4 py-2 font-mono text-[11px] font-semibold tracking-[0.06em] text-fg-muted uppercase">
        Isolation lab · {locked ? sc.title : "two sessions, real engine rules"}
      </figcaption>

      <div className="space-y-3 border-b border-border-base p-4">
        {!locked && (
          <div>
            <div className={LABEL}>Anomaly</div>
            <div className="mt-1">
              <Seg value={sid} set={setSid} options={ANOMALIES.map((a) => ({ v: a.id, label: a.title }))} />
            </div>
          </div>
        )}
        <div className="flex flex-wrap gap-x-6 gap-y-3">
          <div>
            <div className={LABEL}>Engine</div>
            <div className="mt-1">
              <Seg value={engine} set={setEngine} options={[{ v: "mysql", label: "MySQL InnoDB" }, { v: "postgres", label: "PostgreSQL" }]} />
            </div>
          </div>
          <div>
            <div className={LABEL}>Isolation level</div>
            <div className="mt-1">
              <Seg value={level} set={setLevel} options={LEVELS.map((l) => ({ v: l, label: l }))} />
            </div>
          </div>
        </div>
        <p className="text-[13px] leading-snug text-fg-muted">
          <Rich text={sc.blurb} />
        </p>
      </div>

      <div className="grid gap-4 p-4 lg:grid-cols-[minmax(0,1fr)_17rem]">
        {/* timeline */}
        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center gap-1.5">
            <button type="button" onClick={() => go(0)} disabled={i === 0} className={`${BTN} ${OFF}`}>
              ⏮
            </button>
            <button type="button" onClick={() => go(i - 1)} disabled={i === 0} className={`${BTN} ${OFF}`}>
              ◂ back
            </button>
            <button type="button" onClick={() => go(i + 1)} disabled={done} className={`${BTN} ${ON}`}>
              step ▸
            </button>
            <button type="button" onClick={() => go(n - 1)} disabled={done} className={`${BTN} ${OFF}`}>
              ⏭ end
            </button>
            <span className="ml-1 font-mono text-[11px] text-fg-faint">
              {i + 1} / {n} · {ENGINE_NAME[engine]} · {LEVEL_NAME[level]}
            </span>
          </div>

          <div className="overflow-hidden rounded-lg border border-border-base">
            <div className="grid grid-cols-[1.6rem_1fr_1fr] bg-bg-sunken font-mono text-[10.5px] font-semibold text-fg-faint uppercase">
              <div className="px-1.5 py-1.5">#</div>
              <div className="px-2 py-1.5 text-accent">T1</div>
              <div className="px-2 py-1.5 text-insight">T2</div>
            </div>
            {res.events.map((x, k) => (
              <button
                key={k}
                type="button"
                onClick={() => go(k)}
                className={`grid w-full grid-cols-[1.6rem_1fr_1fr] border-t border-border-base text-left transition-opacity ${
                  k > i ? "opacity-30" : ""
                } ${k === i ? "bg-bg-sunken" : ""}`}
              >
                <div className="px-1.5 py-1.5 font-mono text-[10.5px] text-fg-faint">{k + 1}</div>
                {x.s === "T1" ? <Cell x={x} shown={k <= i} /> : <div />}
                {x.s === "T2" ? <Cell x={x} shown={k <= i} /> : <div />}
              </button>
            ))}
          </div>

          <div className="mt-3 rounded-lg border border-border-base bg-bg p-3 text-[13.5px] leading-relaxed text-fg-muted">
            <span className={`mr-2 inline-block rounded border px-1.5 font-mono text-[11px] font-bold ${TX_TONE[ev.s]}`}>{ev.s}</span>
            <Rich text={ev.note} />
          </div>

          {done && (
            <div className={`mt-3 rounded-lg border p-3 text-[13.5px] leading-relaxed ${VERDICT_TONE[verdict.kind]}`}>
              <b className="mr-1 font-mono text-[11px] uppercase">{verdict.short}</b> <span className="text-fg"><Rich text={verdict.text} /></span>
            </div>
          )}
        </div>

        {/* state */}
        <div className="min-w-0 space-y-3">
          <StateTable ev={ev} />
          <div>
            <div className={LABEL}>Transactions</div>
            <ul className="mt-1 space-y-1 font-mono text-[11.5px]">
              {ev.txs.map((t) => (
                <li key={t.name} className="flex flex-wrap items-center gap-1.5">
                  <span className={`rounded border px-1.5 font-bold ${TX_TONE[t.name]}`}>{t.name}</span>
                  <span className={t.status === "aborted" ? "text-pitfall" : "text-fg-muted"}>{t.status}</span>
                  {t.waiting && <span className="text-pitfall">· waiting for {t.waiting}</span>}
                  {t.snap !== null && (
                    <span className="text-fg-faint">
                      · snapshot taken{t.hides.length ? ` while ${t.hides.join(", ")} was running — its changes stay invisible` : " — sees everything committed before it"}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <div className={LABEL}>Locks held</div>
            {ev.locks.length ? (
              <ul className="mt-1 space-y-0.5 font-mono text-[11.5px] text-fg-muted">
                {ev.locks.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 font-mono text-[11.5px] text-fg-faint">none</p>
            )}
          </div>
        </div>
      </div>

      {/* matrix */}
      <div className="border-t border-border-base p-4">
        <div className={LABEL}>{sc.title} — every engine × level (click to load)</div>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[30rem] border-collapse font-mono text-[11.5px]">
            <thead>
              <tr className="text-left text-[10.5px] text-fg-faint">
                <th className="px-2 py-1 font-semibold" />
                {LEVELS.map((l) => (
                  <th key={l} className="px-2 py-1 font-semibold">
                    {LEVEL_NAME[l]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {matrix.map((row) => (
                <tr key={row.e} className="border-t border-border-base">
                  <td className="px-2 py-1.5 font-semibold whitespace-nowrap text-fg">{ENGINE_NAME[row.e]}</td>
                  {row.cells.map((c) => (
                    <td key={c.l} className="px-1 py-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEngine(row.e);
                          setLevel(c.l);
                        }}
                        className={`w-full rounded border px-1.5 py-1 text-left ${VERDICT_TONE[c.v.kind]} ${
                          row.e === engine && c.l === level ? "ring-2 ring-accent" : ""
                        }`}
                      >
                        {c.v.short}
                      </button>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </figure>
  );
}

function Cell({ x, shown }: { x: SimEvent; shown: boolean }) {
  const badge: Record<SimEvent["outcome"], ReactNode> = {
    ok: null,
    resumed: <span className="text-proof">↻ resumed</span>,
    blocked: <span className="text-pitfall">⏳ waits</span>,
    error: <span className="text-pitfall">✗</span>,
    skipped: <span className="text-fg-faint">skipped</span>,
    queued: <span className="text-fg-faint">queued</span>,
  };
  const faded = x.outcome === "queued" || x.outcome === "skipped";
  return (
    <div className={`min-w-0 px-2 py-1.5 ${faded ? "opacity-60" : ""}`}>
      <div className="font-mono text-[11.5px] break-words text-fg">{x.sql}</div>
      {shown && (x.result || badge[x.outcome]) && (
        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
          {badge[x.outcome]}
          {x.result && (
            <span className={x.outcome === "error" ? "text-pitfall" : "rounded bg-bg-sunken px-1 font-semibold text-fg"}>{x.result}</span>
          )}
        </div>
      )}
    </div>
  );
}

function StateTable({ ev }: { ev: SimEvent }) {
  const t = ev.table;
  return (
    <div>
      <div className={LABEL}>Table {t.name}</div>
      <table className="mt-1 w-full border-collapse font-mono text-[11.5px]">
        <thead>
          <tr className="text-left text-[10px] text-fg-faint">
            <th className="py-0.5 pr-2 font-semibold">id</th>
            {t.cols.map((c) => (
              <th key={c} className="py-0.5 pr-2 font-semibold">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {t.rows.map((r) => (
            <Fragment key={r.id}>
              <tr className="border-t border-border-base">
                <td className="py-0.5 pr-2 text-fg-faint">{r.id}</td>
                {t.cols.map((c) => (
                  <td key={c} className={`py-0.5 pr-2 ${r.committed ? "text-fg" : "text-fg-faint"}`}>
                    {r.committed ? show(c, r.committed[c]) : "—"}
                  </td>
                ))}
              </tr>
              {r.pending.map((p) => (
                <tr key={p.tx}>
                  <td className="pb-0.5">
                    <span className={`rounded border px-1 text-[10px] font-bold ${TX_TONE[p.tx]}`}>{p.tx}</span>
                  </td>
                  {t.cols.map((c) => (
                    <td key={c} className="pb-0.5 pr-2 text-fg-muted italic">
                      {p.data ? show(c, p.data[c]) : "deleted"}
                    </td>
                  ))}
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
      </table>
      <p className="mt-1 text-[11px] text-fg-faint">Plain rows are committed; tagged rows are a transaction&apos;s uncommitted version.</p>
    </div>
  );
}

const show = (c: string, v: string | number) => (c === "balance" ? `₹${v}` : c === "on_call" ? (Number(v) ? "true" : "false") : String(v));

/* ================================================================== *
 * Commit crash — atomicity + durability
 * ================================================================== */

type CEngine = "mysql" | "postgres";
type Knob = "1" | "2" | "0" | "on" | "off";
type CrashKind = "process" | "power";
type LogState = "none" | "buffer" | "os" | "disk";
type CEvent = { label: string; detail: string; debit?: boolean; credit?: boolean; log?: LogState; ack?: boolean };

function commitEvents(engine: CEngine, knob: Knob): CEvent[] {
  const wal = engine === "mysql" ? "redo log" : "WAL";
  const base: CEvent[] = [
    { label: "BEGIN", detail: "The transaction gets an id. Nothing written yet." },
    {
      label: "UPDATE accounts SET balance = balance − 100 WHERE id = 'A'",
      detail: `A's page is changed in the buffer pool (A = ₹400, uncommitted) and a ${wal} record is added to the in-memory log buffer.`,
      debit: true,
    },
    {
      label: "UPDATE accounts SET balance = balance + 100 WHERE id = 'B'",
      detail: `B's page is changed the same way (B = ₹400, uncommitted). The data pages may even be written to disk early ("steal") — the log can undo them.`,
      credit: true,
    },
    { label: "COMMIT (client sends it)", detail: `A commit record is appended to the ${wal} buffer — still only in the database's memory.`, log: "buffer" },
  ];
  const ack: CEvent = { label: "Server replies OK → the app shows “Transfer done”", detail: "From here the client believes the money moved.", ack: true };
  if (knob === "1" || knob === "on")
    return [
      ...base,
      {
        label: `${wal} written and fsync'd up to the commit record`,
        detail:
          engine === "mysql"
            ? "innodb_flush_log_at_trx_commit = 1: write + fsync on every commit (shared by concurrent commits — group commit)."
            : "synchronous_commit = on: the backend waits until the WAL is flushed to disk (group commit batches concurrent commits).",
        log: "disk",
      },
      ack,
    ];
  if (knob === "2")
    return [
      ...base,
      { label: "redo written to the OS page cache — no fsync", detail: "innodb_flush_log_at_trx_commit = 2: survives a mysqld crash (the OS still has it), not a power loss.", log: "os" },
      ack,
      { label: "background fsync (about once a second)", detail: "Only now is the commit on disk.", log: "disk" },
    ];
  return [
    ...base,
    { ...ack, detail: `${engine === "mysql" ? "innodb_flush_log_at_trx_commit = 0" : "synchronous_commit = off"}: OK is sent while the commit record is still in the database's memory.` },
    {
      label: engine === "mysql" ? "background write + fsync (about once a second)" : "WAL writer flushes (within 3 × wal_writer_delay ≈ 600 ms)",
      detail: "Only now is the commit on disk.",
      log: "disk",
    },
  ];
}

export function CommitCrash() {
  const [engine, setEngine] = useState<CEngine>("mysql");
  const [knob, setKnob] = useState<Knob>("1");
  const [kind, setKind] = useState<CrashKind>("power");
  const [at, setAt] = useState(2);

  const k = engine === "mysql" ? (["1", "2", "0"].includes(knob) ? knob : "1") : ["on", "off"].includes(knob) ? knob : "on";
  const events = commitEvents(engine, k);
  const crashAt = Math.min(at, events.length - 1);
  const before = events.slice(0, crashAt + 1);

  const debit = before.some((e) => e.debit);
  const credit = before.some((e) => e.credit);
  const log = before.reduce<LogState>((s, e) => e.log ?? s, "none");
  const acked = before.some((e) => e.ack);
  const durable = log === "disk" || (log === "os" && kind === "process");

  let tone: Verdict["kind"];
  let head: string;
  let body: string;
  if (durable && acked) {
    tone = "safe";
    head = "Committed and durable";
    body = "The client was told OK and the transfer survives the crash. Redo replays it if the pages never reached disk.";
  } else if (durable) {
    tone = "abort";
    head = "Committed — but the client doesn't know";
    body =
      "The commit record is on disk, so recovery keeps the transfer. The client only saw a dropped connection. If it simply retries, ₹100 moves **twice**. It needs an idempotency key, or to look the transaction up before retrying.";
  } else if (acked) {
    tone = "anomaly";
    head = "Durability broken: an acknowledged commit is gone";
    body =
      "The client was told OK, but the commit record never reached disk. After restart the transfer never happened. This is exactly the window the faster setting trades away.";
  } else {
    tone = "safe";
    head = debit ? "Rolled back — atomicity holds" : "Nothing happened";
    body = debit
      ? `No commit record survived, so recovery treats the transaction as a loser: ${credit ? "both updates are" : "the debit is"} undone and neither A nor B changes. The client got an error, so a retry is safe.`
      : "The crash came before any change. The client got an error.";
  }
  const survived = durable;
  const recovery =
    engine === "mysql"
      ? survived
        ? "Redo replays every change after the last checkpoint, including both updates and the commit. No undo needed."
        : debit
          ? "Redo replays whatever reached the log — even the uncommitted updates, to rebuild the exact pre-crash state. Then **undo** finds no commit record and rolls them back from the undo log."
          : "Nothing of this transaction is in the log."
      : survived
        ? "WAL redo replays both new row versions and the commit record."
        : debit
          ? "WAL redo replays the new row versions, but there is **no undo phase**: the transaction has no commit record, so pg_xact marks its id as aborted and every reader skips its versions. VACUUM removes them later."
          : "Nothing of this transaction is in the WAL.";

  return (
    <figure className="not-prose my-6 overflow-hidden rounded-xl border border-border-base bg-bg-raised text-[14px]">
      <figcaption className="border-b border-border-base px-4 py-2 font-mono text-[11px] font-semibold tracking-[0.06em] text-fg-muted uppercase">
        Crash a transfer · move ₹100 from A (₹500) to B (₹300)
      </figcaption>
      <div className="flex flex-wrap gap-x-6 gap-y-3 border-b border-border-base p-4">
        <div>
          <div className={LABEL}>Engine</div>
          <div className="mt-1">
            <Seg
              value={engine}
              set={(v) => {
                setEngine(v);
                setKnob(v === "mysql" ? "1" : "on");
              }}
              options={[{ v: "mysql", label: "MySQL InnoDB" }, { v: "postgres", label: "PostgreSQL" }]}
            />
          </div>
        </div>
        <div>
          <div className={LABEL}>{engine === "mysql" ? "innodb_flush_log_at_trx_commit" : "synchronous_commit"}</div>
          <div className="mt-1">
            <Seg
              value={k}
              set={setKnob}
              options={
                engine === "mysql"
                  ? [
                      { v: "1", label: "1 (default)" },
                      { v: "2", label: "2" },
                      { v: "0", label: "0" },
                    ]
                  : [
                      { v: "on", label: "on (default)" },
                      { v: "off", label: "off" },
                    ]
              }
            />
          </div>
        </div>
        <div>
          <div className={LABEL}>The crash</div>
          <div className="mt-1">
            <Seg
              value={kind}
              set={setKind}
              options={[
                { v: "process", label: "DB process killed" },
                { v: "power", label: "power / OS loss" },
              ]}
            />
          </div>
        </div>
      </div>

      <div className="grid gap-4 p-4 md:grid-cols-[minmax(0,1fr)_16rem]">
        <ol className="space-y-1">
          {events.map((e, idx) => (
            <li key={idx}>
              <div className={`rounded-md border px-3 py-1.5 ${idx <= crashAt ? "border-border-strong bg-bg" : "border-border-base opacity-40"}`}>
                <div className="font-mono text-[12px] font-semibold text-fg">
                  {idx + 1}. {e.label}
                </div>
                <div className="text-[12.5px] leading-snug text-fg-muted">{e.detail}</div>
              </div>
              {idx < events.length - 1 && (
                <button
                  type="button"
                  onClick={() => setAt(idx)}
                  className={`my-0.5 ml-3 font-mono text-[11px] font-semibold ${
                    idx === crashAt ? "text-pitfall" : "text-fg-faint hover:text-pitfall"
                  }`}
                >
                  {idx === crashAt ? "⚡ CRASH HERE" : "⚡ crash here?"}
                </button>
              )}
            </li>
          ))}
        </ol>

        <div className="space-y-3">
          <div className={`rounded-lg border p-3 ${VERDICT_TONE[tone]}`}>
            <div className="font-mono text-[11px] font-bold uppercase">{head}</div>
            <p className="mt-1 text-[13px] leading-snug text-fg">
              <Rich text={body} />
            </p>
          </div>
          <div>
            <div className={LABEL}>After restart</div>
            <table className="mt-1 w-full font-mono text-[12.5px]">
              <tbody>
                <tr>
                  <td className="text-fg-muted">A</td>
                  <td className="font-semibold text-fg">₹{survived ? 400 : 500}</td>
                  <td className="text-fg-muted">B</td>
                  <td className="font-semibold text-fg">₹{survived ? 400 : 300}</td>
                </tr>
                <tr>
                  <td colSpan={2} className="text-fg-muted">client heard</td>
                  <td colSpan={2} className={acked ? "text-proof" : "text-pitfall"}>
                    {acked ? "OK" : "error / timeout"}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div>
            <div className={LABEL}>What recovery did</div>
            <p className="mt-1 text-[12.5px] leading-snug text-fg-muted">
              <Rich text={recovery} />
            </p>
          </div>
        </div>
      </div>
    </figure>
  );
}
