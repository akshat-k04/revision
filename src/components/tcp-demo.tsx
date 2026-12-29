"use client";

import { useMemo, useState } from "react";

/* ------------------------------------------------------------------ *
 * <TcpDemo> — what the two kernels hold while TCP recovers from loss.
 *
 * Six 1000-byte segments. Click segments to lose them on their first
 * transmission, then step through events. Shows the sender's
 * sent-but-unacknowledged (retransmit) queue and duplicate-ACK count, the
 * receiver's next expected byte, its out-of-order queue, and what the app
 * can read. Three duplicate ACKs trigger fast retransmit; a loss with too
 * few segments behind it to produce three duplicates waits for the
 * retransmission timer. Retransmissions always arrive.
 *
 * Simplification: all six are sent before any ACK returns (the window
 * allows it), and ACKs are processed in arrival order.
 * ------------------------------------------------------------------ */

const N = 6;
const SEG = 1000;
const first = (s: number) => (s - 1) * SEG + 1;
const last = (s: number) => s * SEG;

interface Snap {
  unacked: number[];
  dup: number;
  rcvNext: number; // next expected segment
  ooo: number[];
  text: string;
  tone: "send" | "lost" | "recv" | "ack" | "dup" | "rtx" | "done";
}

function simulate(lost: Set<number>): Snap[] {
  const out: Snap[] = [];
  let unacked: number[] = [];
  let dup = 0;
  let rcvNext = 1;
  let ooo: number[] = [];
  let lastAck = 1;
  const push = (text: string, tone: Snap["tone"]) =>
    out.push({ unacked: [...unacked], dup, rcvNext, ooo: [...ooo].sort((a, b) => a - b), text, tone });

  const arrived: number[] = [];
  for (let s = 1; s <= N; s++) {
    unacked.push(s);
    if (lost.has(s)) push(`Sender sends bytes ${first(s)}–${last(s)} — lost in the network`, "lost");
    else {
      push(`Sender sends bytes ${first(s)}–${last(s)}; keeps a copy in its retransmit queue`, "send");
      arrived.push(s);
    }
  }

  const retransmitted = new Set<number>();
  const receive = (s: number) => {
    if (s === rcvNext) {
      rcvNext++;
      while (ooo.includes(rcvNext)) {
        ooo = ooo.filter((x) => x !== rcvNext);
        rcvNext++;
      }
      push(
        `Receiver: bytes ${first(s)}–${last(s)} are next in order → receive queue${
          rcvNext - 1 > s ? `, and pulls ${s + 1}–${rcvNext - 1} out of the out-of-order queue` : ""
        }. Replies ACK ${first(rcvNext)}`,
        "recv",
      );
    } else if (s > rcvNext) {
      if (!ooo.includes(s)) ooo.push(s);
      push(
        `Receiver: bytes ${first(s)}–${last(s)} arrived early (expecting ${first(rcvNext)}) → out-of-order queue. Replies ACK ${first(rcvNext)} again`,
        "recv",
      );
    }
    return rcvNext;
  };

  const handleAck = (ackSeg: number) => {
    if (ackSeg > lastAck) {
      lastAck = ackSeg;
      unacked = unacked.filter((x) => x >= ackSeg);
      dup = 0;
      push(`Sender gets ACK ${first(ackSeg)}: frees everything before it from the retransmit queue`, "ack");
      return null;
    }
    dup++;
    push(`Sender gets ACK ${first(ackSeg)} again — duplicate #${dup}`, "dup");
    if (dup === 3 && !retransmitted.has(ackSeg)) {
      retransmitted.add(ackSeg);
      push(`Three duplicates: fast retransmit of bytes ${first(ackSeg)}–${last(ackSeg)} without waiting for the timer`, "rtx");
      return ackSeg;
    }
    return null;
  };

  const queue = [...arrived];
  while (queue.length) {
    const s = queue.shift()!;
    const ack = receive(s);
    const rtx = handleAck(ack);
    if (rtx) queue.push(rtx);
  }

  while (unacked.length) {
    const s = unacked[0];
    push(`Retransmission timer fires: no ACK for bytes ${first(s)}–${last(s)} in time — resend it`, "rtx");
    dup = 0;
    const ack = receive(s);
    handleAck(ack);
  }

  push(`All ${N * SEG} bytes acknowledged; the app has read them in order`, "done");
  return out;
}

const BTN = "rounded-md border px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors";
const TONE: Record<Snap["tone"], string> = {
  send: "text-fg",
  lost: "text-pitfall",
  recv: "text-proof",
  ack: "text-accent",
  dup: "text-insight",
  rtx: "text-pitfall",
  done: "text-proof",
};

function Chip({ s, kind }: { s: number; kind: "unacked" | "ooo" | "read" | "missing" | "empty" }) {
  const cls = {
    unacked: "border-accent text-accent",
    ooo: "border-insight-border bg-insight-bg text-insight",
    read: "border-proof-border bg-proof-bg text-proof",
    missing: "border-dashed border-pitfall-border text-pitfall",
    empty: "border-dashed border-border-base text-fg-faint",
  }[kind];
  return (
    <span className={`inline-flex min-w-[4.2rem] justify-center rounded border px-1.5 py-0.5 font-mono text-[11px] ${cls}`}>
      {first(s)}–{last(s)}
    </span>
  );
}

function Panel({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-border-base p-3">
      <div className="font-mono text-[10.5px] font-semibold tracking-wide text-fg-faint uppercase">{title}</div>
      {sub && <div className="mt-0.5 text-[12px] text-fg-muted">{sub}</div>}
      <div className="mt-2 flex flex-wrap gap-1.5">{children}</div>
    </div>
  );
}

export function TcpDemo() {
  const [lost, setLost] = useState<Set<number>>(new Set([2]));
  const [i, setI] = useState(0);
  const snaps = useMemo(() => simulate(lost), [lost]);
  const step = Math.min(i, snaps.length - 1);
  const s = snaps[step];

  const toggle = (seg: number) => {
    const next = new Set(lost);
    if (next.has(seg)) next.delete(seg);
    else next.add(seg);
    setLost(next);
    setI(0);
  };

  const readable = Array.from({ length: s.rcvNext - 1 }, (_, k) => k + 1);
  const holes = Array.from({ length: N }, (_, k) => k + 1).filter((x) => x >= s.rcvNext && !s.ooo.includes(x));

  return (
    <figure className="not-prose my-6 overflow-hidden rounded-xl border border-border-base bg-bg-raised text-[14px]">
      <figcaption className="flex flex-wrap items-center justify-between gap-2 border-b border-border-base px-4 py-2">
        <span className="font-mono text-[11px] font-semibold tracking-[0.06em] text-fg-muted uppercase">
          TCP loss recovery · event {step + 1} of {snaps.length}
        </span>
        <span className="flex gap-1.5">
          <button
            type="button"
            onClick={() => setI(Math.max(0, step - 1))}
            disabled={step === 0}
            className={`${BTN} border-border-strong text-fg-muted hover:text-fg disabled:opacity-40`}
          >
            ← back
          </button>
          <button
            type="button"
            onClick={() => setI(Math.min(snaps.length - 1, step + 1))}
            disabled={step === snaps.length - 1}
            className={`${BTN} border-accent bg-accent-soft text-accent disabled:opacity-40`}
          >
            next event →
          </button>
          <button type="button" onClick={() => setI(0)} className={`${BTN} border-border-strong text-fg-muted hover:text-fg`}>
            restart
          </button>
        </span>
      </figcaption>

      <div className="space-y-4 p-4">
        <div>
          <div className="font-mono text-[10.5px] font-semibold text-fg-faint uppercase">
            Click segments to lose them on the first send
          </div>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {Array.from({ length: N }, (_, k) => k + 1).map((seg) => (
              <button
                key={seg}
                type="button"
                onClick={() => toggle(seg)}
                className={`${BTN} ${
                  lost.has(seg) ? "border-pitfall-border bg-pitfall-bg text-pitfall" : "border-border-strong text-fg-muted hover:text-fg"
                }`}
              >
                {lost.has(seg) ? "✗ " : ""}
                {first(seg)}–{last(seg)}
              </button>
            ))}
          </div>
        </div>

        <p className={`m-0 rounded-md border border-border-base bg-bg px-3 py-2 text-[13.5px] leading-relaxed ${TONE[s.tone]}`}>
          {s.text}
        </p>

        <div className="grid gap-3 md:grid-cols-2">
          <div className="space-y-3">
            <div className="font-mono text-[11px] font-semibold text-fg-muted uppercase">Sender kernel</div>
            <Panel title="Sent, not yet acknowledged" sub="the retransmit queue — copies kept until an ACK covers them">
              {s.unacked.length ? s.unacked.map((x) => <Chip key={x} s={x} kind="unacked" />) : <span className="text-[12px] text-fg-faint">empty</span>}
            </Panel>
            <Panel title="Duplicate ACKs in a row">
              <span className={`font-mono text-[13px] font-semibold ${s.dup >= 3 ? "text-pitfall" : "text-fg"}`}>
                {s.dup} {s.dup >= 3 ? "→ fast retransmit" : "of 3"}
              </span>
            </Panel>
          </div>
          <div className="space-y-3">
            <div className="font-mono text-[11px] font-semibold text-fg-muted uppercase">Receiver kernel</div>
            <Panel title="Next byte expected" sub="what every ACK says">
              <span className="font-mono text-[13px] font-semibold text-fg">{s.rcvNext > N ? N * SEG + 1 : first(s.rcvNext)}</span>
            </Panel>
            <Panel title="Out-of-order queue" sub="arrived early; held, not readable">
              {s.ooo.length ? s.ooo.map((x) => <Chip key={x} s={x} kind="ooo" />) : <span className="text-[12px] text-fg-faint">empty</span>}
            </Panel>
            <Panel title="Receive queue — what the app can read" sub="only contiguous bytes from the start">
              {readable.map((x) => <Chip key={x} s={x} kind="read" />)}
              {holes.slice(0, 1).map((x) => <Chip key={x} s={x} kind="missing" />)}
              {!readable.length && !holes.length && <span className="text-[12px] text-fg-faint">nothing</span>}
            </Panel>
          </div>
        </div>
        <div className="font-mono text-[11px] text-fg-faint">
          dashed red = the hole the app is stuck behind — head-of-line blocking
        </div>
      </div>
    </figure>
  );
}
