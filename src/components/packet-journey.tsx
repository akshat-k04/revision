"use client";

import { useState } from "react";

/* ------------------------------------------------------------------ *
 * <PacketJourney> — one HTTPS packet from a laptop to a server and the
 * reply back, hop by hop.
 *
 * At every hop it shows the full frame as nested layers (Ethernet › IP ›
 * TCP › data), highlights the fields that hop rewrote, and dims the layers
 * that device never reads. The point it makes visible: MAC addresses change
 * at every hop, IP addresses travel end to end (except through NAT), TTL
 * counts down, ports only change at NAT.
 *
 * Addresses come from documentation ranges (198.51.100.0/24, 203.0.113.0/24).
 * ------------------------------------------------------------------ */

type Field = "eth.src" | "eth.dst" | "ip.src" | "ip.dst" | "ip.ttl" | "tcp.src" | "tcp.dst";
type Layer = "L2" | "L3" | "L4" | "L7";

interface Hop {
  at: number; // index into NODES
  title: string;
  eth: [string, string];
  ip: [string, string, number];
  tcp: [string, string];
  data: string;
  changed: Field[];
  reads: Layer[];
  note: string;
  breaks: string;
}

const NODES = ["Laptop", "Home router", "ISP router", "Internet", "DC router", "Server"];

const LAPTOP = "3c:22:fb:10:aa:01";
const R_LAN = "a4:2b:b0:00:00:01";
const R_WAN = "a4:2b:b0:00:00:02";
const SERVER = "0c:c4:7a:55:00:10";
const REQ = "TLS record (encrypted GET /)";
const RES = "TLS record (encrypted 200 OK)";

const HOPS: Hop[] = [
  {
    at: 0,
    title: "The laptop builds the packet",
    eth: [LAPTOP, R_LAN],
    ip: ["192.168.1.20", "203.0.113.10", 64],
    tcp: ["52011", "443"],
    data: REQ,
    changed: [],
    reads: ["L2", "L3", "L4", "L7"],
    note:
      "The browser hands bytes to the kernel. TCP adds ports (a random ephemeral source port, destination 443), IP adds the two machine addresses, Ethernet adds MACs. 203.0.113.10 is not in the laptop's subnet 192.168.1.0/24, so the frame goes to the default gateway: its destination MAC is the router's, learned by ARP. The frame is addressed to the router; the packet inside is addressed to the server.",
    breaks:
      "The gateway doesn't answer ARP (router off, Wi-Fi dropped): no frame can be built, nothing leaves the laptop. The app sees a connect timeout or 'no route to host'.",
  },
  {
    at: 1,
    title: "Home router: forward, and NAT",
    eth: [R_WAN, "00:1b:54:7e:00:01"],
    ip: ["198.51.100.7", "203.0.113.10", 63],
    tcp: ["61002", "443"],
    data: REQ,
    changed: ["eth.src", "eth.dst", "ip.src", "ip.ttl", "tcp.src"],
    reads: ["L2", "L3", "L4"],
    note:
      "The frame is for this router, so it strips the Ethernet header and reads the IP destination. Its routing table sends everything non-local to the ISP. 192.168.1.20 is a private address the internet can't route back to, so NAT swaps the source to the router's public IP and picks a new source port, and remembers 61002 ↔ 192.168.1.20:52011. TTL drops by one. A fresh Ethernet header addresses the next link.",
    breaks:
      "The NAT mapping is forgotten — the connection sat idle past the router's timeout, or the table filled up. The server's reply arrives, matches no entry, and is dropped. The connection is dead and neither end knows yet.",
  },
  {
    at: 2,
    title: "ISP router: pick the next hop",
    eth: ["00:1b:54:7e:00:02", "00:90:0b:3c:00:01"],
    ip: ["198.51.100.7", "203.0.113.10", 62],
    tcp: ["61002", "443"],
    data: REQ,
    changed: ["eth.src", "eth.dst", "ip.ttl"],
    reads: ["L2", "L3"],
    note:
      "A plain router: read the IP destination, find the most specific matching prefix in the routing table, decrement TTL, re-wrap in a new frame for the next link. It never looks at ports or data. The IP addresses are untouched — they are the end-to-end addresses.",
    breaks:
      "The router's outgoing queue is full during congestion: the packet is dropped. IP does not resend it. TCP on the laptop notices the missing acknowledgement and retransmits — the request just got slower.",
  },
  {
    at: 3,
    title: "Across the internet (about 10 more routers)",
    eth: ["00:90:0b:3c:00:08", "00:90:0b:3c:00:09"],
    ip: ["198.51.100.7", "203.0.113.10", 52],
    tcp: ["61002", "443"],
    data: REQ,
    changed: ["eth.src", "eth.dst", "ip.ttl"],
    reads: ["L2", "L3"],
    note:
      "The same step, ten times over. Each network learned which prefixes its neighbours can reach from their BGP announcements, and hands the packet onward. Every hop: new MACs, TTL minus one, IP and TCP unchanged.",
    breaks:
      "A routing loop sends the packet in circles until TTL reaches 0; the router that sees 0 drops it and sends an ICMP 'time exceeded' back. A bad BGP announcement can make a whole company's prefixes unreachable from everywhere at once.",
  },
  {
    at: 4,
    title: "Data-center router: last hop",
    eth: ["00:90:0b:3c:00:0a", SERVER],
    ip: ["198.51.100.7", "203.0.113.10", 51],
    tcp: ["61002", "443"],
    data: REQ,
    changed: ["eth.src", "eth.dst", "ip.ttl"],
    reads: ["L2", "L3"],
    note:
      "203.0.113.10 is on a subnet this router is directly attached to, so there is no next router: it ARPs for the server's own MAC and delivers the frame straight to it.",
    breaks:
      "A firewall or cloud security group here doesn't allow port 443. It drops the packet silently — no reply at all — so the client retries the SYN and finally reports a connect timeout, not 'refused'.",
  },
  {
    at: 5,
    title: "Server: unwrap up to the process",
    eth: ["00:90:0b:3c:00:0a", SERVER],
    ip: ["198.51.100.7", "203.0.113.10", 51],
    tcp: ["61002", "443"],
    data: REQ,
    changed: [],
    reads: ["L2", "L3", "L4", "L7"],
    note:
      "The NIC accepts the frame (its MAC). The kernel strips Ethernet, checks the IP destination is one of its own addresses, strips IP, and uses the TCP header to find the socket: the one whose four values (198.51.100.7, 61002, 203.0.113.10, 443) match. The data lands in that socket's receive buffer, and the web server process reads it.",
    breaks:
      "Nothing is listening on port 443 (the process crashed or bound another port): the kernel answers with a TCP reset. The client gets 'connection refused' within one round trip — the machine is up, the program isn't.",
  },
  {
    at: 5,
    title: "Server sends the reply",
    eth: [SERVER, "00:90:0b:3c:00:0a"],
    ip: ["203.0.113.10", "198.51.100.7", 64],
    tcp: ["443", "61002"],
    data: RES,
    changed: ["eth.src", "eth.dst", "ip.src", "ip.dst", "ip.ttl", "tcp.src", "tcp.dst"],
    reads: ["L2", "L3", "L4", "L7"],
    note:
      "Source and destination swap. The server only ever saw the router's public address and port — it has no idea 192.168.1.20 exists. The reply may take a different path back; each packet is routed on its own.",
    breaks:
      "The server's outbound route or return firewall rule is wrong: the request arrived but replies never leave. From the client this looks exactly like the request being lost.",
  },
  {
    at: 1,
    title: "Home router: reverse the NAT",
    eth: [R_LAN, LAPTOP],
    ip: ["203.0.113.10", "192.168.1.20", 52],
    tcp: ["443", "52011"],
    data: RES,
    changed: ["eth.src", "eth.dst", "ip.dst", "ip.ttl", "tcp.dst"],
    reads: ["L2", "L3", "L4"],
    note:
      "After about a dozen hops the reply reaches the router's public address on port 61002. The NAT table says that belongs to 192.168.1.20:52011, so the router rewrites the destination back and sends the frame across the home network to the laptop's MAC.",
    breaks:
      "A packet arrives on a port with no NAT entry — e.g. a server trying to open a new connection to the laptop. There is no mapping, so it is dropped. This is why machines behind NAT can call out but can't be called.",
  },
  {
    at: 0,
    title: "Laptop: back to the browser",
    eth: [R_LAN, LAPTOP],
    ip: ["203.0.113.10", "192.168.1.20", 52],
    tcp: ["443", "52011"],
    data: RES,
    changed: [],
    reads: ["L2", "L3", "L4", "L7"],
    note:
      "The kernel matches the four values to the browser's socket and appends the bytes to its receive buffer. TCP acknowledges them; TLS decrypts them; HTTP parses the response. Across the whole trip, only the end machines ever looked inside the TCP payload.",
    breaks:
      "The reply carries more bytes than fit in one packet and one of them was lost. Everything after it waits in the buffer until the retransmission arrives, because TCP hands bytes to the app strictly in order.",
  },
];

const BTN = "rounded-md border px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors";

const LAYER_STYLE: Record<Layer, { name: string; border: string; text: string }> = {
  L2: { name: "Ethernet (L2)", border: "var(--fg-faint)", text: "var(--fg-muted)" },
  L3: { name: "IP (L3)", border: "var(--accent)", text: "var(--accent)" },
  L4: { name: "TCP (L4)", border: "var(--proof)", text: "var(--proof)" },
  L7: { name: "data (L7)", border: "var(--insight)", text: "var(--insight)" },
};

function Val({ label, value, hot }: { label: string; value: string | number; hot: boolean }) {
  return (
    <span className="inline-flex items-baseline gap-1 whitespace-nowrap">
      <span className="text-fg-faint">{label}</span>
      <span
        className={`rounded px-1 ${hot ? "bg-insight-bg font-semibold text-insight ring-1 ring-insight-border" : "text-fg"}`}
      >
        {value}
      </span>
    </span>
  );
}

function Box({
  layer,
  read,
  fields,
  children,
}: {
  layer: Layer;
  read: boolean;
  fields: React.ReactNode;
  children?: React.ReactNode;
}) {
  const s = LAYER_STYLE[layer];
  return (
    <div
      className="rounded-lg border-2 p-2 transition-opacity"
      style={{ borderColor: s.border, opacity: read ? 1 : 0.38 }}
    >
      <div className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-mono text-[10.5px] font-semibold tracking-wide uppercase" style={{ color: s.text }}>
          {s.name}
        </span>
        <span className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-[11.5px]">{fields}</span>
      </div>
      {children}
    </div>
  );
}

export function PacketJourney() {
  const [i, setI] = useState(0);
  const h = HOPS[i];
  const hot = (f: Field) => h.changed.includes(f);
  const reads = (l: Layer) => h.reads.includes(l);
  const replying = i >= 6;

  return (
    <figure className="not-prose my-6 overflow-hidden rounded-xl border border-border-base bg-bg-raised text-[14px]">
      <figcaption className="flex flex-wrap items-center justify-between gap-2 border-b border-border-base px-4 py-2">
        <span className="font-mono text-[11px] font-semibold tracking-[0.06em] text-fg-muted uppercase">
          One packet, hop by hop · step {i + 1} of {HOPS.length}
        </span>
        <span className="flex gap-1.5">
          <button
            type="button"
            onClick={() => setI(Math.max(0, i - 1))}
            disabled={i === 0}
            className={`${BTN} border-border-strong text-fg-muted hover:text-fg disabled:opacity-40`}
          >
            ← back
          </button>
          <button
            type="button"
            onClick={() => setI(Math.min(HOPS.length - 1, i + 1))}
            disabled={i === HOPS.length - 1}
            className={`${BTN} border-accent bg-accent-soft text-accent disabled:opacity-40`}
          >
            next hop →
          </button>
          <button type="button" onClick={() => setI(0)} className={`${BTN} border-border-strong text-fg-muted hover:text-fg`}>
            restart
          </button>
        </span>
      </figcaption>

      <div className="space-y-4 p-4">
        {/* the path */}
        <div className="overflow-x-auto">
          <ol className="m-0 flex min-w-[34rem] list-none items-center p-0">
            {NODES.map((n, k) => (
              <li key={n} className="flex flex-1 items-center last:flex-none">
                <button
                  type="button"
                  onClick={() => {
                    const target = HOPS.findIndex((x, idx) => x.at === k && (replying ? idx >= 6 : idx < 6));
                    if (target >= 0) setI(target);
                  }}
                  className={`rounded-md border px-2 py-1 text-center font-mono text-[11px] leading-tight font-semibold whitespace-nowrap ${
                    h.at === k ? "border-accent bg-accent-soft text-accent" : "border-border-strong text-fg-muted"
                  }`}
                >
                  {n}
                </button>
                {k < NODES.length - 1 && (
                  <span className="mx-1 flex-1 text-center font-mono text-[11px] text-fg-faint">
                    {replying ? "←" : "→"}
                  </span>
                )}
              </li>
            ))}
          </ol>
        </div>

        <div className="text-[15px] font-semibold text-fg">
          {replying && <span className="mr-2 rounded border border-border-strong px-1.5 py-px font-mono text-[10.5px] text-fg-muted uppercase">reply</span>}
          {h.title}
        </div>

        {/* the frame */}
        <Box
          layer="L2"
          read={reads("L2")}
          fields={
            <>
              <Val label="src MAC" value={h.eth[0]} hot={hot("eth.src")} />
              <Val label="dst MAC" value={h.eth[1]} hot={hot("eth.dst")} />
            </>
          }
        >
          <Box
            layer="L3"
            read={reads("L3")}
            fields={
              <>
                <Val label="src" value={h.ip[0]} hot={hot("ip.src")} />
                <Val label="dst" value={h.ip[1]} hot={hot("ip.dst")} />
                <Val label="TTL" value={h.ip[2]} hot={hot("ip.ttl")} />
              </>
            }
          >
            <Box
              layer="L4"
              read={reads("L4")}
              fields={
                <>
                  <Val label="src port" value={h.tcp[0]} hot={hot("tcp.src")} />
                  <Val label="dst port" value={h.tcp[1]} hot={hot("tcp.dst")} />
                </>
              }
            >
              <Box layer="L7" read={reads("L7")} fields={<span className="text-fg">{h.data}</span>} />
            </Box>
          </Box>
        </Box>

        <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] text-fg-faint">
          <span>
            <span className="rounded bg-insight-bg px-1 text-insight ring-1 ring-insight-border">highlighted</span> = rewritten at
            this hop
          </span>
          <span>faded layer = this device never reads it</span>
        </div>

        <p className="m-0 text-[13.5px] leading-relaxed text-fg-muted">{h.note}</p>

        <div className="rounded-md border border-pitfall-border bg-pitfall-bg px-3 py-2">
          <div className="font-mono text-[10px] font-semibold tracking-[0.08em] text-pitfall uppercase">Breaks here</div>
          <p className="m-0 mt-0.5 text-[13px] leading-relaxed text-fg-muted">{h.breaks}</p>
        </div>
      </div>
    </figure>
  );
}
