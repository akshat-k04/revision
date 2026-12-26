"use client";

import { useState } from "react";
import { javaPartition, librdkafkaPartition } from "@/lib/kafka-hash";

/* ------------------------------------------------------------------ *
 * <PartitionerDemo> — where does a key land?
 *
 * Real hashes, not illustrations: murmur2 (Java client) and CRC-32
 * (librdkafka's default consistent_random), checked against Kafka's own
 * test vectors. Shows the two clients disagreeing, and keys moving when
 * the partition count changes.
 * ------------------------------------------------------------------ */

const DEFAULT_KEYS = "order-101\norder-102\norder-103\norder-104\nuser_123\nuser_456";
const BTN = "rounded-md border px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors";

export function PartitionerDemo() {
  const [text, setText] = useState(DEFAULT_KEYS);
  const [n, setN] = useState(6);
  const [after, setAfter] = useState(8);

  const keys = text
    .split("\n")
    .map((k) => k.trim())
    .filter(Boolean)
    .slice(0, 12);

  const rows = keys.map((k) => {
    const j = javaPartition(k, n);
    const c = librdkafkaPartition(k, n);
    const j2 = javaPartition(k, after);
    return { k, j, c, j2, clash: j !== c, moved: j !== j2 };
  });
  const clashes = rows.filter((r) => r.clash).length;
  const moved = rows.filter((r) => r.moved).length;

  return (
    <figure className="not-prose my-6 overflow-hidden rounded-xl border border-border-base bg-bg-raised text-[14px]">
      <figcaption className="border-b border-border-base px-4 py-2 font-mono text-[11px] font-semibold tracking-[0.06em] text-fg-muted uppercase">
        Partitioner · try your own keys
      </figcaption>

      <div className="grid gap-4 p-4 md:grid-cols-[13rem_1fr]">
        <div className="space-y-3">
          <label className="block">
            <span className="font-mono text-[10.5px] font-semibold text-fg-faint uppercase">Keys, one per line</span>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={7}
              spellCheck={false}
              className="mt-1 w-full resize-y rounded-md border border-border-strong bg-bg px-2 py-1.5 font-mono text-[12.5px] text-fg outline-none focus:border-accent"
            />
          </label>
          <Stepper label="Partitions now" value={n} set={setN} />
          <Stepper label="After adding partitions" value={after} set={setAfter} />
          <button type="button" onClick={() => setText(DEFAULT_KEYS)} className={`${BTN} border-border-strong text-fg-muted hover:text-fg`}>
            reset keys
          </button>
        </div>

        <div className="min-w-0">
          <div className="overflow-x-auto rounded-lg border border-border-base">
            <table className="w-full border-collapse font-mono text-[12.5px]">
              <thead>
                <tr className="bg-bg-sunken text-left text-[10.5px] text-fg-faint uppercase">
                  <th className="px-3 py-2 font-semibold">key</th>
                  <th className="px-3 py-2 font-semibold">Java · {n}</th>
                  <th className="px-3 py-2 font-semibold">librdkafka · {n}</th>
                  <th className="px-3 py-2 font-semibold">Java · {after}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.k} className="border-t border-border-base">
                    <td className="px-3 py-1.5 text-fg">{r.k}</td>
                    <td className="px-3 py-1.5">
                      <P n={r.j} />
                    </td>
                    <td className="px-3 py-1.5">
                      <P n={r.c} warn={r.clash} />
                      {r.clash && <span className="ml-1.5 text-[11px] text-pitfall">≠ Java</span>}
                    </td>
                    <td className="px-3 py-1.5">
                      <P n={r.j2} warn={r.moved} />
                      {r.moved && <span className="ml-1.5 text-[11px] text-pitfall">moved</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="mt-3 space-y-1.5 text-[13px] leading-snug text-fg-muted">
            <li>
              <b className="text-fg">{clashes} of {rows.length}</b> keys land on a <b className="text-pitfall">different partition</b> depending
              on which client produced them. A Java service and a Go service writing the same key break that key&apos;s ordering.
            </li>
            <li>
              Going from {n} to {after} partitions moves <b className="text-fg">{moved} of {rows.length}</b> keys. Their old records stay on the
              old partition; new ones go to the new one — so per-key order is broken at that moment.
            </li>
          </ul>
        </div>
      </div>
    </figure>
  );
}

function P({ n, warn }: { n: number; warn?: boolean }) {
  return (
    <span
      className={`inline-block min-w-[2.2em] rounded border px-1.5 text-center font-semibold ${
        warn ? "border-pitfall-border bg-pitfall-bg text-pitfall" : "border-accent text-accent"
      }`}
    >
      P{n}
    </span>
  );
}

function Stepper({ label, value, set }: { label: string; value: number; set: (n: number) => void }) {
  return (
    <div>
      <span className="font-mono text-[10.5px] font-semibold text-fg-faint uppercase">{label}</span>
      <div className="mt-1 flex items-center gap-2">
        <button type="button" onClick={() => set(Math.max(1, value - 1))} className={`${BTN} border-border-strong text-fg`}>
          −
        </button>
        <span className="w-8 text-center font-mono text-[15px] font-bold text-fg">{value}</span>
        <button type="button" onClick={() => set(Math.min(64, value + 1))} className={`${BTN} border-border-strong text-fg`}>
          +
        </button>
      </div>
    </div>
  );
}
