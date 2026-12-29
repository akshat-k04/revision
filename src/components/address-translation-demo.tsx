"use client";

import { useState } from "react";

/* ------------------------------------------------------------------ *
 * <AddressTranslationDemo> — a toy MMU.
 *
 * 16-bit virtual addresses, 4 KB pages: the top 4 bits are the page
 * number (16 pages), the low 12 bits the offset. 8 physical frames,
 * a 4-entry TLB (LRU), and one page table per process. Switching
 * process flushes the TLB (no address-space tags in this toy).
 * ------------------------------------------------------------------ */

type Pid = "A" | "B";

export interface PTE {
  mapped: boolean; // false → no VMA here: segfault
  present: boolean; // false → on disk: page fault
  frame: number | null;
  writable: boolean;
  label: string;
}

interface TLBEntry {
  page: number;
  frame: number;
  writable: boolean;
  lastUsed: number;
}

interface FrameInfo {
  pid: Pid;
  page: number;
  loadedAt: number;
}

export interface MMUState {
  tables: Record<Pid, PTE[]>;
  frames: (FrameInfo | null)[];
  tlb: TLBEntry[];
  clock: number;
  hits: number;
  misses: number;
  faults: number;
}

export type StageKind = "ok" | "miss" | "fault" | "error";
export interface Stage {
  title: string;
  detail: string;
  kind: StageKind;
}

const N_FRAMES = 8;
const TLB_SIZE = 4;

function unmapped(): PTE {
  return { mapped: false, present: false, frame: null, writable: false, label: "" };
}

function makeTable(spec: Record<number, Partial<PTE> & { label: string }>): PTE[] {
  return Array.from({ length: 16 }, (_, i) =>
    spec[i] ? { mapped: true, present: false, frame: null, writable: true, ...spec[i] } : unmapped(),
  );
}

export function initialState(): MMUState {
  const tables: Record<Pid, PTE[]> = {
    A: makeTable({
      0: { label: "code", present: true, frame: 2, writable: false },
      1: { label: "data", present: true, frame: 5 },
      2: { label: "heap", present: false },
      3: { label: "heap", present: false },
      15: { label: "stack", present: true, frame: 7 },
    }),
    B: makeTable({
      0: { label: "code", present: true, frame: 1, writable: false },
      1: { label: "data", present: true, frame: 3 },
      2: { label: "heap", present: true, frame: 6 },
      15: { label: "stack", present: true, frame: 0 },
    }),
  };
  const frames: (FrameInfo | null)[] = Array(N_FRAMES).fill(null);
  let t = 0;
  (["A", "B"] as Pid[]).forEach((pid) =>
    tables[pid].forEach((e, page) => {
      if (e.present && e.frame !== null) frames[e.frame] = { pid, page, loadedAt: t++ };
    }),
  );
  return { tables, frames, tlb: [], clock: t, hits: 0, misses: 0, faults: 0 };
}

const hex = (n: number, w = 4) => "0x" + n.toString(16).toUpperCase().padStart(w, "0");

/** One memory access by `pid`. Returns the new state and the stages it went through. */
export function access(prev: MMUState, pid: Pid, vaddr: number, write: boolean) {
  const s: MMUState = structuredClone(prev);
  s.clock++;
  const page = vaddr >> 12;
  const offset = vaddr & 0xfff;
  const stages: Stage[] = [
    {
      title: "Split the address",
      detail: `${hex(vaddr)} → page ${page} (top 4 bits), offset ${hex(offset, 3)} (low 12 bits)`,
      kind: "ok",
    },
  ];
  const finish = (frame: number, writable: boolean) => {
    if (write && !writable) {
      stages.push({
        title: "Permission check — protection fault",
        detail: `Page ${page} is read-only (${s.tables[pid][page].label}). The CPU traps; the kernel sends SIGSEGV.`,
        kind: "error",
      });
      return { state: s, stages, paddr: null as number | null };
    }
    const paddr = (frame << 12) | offset;
    stages.push({
      title: "Physical address",
      detail: `frame ${frame} × 4096 + offset ${hex(offset, 3)} = ${hex(paddr)} → ${write ? "write" : "read"} goes to RAM (via the caches)`,
      kind: "ok",
    });
    return { state: s, stages, paddr };
  };

  const hit = s.tlb.find((e) => e.page === page);
  if (hit) {
    s.hits++;
    hit.lastUsed = s.clock;
    stages.push({ title: "TLB lookup — hit", detail: `page ${page} → frame ${hit.frame}, no memory reads needed`, kind: "ok" });
    return finish(hit.frame, hit.writable);
  }
  s.misses++;
  stages.push({ title: "TLB lookup — miss", detail: `page ${page} isn't cached; walk the page table in RAM`, kind: "miss" });

  const pte = s.tables[pid][page];
  if (!pte.mapped) {
    stages.push({
      title: "Page table — not mapped",
      detail: `Process ${pid} has nothing at page ${page}. Page fault → the kernel finds no mapping → SIGSEGV (segmentation fault).`,
      kind: "error",
    });
    return { state: s, stages, paddr: null as number | null };
  }
  if (!pte.present) {
    s.faults++;
    let frame = s.frames.indexOf(null);
    let evictNote = `free frame ${frame}`;
    if (frame === -1) {
      // evict the frame loaded longest ago (FIFO)
      frame = s.frames.reduce((best, f, i) => (f!.loadedAt < s.frames[best]!.loadedAt ? i : best), 0);
      const victim = s.frames[frame]!;
      const vpte = s.tables[victim.pid][victim.page];
      vpte.present = false;
      vpte.frame = null;
      if (victim.pid === pid) s.tlb = s.tlb.filter((e) => e.page !== victim.page);
      evictNote = `no free frame — evict process ${victim.pid}'s page ${victim.page} from frame ${frame} (oldest), mark its entry not-present`;
    }
    s.frames[frame] = { pid, page, loadedAt: s.clock };
    pte.present = true;
    pte.frame = frame;
    stages.push({
      title: "Page table — not present → page fault",
      detail: `The page is valid but on disk. CPU traps to the kernel: ${evictNote}; read the page from disk into frame ${frame}; set present = 1; retry the instruction.`,
      kind: "fault",
    });
  } else {
    stages.push({
      title: "Page table — present",
      detail: `entry ${page}: frame ${pte.frame}, ${pte.writable ? "read/write" : "read-only"}`,
      kind: "ok",
    });
  }
  // fill the TLB (LRU eviction)
  if (s.tlb.length >= TLB_SIZE) {
    const lru = s.tlb.reduce((a, b) => (b.lastUsed < a.lastUsed ? b : a));
    s.tlb = s.tlb.filter((e) => e !== lru);
  }
  s.tlb.push({ page, frame: pte.frame!, writable: pte.writable, lastUsed: s.clock });
  return finish(pte.frame!, pte.writable);
}

const PRESETS: { label: string; pid: Pid; addr: number; write: boolean }[] = [
  { label: "read data · 0x1A3C", pid: "A", addr: 0x1a3c, write: false },
  { label: "same page again · 0x1F00", pid: "A", addr: 0x1f00, write: false },
  { label: "touch heap · 0x2010", pid: "A", addr: 0x2010, write: true },
  { label: "unmapped · 0x5000", pid: "A", addr: 0x5000, write: false },
  { label: "write code · 0x0040", pid: "A", addr: 0x0040, write: true },
  { label: "B reads 0x1A3C", pid: "B", addr: 0x1a3c, write: false },
];

const BTN = "rounded-md border px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors";
const on = "border-accent bg-accent-soft text-accent";
const off = "border-border-strong text-fg-muted hover:text-fg";
const KIND: Record<StageKind, string> = {
  ok: "border-proof-border bg-proof-bg text-proof",
  miss: "border-insight-border bg-insight-bg text-insight",
  fault: "border-insight-border bg-insight-bg text-insight",
  error: "border-pitfall-border bg-pitfall-bg text-pitfall",
};

export function AddressTranslationDemo() {
  const [st, setSt] = useState<MMUState>(initialState);
  const [pid, setPid] = useState<Pid>("A");
  const [text, setText] = useState("1A3C");
  const [write, setWrite] = useState(false);
  const [last, setLast] = useState<{ stages: Stage[]; shown: number; vaddr: number; pid: Pid } | null>(null);
  const [flushNote, setFlushNote] = useState<string | null>(null);

  const parsed = /^(0x)?[0-9a-f]{1,4}$/i.test(text.trim()) ? parseInt(text.trim().replace(/^0x/i, ""), 16) : null;

  const switchTo = (p: Pid, base: MMUState = st) => {
    if (p === pid) return base;
    setPid(p);
    setFlushNote(`Context switch to process ${p}: CR3 now points at ${p}'s page table, and the TLB is flushed (${base.tlb.length} entries dropped).`);
    return { ...base, tlb: [] };
  };

  const run = (p: Pid, vaddr: number, w: boolean, stepwise: boolean) => {
    const base = switchTo(p);
    if (p === pid) setFlushNote(null);
    const r = access(base, p, vaddr, w);
    setSt(r.state);
    setLast({ stages: r.stages, shown: stepwise ? 1 : r.stages.length, vaddr, pid: p });
  };

  const table = st.tables[pid];
  const lastPage = last ? last.vaddr >> 12 : -1;

  return (
    <figure className="not-prose my-6 overflow-hidden rounded-xl border border-border-base bg-bg-raised text-[14px]">
      <figcaption className="border-b border-border-base px-4 py-2 font-mono text-[11px] font-semibold tracking-[0.06em] text-fg-muted uppercase">
        Virtual → physical · a toy MMU with 16 pages, 8 frames, a 4-entry TLB
      </figcaption>

      <div className="space-y-4 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[11px] font-semibold text-fg-faint uppercase">process</span>
          {(["A", "B"] as Pid[]).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => {
                setSt(switchTo(p));
                setLast(null);
              }}
              className={`${BTN} ${pid === p ? on : off}`}
            >
              {p}
            </button>
          ))}
          <span className="mx-1 h-4 w-px bg-border-base" />
          <label htmlFor="mmu-addr" className="font-mono text-[11px] font-semibold text-fg-faint uppercase">
            address 0x
          </label>
          <input
            id="mmu-addr"
            value={text}
            onChange={(e) => setText(e.target.value)}
            spellCheck={false}
            className="w-20 rounded-md border border-border-strong bg-bg px-2 py-1 font-mono text-[13px] text-fg outline-none focus:border-accent"
          />
          <button type="button" onClick={() => setWrite(false)} className={`${BTN} ${!write ? on : off}`}>
            read
          </button>
          <button type="button" onClick={() => setWrite(true)} className={`${BTN} ${write ? on : off}`}>
            write
          </button>
          <button type="button" disabled={parsed === null} onClick={() => run(pid, parsed!, write, true)} className={`${BTN} ${off} disabled:opacity-40`}>
            step
          </button>
          <button type="button" disabled={parsed === null} onClick={() => run(pid, parsed!, write, false)} className={`${BTN} ${off} disabled:opacity-40`}>
            run
          </button>
          <button
            type="button"
            onClick={() => {
              setSt(initialState());
              setPid("A");
              setLast(null);
              setFlushNote(null);
            }}
            className={`${BTN} ${off}`}
          >
            reset
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[11px] font-semibold text-fg-faint uppercase">try</span>
          {PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => {
                setText(p.addr.toString(16).toUpperCase().padStart(4, "0"));
                setWrite(p.write);
                run(p.pid, p.addr, p.write, false);
              }}
              className={`${BTN} ${off}`}
            >
              {p.write ? "✎ " : ""}
              {p.label}
            </button>
          ))}
        </div>

        {flushNote && <p className="m-0 rounded-md border border-insight-border bg-insight-bg px-3 py-2 text-[12.5px] text-insight">{flushNote}</p>}

        {last && (
          <ol className="m-0 list-none space-y-1.5 p-0">
            {last.stages.slice(0, last.shown).map((sg, i) => (
              <li key={i} className={`rounded-md border px-3 py-1.5 ${KIND[sg.kind]}`}>
                <div className="font-mono text-[11.5px] font-semibold">
                  {i + 1}. {sg.title}
                </div>
                <div className="text-[12.5px] leading-snug text-fg-muted">{sg.detail}</div>
              </li>
            ))}
            {last.shown < last.stages.length && (
              <li>
                <button type="button" onClick={() => setLast({ ...last, shown: last.shown + 1 })} className={`${BTN} ${on}`}>
                  next stage →
                </button>
              </li>
            )}
          </ol>
        )}

        <div className="grid gap-3 md:grid-cols-[1.3fr_1fr]">
          <div className="overflow-x-auto rounded-lg border border-border-base">
            <div className="bg-bg-sunken px-3 py-1.5 font-mono text-[10.5px] font-semibold text-fg-faint uppercase">
              page table · process {pid}
            </div>
            <table className="w-full border-collapse font-mono text-[11.5px]">
              <thead>
                <tr className="text-left text-[10px] text-fg-faint uppercase">
                  <th className="px-2 py-1 font-semibold">page</th>
                  <th className="px-2 py-1 font-semibold">region</th>
                  <th className="px-2 py-1 font-semibold">present</th>
                  <th className="px-2 py-1 font-semibold">frame</th>
                  <th className="px-2 py-1 font-semibold">perm</th>
                </tr>
              </thead>
              <tbody>
                {table.map((e, i) =>
                  e.mapped ? (
                    <tr key={i} className={`border-t border-border-base ${last && last.pid === pid && i === lastPage ? "bg-accent-soft" : ""}`}>
                      <td className="px-2 py-0.5 text-fg">{i}</td>
                      <td className="px-2 py-0.5 text-fg-muted">{e.label}</td>
                      <td className={`px-2 py-0.5 ${e.present ? "text-proof" : "text-insight"}`}>{e.present ? "1" : "0 · disk"}</td>
                      <td className="px-2 py-0.5 text-fg">{e.frame ?? "—"}</td>
                      <td className="px-2 py-0.5 text-fg-muted">{e.writable ? "rw" : "r-"}</td>
                    </tr>
                  ) : i === 4 ? (
                    <tr key={i} className="border-t border-border-base">
                      <td colSpan={5} className="px-2 py-0.5 text-fg-faint">
                        {pid === "A" ? "4–14" : "3–14"} · not mapped (any access → segfault)
                      </td>
                    </tr>
                  ) : null,
                )}
              </tbody>
            </table>
          </div>

          <div className="space-y-3">
            <div className="overflow-x-auto rounded-lg border border-border-base">
              <div className="bg-bg-sunken px-3 py-1.5 font-mono text-[10.5px] font-semibold text-fg-faint uppercase">TLB (4 entries, LRU)</div>
              <table className="w-full border-collapse font-mono text-[11.5px]">
                <tbody>
                  {Array.from({ length: TLB_SIZE }, (_, i) => st.tlb[i]).map((e, i) => (
                    <tr key={i} className="border-t border-border-base">
                      <td className="px-2 py-0.5 text-fg">{e ? `page ${e.page} → frame ${e.frame}` : <span className="text-fg-faint">empty</span>}</td>
                      <td className="px-2 py-0.5 text-fg-muted">{e ? (e.writable ? "rw" : "r-") : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="overflow-x-auto rounded-lg border border-border-base">
              <div className="bg-bg-sunken px-3 py-1.5 font-mono text-[10.5px] font-semibold text-fg-faint uppercase">physical RAM · 8 frames</div>
              <div className="grid grid-cols-4 gap-1 p-2">
                {st.frames.map((f, i) => (
                  <div
                    key={i}
                    className={`rounded border px-1.5 py-1 text-center font-mono text-[10.5px] ${
                      f ? (f.pid === pid ? "border-accent bg-accent-soft text-accent" : "border-border-strong text-fg-muted") : "border-dashed border-border-base text-fg-faint"
                    }`}
                  >
                    <div className="font-semibold">f{i}</div>
                    <div>{f ? `${f.pid}:p${f.page}` : "free"}</div>
                  </div>
                ))}
              </div>
            </div>
            <div className="font-mono text-[11px] text-fg-muted">
              TLB hits <b className="text-proof">{st.hits}</b> · misses <b className="text-insight">{st.misses}</b> · page faults{" "}
              <b className="text-pitfall">{st.faults}</b>
            </div>
          </div>
        </div>
      </div>
    </figure>
  );
}
