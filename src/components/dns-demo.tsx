"use client";

import { useState } from "react";

/* ------------------------------------------------------------------ *
 * <DnsDemo> — one lookup of api.example.com, under four cache states.
 *
 * Every step of a full resolution is listed. Picking what is already
 * cached greys out the steps that get skipped and recomputes the total,
 * so the reader sees why most lookups cost one short round trip (or
 * nothing) and a cold one costs several long ones.
 *
 * Latencies are typical orders of magnitude, not measurements.
 * ------------------------------------------------------------------ */

type Scenario = "cold" | "tld" | "resolver" | "os";

interface DnsStep {
  from: string;
  to: string;
  ask: string;
  answer: string;
  ms: number;
  breaks: string;
  /** scenarios in which this step is skipped */
  skip: Scenario[];
}

const STEPS: DnsStep[] = [
  {
    from: "Your app",
    to: "OS resolver (same machine)",
    ask: "IP for api.example.com?",
    answer: "checks the hosts file, then the OS cache",
    ms: 0.1,
    skip: [],
    breaks:
      "A stale line in the hosts file wins over DNS — the name resolves to an old address forever. Some language runtimes also cache answers inside the process, so the app keeps using an old IP after the OS has the new one.",
  },
  {
    from: "OS resolver",
    to: "Recursive resolver",
    ask: "IP for api.example.com?",
    answer: "one UDP request to the resolver the network configured (office, ISP, cloud VPC, 8.8.8.8)",
    ms: 5,
    skip: ["os"],
    breaks:
      "The UDP request or its reply is lost. There is no TCP to resend it: the client waits out its own timeout (5 s by default on Linux) before trying again, so one lost packet adds 5 seconds. If the resolver itself is down, every name fails at once.",
  },
  {
    from: "Recursive resolver",
    to: "Root server",
    ask: "who handles .com?",
    answer: "here are the .com servers (answer valid for 2 days)",
    ms: 15,
    skip: ["os", "resolver", "tld"],
    breaks:
      "Practically never the problem: there are 13 root server names, each served by many copies around the world sharing one address, and their answers are cached for days — so a busy resolver almost never asks.",
  },
  {
    from: "Recursive resolver",
    to: ".com server",
    ask: "who handles example.com?",
    answer: "ns1.dns-host.net and ns2.dns-host.net (and their IPs)",
    ms: 25,
    skip: ["os", "resolver"],
    breaks:
      "The domain's registration lapsed, or its delegation lists the wrong name servers. The whole domain stops resolving — every name under it, for everyone.",
  },
  {
    from: "Recursive resolver",
    to: "example.com's own server",
    ask: "IP for api.example.com?",
    answer: "203.0.113.10, valid for 300 s",
    ms: 40,
    skip: ["os", "resolver"],
    breaks:
      "The DNS provider is down or overloaded: the resolver gets no answer and returns a failure. In October 2016 an attack on one DNS provider (Dyn) made many large sites unreachable although their servers were fine.",
  },
  {
    from: "Recursive resolver",
    to: "OS resolver → your app",
    ask: "—",
    answer: "203.0.113.10 — cached by the resolver and the OS for up to 300 s",
    ms: 0,
    skip: [],
    breaks:
      "The record changes a minute later. Every cache that holds the old answer keeps serving it until its TTL runs out — and connections already open to the old IP don't care about DNS at all.",
  },
];

const SCENARIOS: { id: Scenario; label: string; note: string }[] = [
  { id: "cold", label: "nothing cached", note: "A resolver that just started. Rare in practice." },
  {
    id: "tld",
    label: "resolver knows .com",
    note: "The usual first lookup of a new name: the .com servers are cached for days, so the root is skipped.",
  },
  { id: "resolver", label: "resolver has the answer", note: "Someone else using the same resolver asked recently." },
  { id: "os", label: "OS has the answer", note: "This machine asked recently. No network at all." },
];

const BTN = "rounded-md border px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors";

export function DnsDemo() {
  const [scenario, setScenario] = useState<Scenario>("cold");
  const [open, setOpen] = useState<number | null>(null);
  const total = STEPS.filter((s) => !s.skip.includes(scenario)).reduce((t, s) => t + s.ms, 0);
  const current = SCENARIOS.find((s) => s.id === scenario)!;

  return (
    <figure className="not-prose my-6 overflow-hidden rounded-xl border border-border-base bg-bg-raised text-[14px]">
      <figcaption className="flex flex-wrap items-center justify-between gap-2 border-b border-border-base px-4 py-2">
        <span className="font-mono text-[11px] font-semibold tracking-[0.06em] text-fg-muted uppercase">
          Resolving api.example.com · what is already cached?
        </span>
        <span className="flex flex-wrap gap-1.5">
          {SCENARIOS.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setScenario(s.id)}
              className={`${BTN} ${
                scenario === s.id ? "border-accent bg-accent-soft text-accent" : "border-border-strong text-fg-muted hover:text-fg"
              }`}
            >
              {s.label}
            </button>
          ))}
        </span>
      </figcaption>

      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="m-0 text-[13.5px] text-fg-muted">{current.note}</p>
          <span className="font-mono text-[13px] text-fg">
            total ≈ <b className="text-accent">{total < 1 ? `${total} ms` : `${Math.round(total)} ms`}</b>
          </span>
        </div>

        <ol className="m-0 list-none space-y-2 p-0">
          {STEPS.map((s, k) => {
            const skipped = s.skip.includes(scenario);
            return (
              <li
                key={k}
                className={`rounded-lg border px-3 py-2 transition-opacity ${
                  skipped ? "border-border-base opacity-40" : "border-border-strong"
                }`}
              >
                <button
                  type="button"
                  onClick={() => setOpen(open === k ? null : k)}
                  className="flex w-full flex-wrap items-baseline gap-x-3 gap-y-1 text-left"
                >
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full border border-accent bg-accent-soft font-mono text-[11px] font-semibold text-accent">
                    {k + 1}
                  </span>
                  <span className="font-mono text-[11.5px] font-semibold text-fg">
                    {s.from} → {s.to}
                  </span>
                  <span className="ml-auto font-mono text-[11px] text-fg-faint">
                    {skipped ? "skipped" : s.ms ? `~${s.ms} ms` : ""}
                  </span>
                  <span className="basis-full pl-9 text-[13px] text-fg-muted">
                    {s.ask !== "—" && (
                      <>
                        <span className="text-fg">“{s.ask}”</span> →{" "}
                      </>
                    )}
                    {s.answer}
                  </span>
                </button>
                {open === k && (
                  <div className="mt-2 ml-9 rounded-md border border-pitfall-border bg-pitfall-bg px-3 py-2">
                    <div className="font-mono text-[10px] font-semibold tracking-[0.08em] text-pitfall uppercase">Breaks here</div>
                    <p className="m-0 mt-0.5 text-[13px] leading-relaxed text-fg-muted">{s.breaks}</p>
                  </div>
                )}
              </li>
            );
          })}
        </ol>

        <p className="m-0 font-mono text-[11px] text-fg-faint">
          click a step for what breaks there · latencies are typical, not measured
        </p>
      </div>
    </figure>
  );
}
