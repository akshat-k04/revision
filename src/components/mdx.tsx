import type { ReactNode } from "react";
import Link from "next/link";
import type { MDXComponents } from "mdx/types";
import { KafkaCluster } from "@/components/kafka-cluster";
import { PartitionerDemo } from "@/components/partitioner-demo";
import { RebalanceDemo } from "@/components/rebalance-demo";
import { DbLab } from "@/components/db-lab/db-lab";
import { IsolationLab, CommitCrash } from "@/components/db-lab/acid-demos";
import { VisibilityLab } from "@/components/db-lab/visibility-lab";
import { Mermaid } from "@/components/mermaid";
import { VendingMachineDemo } from "@/components/vending-machine-demo";
import { EvictionDemo } from "@/components/eviction-demo";
import { RedisArchitecture } from "@/components/redis-architecture";
import { EncodingDemo } from "@/components/encoding-demo";
import { HashSlotDemo } from "@/components/hash-slot-demo";
import { PersistenceCrashDemo } from "@/components/persistence-crash-demo";
import { JwtTamperDemo } from "@/components/jwt-tamper-demo";
import { PacketJourney } from "@/components/packet-journey";
import { DnsDemo } from "@/components/dns-demo";
import { FdTableDemo } from "@/components/fd-table-demo";
import { TcpDemo } from "@/components/tcp-demo";
import { CertChainDemo } from "@/components/cert-chain-demo";
import { RouteLookupDemo } from "@/components/route-lookup-demo";
import { LoadBalancerDemo } from "@/components/load-balancer-demo";
import { AddressTranslationDemo } from "@/components/address-translation-demo";
import { SchedulerDemo } from "@/components/scheduler-demo";
import { PageReplacementDemo } from "@/components/page-replacement-demo";
import { Flow, Step, Breaks, Sequence, Msg, Event, Cluster, Broker, R } from "@/components/diagrams";

/* ------------------------------------------------------------------ *
 * Reveals — nothing on a question card is visible until asked for.
 * Plain <details>, so this works with zero client JS.
 * ------------------------------------------------------------------ */

function Reveal({
  label,
  tone,
  children,
}: {
  label: string;
  tone: "crux" | "code";
  children: ReactNode;
}) {
  const accent = tone === "crux" ? "var(--insight)" : "var(--accent)";

  return (
    <details className="group/reveal">
      <summary
        className="inline-flex cursor-pointer list-none items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-[11px] font-semibold tracking-wide uppercase transition-colors select-none marker:content-none hover:bg-bg-sunken"
        style={{ color: accent, borderColor: accent }}
      >
        <span aria-hidden className="transition-transform group-open/reveal:rotate-90">
          ▸
        </span>
        {label}
      </summary>
      <div className="mt-3 [&>*:first-child]:mt-0 [&>*:last-child]:mb-0">{children}</div>
    </details>
  );
}

/**
 * The hidden idea. `label` lets a topic rename it — "Crux" for a one-line
 * trick, "Logic" where the point is how you construct the code.
 */
export function Crux({ children, label = "Crux" }: { children: ReactNode; label?: string }) {
  return (
    <Reveal label={label} tone="crux">
      {children}
    </Reveal>
  );
}

/** The one-line idea, hidden so the problem can still be attempted cold. */
export function Hint({ children }: { children: ReactNode }) {
  return (
    <Reveal label="Hint" tone="crux">
      {children}
    </Reveal>
  );
}

/** Alias for pages where the hidden part is a construction, not a trick. */
export function Logic({ children }: { children: ReactNode }) {
  return (
    <Reveal label="Logic" tone="crux">
      {children}
    </Reveal>
  );
}

/** The implementation. Hidden so you write it yourself first. */
export function Code({ children }: { children: ReactNode }) {
  return <Reveal label="Code" tone="code">{children}</Reveal>;
}

/** Visible 1–2 liner at the top of a card: when you reach for this. */
export function UseWhen({ children }: { children: ReactNode }) {
  return (
    <div className="my-3 rounded-md border-l-2 border-accent bg-accent-soft/40 px-3.5 py-2 text-[14px]">
      <span className="font-mono text-[10px] tracking-[0.08em] text-accent uppercase">
        Use when
      </span>
      <div className="mt-0.5 text-fg [&>*:first-child]:mt-0 [&>*:last-child]:mb-0">{children}</div>
    </div>
  );
}

/** Must match templateSlug() in lib/content.ts — the nav links to this id. */
function slugifyName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");
}

/** A named, collapsible code template on a topic page. */
export function Template({
  name,
  note,
  children,
  open = false,
}: {
  name: string;
  note?: string;
  children: ReactNode;
  open?: boolean;
}) {
  return (
    <details
      id={slugifyName(name)}
      open={open}
      className="content-dark group/tpl my-4 scroll-mt-20 overflow-hidden rounded-xl border border-border-base bg-bg"
    >
      <summary className="flex cursor-pointer list-none flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-2.5 select-none marker:content-none hover:bg-bg-sunken/50">
        <span aria-hidden className="text-accent transition-transform group-open/tpl:rotate-90">
          ▸
        </span>
        <span className="font-semibold tracking-tight">{name}</span>
        {note && <span className="font-mono text-[11px] text-fg-faint">{note}</span>}
      </summary>
      <div className="border-t border-border-base px-4 py-3 [&>*:first-child]:mt-0 [&>*:last-child]:mb-0 [&_figure]:my-0">
        {children}
      </div>
    </details>
  );
}

/* ------------------------------------------------------------------ *
 * Topic page furniture
 * ------------------------------------------------------------------ */

/** The 2–3 things worth re-reading before a round of practice. */
export function Rules({ children }: { children: ReactNode }) {
  return <ol className="my-5 list-none space-y-2.5 p-0 [counter-reset:rule]">{children}</ol>;
}

export function Rule({ children }: { children: ReactNode }) {
  return (
    <li className="relative list-none rounded-lg border border-border-base bg-bg-raised py-3 pr-4 pl-11 text-[15px] [counter-increment:rule]">
      <span
        aria-hidden
        className="absolute top-3 left-3.5 font-mono text-sm font-bold text-accent before:content-[counter(rule)]"
      />
      <span className="[&>*:first-child]:mt-0 [&>*:last-child]:mb-0">{children}</span>
    </li>
  );
}

/** Container for the "this technique dies here" cases. */
export function Fails({ children }: { children: ReactNode }) {
  return <div className="my-5 space-y-2.5">{children}</div>;
}

/**
 * One failure case. The summary line is what you revise from; the full
 * statement, spec and counterexample sit behind the disclosure so the topic
 * page stays scannable.
 */
export function Fail({
  name,
  tempting,
  children,
}: {
  name: string;
  tempting: string;
  children: ReactNode;
}) {
  return (
    <details className="group/fail rounded-lg border border-pitfall-border bg-pitfall-bg">
      <summary className="flex cursor-pointer list-none flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-3 select-none marker:content-none">
        <span aria-hidden className="text-pitfall transition-transform group-open/fail:rotate-90">
          ▸
        </span>
        <span className="font-semibold text-pitfall">{name}</span>
        <span className="font-mono text-[11px] text-fg-faint">
          tempting: <span className="text-fg-muted">{tempting}</span>
        </span>
      </summary>
      <div className="border-t border-pitfall-border px-4 py-3 text-[14px] [&>*:first-child]:mt-0 [&>*:last-child]:mb-0">
        {children}
      </div>
    </details>
  );
}

export function Note({ children }: { children: ReactNode }) {
  return (
    <p className="my-4 border-l-2 border-pitfall pl-3 text-sm text-fg-muted [&>*:first-child]:mt-0">
      {children}
    </p>
  );
}

/* ------------------------------------------------------------------ *
 * Problem statement furniture — visible, this is what you attempt from.
 * ------------------------------------------------------------------ */

/** Input / Output / Limits, so a problem is actually well-posed. */
export function Spec({
  input,
  output,
  limits,
}: {
  input: string;
  output: string;
  limits?: string;
}) {
  const rows: [string, string][] = [
    ["Input", input],
    ["Output", output],
  ];
  if (limits) rows.push(["Limits", limits]);

  return (
    <dl className="my-4 grid grid-cols-[4.5rem_1fr] gap-x-3 gap-y-1.5 text-[13px]">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="font-mono text-[11px] tracking-wide text-fg-faint uppercase">{label}</dt>
          <dd className="m-0 text-fg-muted">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * The sample case. Visible — it is part of the question, not the answer.
 * Wrap a fenced ```text block; MDX drops `{...}` expressions that span a
 * blank line, so a fence is the only reliable way to keep the formatting.
 */
export function Example({
  children,
  label = "Example",
}: {
  children: ReactNode;
  label?: string;
}) {
  return (
    <div className="my-4 overflow-hidden rounded-md border border-border-base bg-bg-sunken">
      <p className="m-0 border-b border-border-base px-3.5 py-1.5 font-mono text-[10px] tracking-[0.08em] text-fg-faint uppercase">
        {label}
      </p>
      <div className="[&_figure]:m-0 [&_figure]:overflow-visible [&_figure]:rounded-none [&_figure]:border-0 [&_pre]:py-2.5">
        {children}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Base element overrides
 * ------------------------------------------------------------------ */

function Anchor({ href = "", ...rest }: React.ComponentProps<"a">) {
  if (href.startsWith("/")) return <Link href={href} {...rest} />;
  const external = href.startsWith("http");
  return <a href={href} {...(external && { target: "_blank", rel: "noreferrer" })} {...rest} />;
}

export const mdxComponents: MDXComponents = {
  a: Anchor,
  table: (props: React.ComponentProps<"table">) => (
    <div className="my-5 overflow-x-auto">
      <table {...props} />
    </div>
  ),
  Spec,
  Example,
  UseWhen,
  Crux,
  Hint,
  Logic,
  Code,
  Template,
  Rules,
  Rule,
  Fails,
  Fail,
  Note,
  Flow,
  Step,
  Breaks,
  Sequence,
  Msg,
  Event,
  Cluster,
  Broker,
  R,
  KafkaCluster,
  PartitionerDemo,
  RebalanceDemo,
  DbLab,
  IsolationLab,
  CommitCrash,
  VisibilityLab,
  Mermaid,
  VendingMachineDemo,
  EvictionDemo,
  RedisArchitecture,
  PacketJourney,
  DnsDemo,
  FdTableDemo,
  TcpDemo,
  CertChainDemo,
  RouteLookupDemo,
  LoadBalancerDemo,
  AddressTranslationDemo,
  SchedulerDemo,
  PageReplacementDemo,
  EncodingDemo,
  HashSlotDemo,
  PersistenceCrashDemo,
  JwtTamperDemo,
};
