"use client";

import { useState } from "react";

/* ------------------------------------------------------------------ *
 * <RouteLookupDemo> — longest prefix match on a real-looking routing
 * table: a cloud VM with Docker and a VPN route.
 *
 * Type or pick a destination; every route whose prefix contains it is
 * marked, and the most specific (longest prefix) wins.
 * ------------------------------------------------------------------ */

interface Route {
  prefix: string;
  via: string;
  why: string;
}

const ROUTES: Route[] = [
  { prefix: "0.0.0.0/0", via: "gateway 10.0.1.1 (to the internet, via the NAT gateway)", why: "default route — matches everything, least specific" },
  { prefix: "10.0.0.0/16", via: "gateway 10.0.1.1 (the rest of the cloud network)", why: "other subnets in this VPC" },
  { prefix: "10.0.1.0/24", via: "direct on eth0", why: "my own subnet — deliver straight to the machine" },
  { prefix: "10.0.9.0/24", via: "gateway 10.0.1.50 (VPN box to the office)", why: "a more specific route inside 10.0.0.0/16" },
  { prefix: "172.17.0.0/16", via: "direct on docker0", why: "containers on this host" },
];

const PRESETS = [
  { ip: "10.0.1.37", label: "a VM in my subnet" },
  { ip: "10.0.4.12", label: "a VM in another subnet" },
  { ip: "10.0.9.8", label: "an office machine" },
  { ip: "172.17.0.3", label: "a local container" },
  { ip: "142.250.183.14", label: "a public website" },
];

const BTN = "rounded-md border px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors";

function toInt(ip: string): number | null {
  const parts = ip.trim().split(".");
  if (parts.length !== 4) return null;
  let n = 0;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const v = Number(p);
    if (v > 255) return null;
    n = n * 256 + v;
  }
  return n;
}

function matches(ip: number, prefix: string): boolean {
  const [net, lenStr] = prefix.split("/");
  const len = Number(lenStr);
  const base = toInt(net)!;
  if (len === 0) return true;
  const size = 2 ** (32 - len); // addresses in the block
  return Math.floor(ip / size) === Math.floor(base / size);
}

function bits(ip: number, len: number) {
  const s = ip.toString(2).padStart(32, "0");
  return { net: s.slice(0, len), host: s.slice(len) };
}

export function RouteLookupDemo() {
  const [dest, setDest] = useState(PRESETS[2].ip);
  const ip = toInt(dest);
  const rows = ROUTES.map((r) => ({ ...r, len: Number(r.prefix.split("/")[1]), hit: ip !== null && matches(ip, r.prefix) }));
  const winner = rows.filter((r) => r.hit).sort((a, b) => b.len - a.len)[0];

  return (
    <figure className="not-prose my-6 overflow-hidden rounded-xl border border-border-base bg-bg-raised text-[14px]">
      <figcaption className="border-b border-border-base px-4 py-2 font-mono text-[11px] font-semibold tracking-[0.06em] text-fg-muted uppercase">
        Longest prefix match · a cloud VM at 10.0.1.20
      </figcaption>

      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <label className="font-mono text-[11px] font-semibold text-fg-faint uppercase" htmlFor="route-dest">
            destination
          </label>
          <input
            id="route-dest"
            value={dest}
            onChange={(e) => setDest(e.target.value)}
            spellCheck={false}
            className="w-40 rounded-md border border-border-strong bg-bg px-2 py-1 font-mono text-[13px] text-fg outline-none focus:border-accent"
          />
          {PRESETS.map((p) => (
            <button
              key={p.ip}
              type="button"
              onClick={() => setDest(p.ip)}
              className={`${BTN} ${dest === p.ip ? "border-accent bg-accent-soft text-accent" : "border-border-strong text-fg-muted hover:text-fg"}`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="overflow-x-auto rounded-lg border border-border-base">
          <table className="w-full border-collapse font-mono text-[12px]">
            <thead>
              <tr className="bg-bg-sunken text-left text-[10.5px] text-fg-faint uppercase">
                <th className="px-3 py-2 font-semibold">prefix</th>
                <th className="px-3 py-2 font-semibold">send via</th>
                <th className="px-3 py-2 font-semibold">contains it?</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const win = winner && r.prefix === winner.prefix;
                return (
                  <tr
                    key={r.prefix}
                    className={`border-t border-border-base align-top ${win ? "bg-proof-bg" : ""}`}
                  >
                    <td className={`px-3 py-1.5 whitespace-nowrap ${win ? "font-semibold text-proof" : "text-fg"}`}>{r.prefix}</td>
                    <td className="px-3 py-1.5 text-fg-muted">
                      {r.via}
                      <div className="text-[11px] text-fg-faint">{r.why}</div>
                    </td>
                    <td className="px-3 py-1.5 whitespace-nowrap">
                      {ip === null ? (
                        <span className="text-fg-faint">—</span>
                      ) : r.hit ? (
                        <span className={win ? "font-semibold text-proof" : "text-insight"}>
                          {win ? `yes · /${r.len} — most specific, wins` : `yes · /${r.len}`}
                        </span>
                      ) : (
                        <span className="text-fg-faint">no</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {ip === null ? (
          <p className="m-0 text-[13px] text-pitfall">Not an IPv4 address — four numbers 0–255 separated by dots.</p>
        ) : (
          winner && (
            <div className="space-y-1.5">
              <div className="overflow-x-auto font-mono text-[12px]">
                <span className="text-fg-faint">{dest.trim()} in binary: </span>
                <span className="rounded bg-proof-bg px-0.5 text-proof">{bits(ip, winner.len).net || "∅"}</span>
                <span className="text-fg-muted">{bits(ip, winner.len).host}</span>
              </div>
              <p className="m-0 text-[13px] leading-relaxed text-fg-muted">
                The first <b className="text-fg">{winner.len}</b> bits (highlighted) equal those of{" "}
                <b className="text-fg">{winner.prefix}</b>, and no route with a longer prefix also matches. So the packet
                goes <b className="text-fg">{winner.via}</b>.{" "}
                {winner.via.startsWith("direct")
                  ? "The destination is on a local network: the kernel ARPs for its MAC and sends the frame straight to it."
                  : "The destination is not local: the kernel ARPs for that gateway's MAC and hands the frame to it."}
              </p>
            </div>
          )
        )}
      </div>
    </figure>
  );
}
