"use client";

import { useState } from "react";

/* ------------------------------------------------------------------ *
 * <RedisArchitecture> — the inside of one Redis server, in three lanes:
 * the network side (sockets and buffers), the execution side (the one
 * thread that touches data), and the background (helper threads, the
 * forked child, disk and replicas).
 *
 * Click any box for what it is, why it exists and what breaks there.
 * "Follow a write" steps one request through the boxes; the I/O-threads
 * toggle shows which steps move off the main thread when they are on.
 * ------------------------------------------------------------------ */

type Lane = "network" | "main" | "background";

interface Part {
  id: string;
  lane: Lane;
  name: string;
  sub: string;
  what: string;
  why: string;
  breaks: string;
}

const PARTS: Part[] = [
  {
    id: "clients",
    lane: "network",
    name: "Clients",
    sub: "your services, with connection pools",
    what: "Each service keeps a small pool of long-lived TCP connections to Redis and reuses them for every request.",
    why: "Opening a TCP connection costs more than running a Redis command. Without a pool, connection setup would be the bottleneck.",
    breaks: "Pool too small or a slow Redis: requests queue inside your service waiting for a free connection and time out there, while Redis itself may be idle.",
  },
  {
    id: "listener",
    lane: "network",
    name: "Listening socket",
    sub: "accepts new connections",
    what: "One socket on the server port. When a new client connects, the main thread accepts it and creates a client record for it.",
    why: "Every connection needs its own state: buffers, the selected database, auth, and whether it is in a transaction or subscribed.",
    breaks: "Too many clients (the max-clients limit, or the OS file-descriptor limit): new connections are refused while existing ones keep working.",
  },
  {
    id: "multiplexer",
    lane: "network",
    name: "Event multiplexer",
    sub: "epoll (Linux) · kqueue (macOS/BSD)",
    what: "A kernel facility that watches thousands of sockets at once. One call tells Redis exactly which sockets have data to read or room to write.",
    why: "A thread per connection would need 10,000 threads for 10,000 clients — memory for each stack and constant switching between them. With a multiplexer, one thread can serve them all, touching only the sockets that are ready.",
    breaks: "Nothing here is slow by itself; the risk is downstream. If the thread is busy running one long command, ready sockets just wait.",
  },
  {
    id: "connection",
    lane: "network",
    name: "Per-client buffers",
    sub: "query buffer in · output buffer out",
    what: "Each client has an input (query) buffer where raw request bytes collect until a full command has arrived, and an output buffer where replies wait until the socket can take them.",
    why: "Network reads and writes come in arbitrary chunks. Buffers decouple 'bytes arrived' from 'a whole command is ready', and 'reply produced' from 'reply sent'.",
    breaks: "A slow reader — a subscriber or replica that can't keep up — makes its output buffer grow without bound. Redis enforces per-class output-buffer limits and disconnects the client when it passes them.",
  },
  {
    id: "iothreads",
    lane: "network",
    name: "I/O threads",
    sub: "optional · off by default",
    what: "Extra threads that do the socket work: read bytes, parse them into commands, and write replies back. They never touch the data.",
    why: "At very high request rates the main thread spends most of its time in read/write system calls, not in running commands. Moving that work to other cores raises throughput.",
    breaks: "They only help when the network side is the bottleneck. They cost extra CPU, and slow commands still block everyone because execution is still one thread.",
  },
  {
    id: "loop",
    lane: "main",
    name: "Event loop",
    sub: "the one thread that touches data",
    what: "A loop: ask the multiplexer which sockets are ready → handle them → run due timers → do end-of-iteration work → wait again. Every command runs inside this loop, one at a time.",
    why: "One thread means no locks on any data structure and no races: each command sees the data exactly as the previous one left it. That makes every single command atomic for free.",
    breaks: "Only one core runs commands, and one slow command — deleting a huge key, scanning every key — stalls every other client for its whole duration.",
  },
  {
    id: "dispatcher",
    lane: "main",
    name: "Command dispatch",
    sub: "lookup · checks · execute",
    what: "Finds the command in the command table, checks the argument count, the client's permissions and (in cluster mode) that this node owns the key, then runs it.",
    why: "Checks run before any data changes, so a rejected command has no side effects.",
    breaks: "A command that is legal but expensive on a big value passes every check. Nothing here protects you from cost — only from mistakes.",
  },
  {
    id: "evictor",
    lane: "main",
    name: "Memory guard (eviction)",
    sub: "runs before writes when over the limit",
    what: "If a memory limit is configured and usage is above it, Redis deletes keys chosen by the eviction policy before running a command that can grow memory — or refuses that command.",
    why: "RAM is the hard limit of an in-memory store. Something must decide what to forget, or the OS will kill the process.",
    breaks: "Wrong policy for the workload: a cache that refuses writes, or a primary store that silently loses keys. See Expiry and Eviction.",
  },
  {
    id: "keyspace",
    lane: "main",
    name: "Keyspace",
    sub: "one big hash table: key → value",
    what: "Every key in a database lives in one hash table, pointing at a typed value object (string, list, hash, set, sorted set, stream…).",
    why: "Every request starts by finding one key. A hash table makes that O(1) no matter how many keys there are.",
    breaks: "When it fills up it must grow. Redis grows it incrementally — two tables at once, moving a little on every operation — so no single command pays for a full resize.",
  },
  {
    id: "expires",
    lane: "main",
    name: "Expires table",
    sub: "key → deadline, only for keys with a TTL",
    what: "A second hash table holding the absolute expiry time of every key that has one. Keys without a TTL are simply absent from it.",
    why: "Expiry has to be checked on every lookup and sampled in the background. Keeping deadlines in their own table makes both cheap and lets keys without a TTL cost nothing.",
    breaks: "Expired keys are removed lazily or by sampling, not at the exact moment. For a while they still hold memory.",
  },
  {
    id: "cron",
    lane: "main",
    name: "Periodic tasks",
    sub: "a timer, about 10 times a second",
    what: "Housekeeping on the same thread: sample and delete expired keys, continue hash-table resizes, close idle clients, update stats, start snapshots when due.",
    why: "Some work belongs to nobody's request. Running it on a timer, in small time-boxed slices, keeps it from blocking commands for long.",
    breaks: "It shares the one thread. If expiry work can't keep up, expired keys pile up; if a command runs long, housekeeping is late too.",
  },
  {
    id: "propagation",
    lane: "main",
    name: "Propagation",
    sub: "copy each write outwards",
    what: "After a write runs, the same change is appended to the append-only-file buffer (if enabled) and to every replica's stream.",
    why: "Disk persistence and replicas both need the exact sequence of changes, in order. Producing it here, on the one thread, gives that order for free.",
    breaks: "It is copied, not confirmed: the client gets its reply before any replica or disk has the write. A crash at that moment loses it.",
  },
  {
    id: "bio",
    lane: "background",
    name: "Background threads",
    sub: "free memory · flush to disk · close files",
    what: "A few helper threads for slow, side-effect-only jobs: freeing the memory of huge deleted values, flushing the log file to disk, closing old files.",
    why: "Freeing a value with 10 million elements, or waiting for a disk flush, could take seconds. Handing it off keeps the main thread answering requests.",
    breaks: "If disk flushes fall behind, the main thread eventually waits for them to avoid unbounded loss — latency spikes that trace back to the disk.",
  },
  {
    id: "fork",
    lane: "background",
    name: "Forked child",
    sub: "snapshots and log rewrites",
    what: "To save a snapshot of the whole dataset, Redis forks: the child process gets a frozen view of memory and writes it to disk while the parent keeps serving.",
    why: "Writing gigabytes from the main thread would stop the server. Forking gives a consistent point-in-time copy without copying memory up front (pages are shared copy-on-write).",
    breaks: "The fork call itself pauses the parent briefly (longer for big datasets), and every page the parent writes during the save is duplicated — memory can nearly double under heavy writes.",
  },
  {
    id: "disk",
    lane: "background",
    name: "Disk files",
    sub: "snapshot file · append-only file",
    what: "Optional persistence: a periodic snapshot of the dataset, and/or a log of every write that can be replayed on restart.",
    why: "RAM is lost on restart. Without these, a restarted Redis comes back empty.",
    breaks: "Whatever was not yet in these files when the machine died is gone. How much depends on the settings — covered later under durability.",
  },
  {
    id: "replicas",
    lane: "background",
    name: "Replicas",
    sub: "other servers receiving the write stream",
    what: "Separate Redis servers that receive the propagated writes and apply them, staying a near-copy of this one.",
    why: "A standby for when this server dies, and extra capacity for reads.",
    breaks: "They are always slightly behind. A read from a replica can be stale, and a failover can lose the last writes — covered later under scaling.",
  },
];

interface TraceStep {
  part: string;
  text: string;
  io?: string; // replacement text when I/O threads are on
}

const TRACE: TraceStep[] = [
  { part: "clients", text: "Your service takes a pooled connection and sends a write for key cart:42." },
  { part: "multiplexer", text: "The kernel marks the socket readable. The loop's single wait call returns it, together with every other socket that is ready." },
  {
    part: "connection",
    text: "The main thread reads the bytes into this client's query buffer and parses them into a command.",
    io: "An I/O thread reads the bytes into the query buffer and parses them. The main thread is busy running other clients' commands meanwhile.",
  },
  { part: "loop", text: "The command is ready. The event loop runs it now — nothing else executes until it finishes." },
  { part: "dispatcher", text: "Look up the command, check arguments and permissions." },
  { part: "evictor", text: "Writes can grow memory: if usage is over the limit, keys are evicted first (or the write is refused)." },
  { part: "keyspace", text: "Find cart:42 in the keyspace and replace its value. Microseconds." },
  { part: "expires", text: "The write carried a TTL, so its deadline goes into the expires table." },
  { part: "propagation", text: "The change is appended to the append-only-file buffer (if that file is enabled) and to each replica's stream (if there are replicas)." },
  {
    part: "connection",
    text: "The reply is placed in the client's output buffer. Before the loop waits again, it writes the log buffer to the file (if enabled), then sends pending replies.",
    io: "The reply is placed in the output buffer. Before waiting again, the loop writes the log buffer (if enabled) to the file and hands pending replies to I/O threads to send.",
  },
  { part: "clients", text: "The reply arrives. Total server time: a few microseconds of execution, plus network." },
  { part: "replicas", text: "Asynchronously, after the reply: replicas apply the same write." },
  { part: "bio", text: "Asynchronously: if the append-only file is enabled, a background thread flushes it to disk — about once a second with the usual setting." },
];

const LANES: { id: Lane; title: string; thread: (io: boolean) => string }[] = [
  { id: "network", title: "Network side", thread: (io) => (io ? "main thread + I/O threads" : "main thread") },
  { id: "main", title: "Execution side", thread: () => "ONE thread — the only one that touches data" },
  { id: "background", title: "Background", thread: () => "helper threads · child process · other servers" },
];

const BTN = "rounded-md border px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors";

export function RedisArchitecture() {
  const [selected, setSelected] = useState("loop");
  const [step, setStep] = useState<number | null>(null);
  const [io, setIo] = useState(false);

  const active = step !== null ? TRACE[step].part : selected;
  const part = PARTS.find((p) => p.id === active)!;
  const visited = step !== null ? new Set(TRACE.slice(0, step).map((s) => s.part)) : new Set<string>();

  return (
    <figure className="not-prose my-6 overflow-hidden rounded-xl border border-border-base bg-bg-raised text-[14px]">
      <figcaption className="flex flex-wrap items-center justify-between gap-2 border-b border-border-base px-4 py-2">
        <span className="font-mono text-[11px] font-semibold tracking-[0.06em] text-fg-muted uppercase">
          Inside one Redis server
        </span>
        <span className="flex flex-wrap gap-1">
          <button
            type="button"
            onClick={() => setIo(!io)}
            className={`${BTN} ${io ? "border-accent bg-accent text-accent-fg" : "border-border-strong text-fg-muted hover:text-fg"}`}
          >
            I/O threads: {io ? "on" : "off"}
          </button>
          {step === null ? (
            <button type="button" onClick={() => setStep(0)} className={`${BTN} border-proof-border text-proof hover:bg-proof-bg`}>
              ▶ follow a write
            </button>
          ) : (
            <>
              <button type="button" onClick={() => setStep(Math.max(0, step - 1))} disabled={step === 0} className={`${BTN} border-border-strong text-fg disabled:opacity-40`}>
                ←
              </button>
              <button
                type="button"
                onClick={() => setStep(step + 1)}
                disabled={step === TRACE.length - 1}
                className={`${BTN} border-proof-border text-proof disabled:opacity-40`}
              >
                next {step + 1}/{TRACE.length}
              </button>
              <button type="button" onClick={() => setStep(null)} className={`${BTN} border-border-strong text-fg-muted hover:text-fg`}>
                stop
              </button>
            </>
          )}
        </span>
      </figcaption>

      <div className="grid gap-3 p-4 md:grid-cols-3">
        {LANES.map((lane) => (
          <section
            key={lane.id}
            className={`rounded-lg border p-2.5 ${lane.id === "main" ? "border-accent bg-accent-soft/30" : "border-border-base bg-bg"}`}
          >
            <h4 className="m-0 font-mono text-[11px] font-bold tracking-wide text-fg uppercase">{lane.title}</h4>
            <p className={`m-0 mb-2 font-mono text-[10.5px] ${lane.id === "main" ? "text-accent" : "text-fg-faint"}`}>{lane.thread(io)}</p>
            <div className="space-y-1.5">
              {PARTS.filter((p) => p.lane === lane.id).map((p) => {
                const isActive = p.id === active;
                const off = p.id === "iothreads" && !io;
                const lit = isActive || (step !== null && io && p.id === "iothreads" && TRACE[step].part === "connection" && TRACE[step].io);
                return (
                  <button
                    type="button"
                    key={p.id}
                    onClick={() => {
                      setStep(null);
                      setSelected(p.id);
                    }}
                    className={`block w-full rounded-md border px-2.5 py-1.5 text-left transition-colors ${
                      lit
                        ? "border-accent bg-accent text-accent-fg"
                        : visited.has(p.id)
                          ? "border-proof-border bg-proof-bg text-fg"
                          : off
                            ? "border-dashed border-border-base text-fg-faint"
                            : "border-border-strong bg-bg-raised text-fg hover:border-accent"
                    }`}
                  >
                    <b className="block text-[12.5px]">{p.name}</b>
                    <span className={`block font-mono text-[10.5px] ${lit ? "opacity-90" : "text-fg-faint"}`}>{p.sub}</span>
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>

      <div className="border-t border-border-base px-4 py-3">
        {step !== null && (
          <p className="m-0 mb-2 rounded-md border border-proof-border bg-proof-bg px-3 py-2 text-[13.5px] text-fg">
            <b className="font-mono text-proof">Step {step + 1}.</b> {io && TRACE[step].io ? TRACE[step].io : TRACE[step].text}
          </p>
        )}
        <h4 className="m-0 text-[15px] font-semibold text-fg">{part.name}</h4>
        <dl className="m-0 mt-1.5 grid gap-x-3 gap-y-1.5 text-[13px] sm:grid-cols-[4.5rem_1fr]">
          <dt className="font-mono text-[10.5px] font-semibold text-fg-faint uppercase">What</dt>
          <dd className="m-0 text-fg-muted">{part.what}</dd>
          <dt className="font-mono text-[10.5px] font-semibold text-proof uppercase">Why</dt>
          <dd className="m-0 text-fg-muted">{part.why}</dd>
          <dt className="font-mono text-[10.5px] font-semibold text-pitfall uppercase">Breaks</dt>
          <dd className="m-0 text-fg-muted">{part.breaks}</dd>
        </dl>
      </div>
    </figure>
  );
}
