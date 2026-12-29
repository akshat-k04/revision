"use client";

import { useState } from "react";

/* ------------------------------------------------------------------ *
 * <CertChainDemo> — how a TLS client verifies a server's certificate.
 *
 * Toggle what's broken; the checks run in the order a real client runs
 * them and stop at the first failure, showing roughly the error a client
 * would report. Everything after the failure is shown as "not reached".
 * ------------------------------------------------------------------ */

type Fault = "intermediate" | "root" | "expired" | "hostname" | "clock";

const FAULTS: { id: Fault; label: string }[] = [
  { id: "intermediate", label: "server forgets the intermediate" },
  { id: "root", label: "root not in client's trust store" },
  { id: "expired", label: "leaf certificate expired" },
  { id: "clock", label: "client clock is 2 years behind" },
  { id: "hostname", label: "client asks for shop.example.com" },
];

interface Check {
  title: string;
  ok: string;
  fails: (f: Set<Fault>) => string | null;
}

const CHECKS: Check[] = [
  {
    title: "Build the chain up to a root",
    ok: "leaf → intermediate (sent by the server) → root (found in the local trust store)",
    fails: (f) =>
      f.has("intermediate")
        ? "unable to get local issuer certificate — the leaf names an issuer the client has never seen, so no path to any root"
        : f.has("root")
          ? "self-signed certificate in chain / unknown authority — the chain ends at a root this client doesn't trust"
          : null,
  },
  {
    title: "Verify each signature",
    ok: "the root's key verifies the intermediate; the intermediate's key verifies the leaf",
    fails: () => null,
  },
  {
    title: "Check validity dates against the client's clock",
    ok: "every certificate is inside its not-before … not-after window",
    fails: (f) =>
      f.has("clock")
        ? "certificate is not yet valid — the leaf was issued after what the client believes 'now' is"
        : f.has("expired")
          ? "certificate has expired — the leaf's not-after date has passed"
          : null,
  },
  {
    title: "Match the hostname against the SAN list",
    ok: "api.example.com is listed in the leaf's Subject Alternative Names",
    fails: (f) =>
      f.has("hostname")
        ? "hostname mismatch — the leaf covers api.example.com and www.example.com, not shop.example.com"
        : null,
  },
  {
    title: "Check revocation",
    ok: "no CRL entry (or a fresh stapled 'good' answer) for this certificate",
    fails: () => null,
  },
  {
    title: "Proof of the private key (CertificateVerify)",
    ok: "the server's signature over this handshake checks out with the leaf's public key",
    fails: () => null,
  },
];

const BTN = "rounded-md border px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors";

function Cert({ name, sub, state }: { name: string; sub: string; state: "ok" | "bad" | "missing" }) {
  const tone =
    state === "ok"
      ? "border-proof-border bg-proof-bg"
      : state === "bad"
        ? "border-pitfall-border bg-pitfall-bg"
        : "border-dashed border-border-strong opacity-50";
  return (
    <div className={`rounded-lg border px-3 py-2 ${tone}`}>
      <div className="font-mono text-[12px] font-semibold text-fg">{name}</div>
      <div className="text-[12px] leading-snug text-fg-muted">{sub}</div>
    </div>
  );
}

export function CertChainDemo() {
  const [faults, setFaults] = useState<Set<Fault>>(new Set());
  const toggle = (id: Fault) => {
    const next = new Set(faults);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setFaults(next);
  };

  const failedAt = CHECKS.findIndex((c) => c.fails(faults) !== null);
  const results = CHECKS.map((c, i) => {
    if (failedAt >= 0 && i > failedAt) return { state: "skipped" as const, text: "not reached" };
    if (i === failedAt) return { state: "fail" as const, text: c.fails(faults) ?? "" };
    return { state: "pass" as const, text: c.ok };
  });

  return (
    <figure className="not-prose my-6 overflow-hidden rounded-xl border border-border-base bg-bg-raised text-[14px]">
      <figcaption className="flex flex-wrap items-center justify-between gap-2 border-b border-border-base px-4 py-2">
        <span className="font-mono text-[11px] font-semibold tracking-[0.06em] text-fg-muted uppercase">
          Verifying api.example.com&apos;s certificate
        </span>
        <button
          type="button"
          onClick={() => setFaults(new Set())}
          className={`${BTN} border-border-strong text-fg-muted hover:text-fg`}
        >
          fix everything
        </button>
      </figcaption>

      <div className="grid gap-4 p-4 md:grid-cols-[14rem_1fr]">
        <div className="space-y-3">
          <div className="font-mono text-[10.5px] font-semibold text-fg-faint uppercase">Break something</div>
          <div className="space-y-1.5">
            {FAULTS.map((f) => (
              <label key={f.id} className="flex cursor-pointer items-start gap-2 text-[13px] leading-snug text-fg-muted">
                <input
                  type="checkbox"
                  checked={faults.has(f.id)}
                  onChange={() => toggle(f.id)}
                  className="mt-0.5 accent-[var(--accent)]"
                />
                <span>{f.label}</span>
              </label>
            ))}
          </div>

          <div className="font-mono text-[10.5px] font-semibold text-fg-faint uppercase">The chain</div>
          <div className="space-y-1.5">
            <Cert
              name="Root CA"
              sub={faults.has("root") ? "not in this client's trust store" : "in the client's trust store"}
              state={faults.has("root") ? "bad" : "ok"}
            />
            <Cert
              name="Intermediate CA"
              sub={faults.has("intermediate") ? "not sent by the server" : "sent by the server"}
              state={faults.has("intermediate") ? "missing" : "ok"}
            />
            <Cert
              name="Leaf"
              sub={`SAN: api.example.com, www.example.com${faults.has("expired") ? " · expired" : ""}`}
              state={faults.has("expired") ? "bad" : "ok"}
            />
          </div>
        </div>

        <ol className="m-0 min-w-0 list-none space-y-2 p-0">
          {CHECKS.map((c, i) => {
            const r = results[i];
            const tone =
              r.state === "pass"
                ? "border-proof-border"
                : r.state === "fail"
                  ? "border-pitfall-border bg-pitfall-bg"
                  : "border-border-base opacity-45";
            const mark = r.state === "pass" ? "✓" : r.state === "fail" ? "✗" : "–";
            const markTone = r.state === "pass" ? "text-proof" : r.state === "fail" ? "text-pitfall" : "text-fg-faint";
            return (
              <li key={c.title} className={`rounded-lg border px-3 py-2 ${tone}`}>
                <div className="flex items-baseline gap-2">
                  <span className={`font-mono text-[13px] font-bold ${markTone}`}>{mark}</span>
                  <span className="text-[13.5px] font-semibold text-fg">
                    {i + 1}. {c.title}
                  </span>
                </div>
                <p className={`m-0 mt-0.5 pl-5 text-[12.5px] leading-snug ${r.state === "fail" ? "text-pitfall" : "text-fg-muted"}`}>
                  {r.text}
                </p>
              </li>
            );
          })}
          <li
            className={`rounded-lg border px-3 py-2 font-mono text-[12px] font-semibold ${
              failedAt < 0 ? "border-proof-border bg-proof-bg text-proof" : "border-pitfall-border bg-pitfall-bg text-pitfall"
            }`}
          >
            {failedAt < 0
              ? "handshake continues — the connection is encrypted and the server is who it claims to be"
              : "handshake aborted — the client sends an alert and closes the connection; no request is ever sent"}
          </li>
        </ol>
      </div>
    </figure>
  );
}
