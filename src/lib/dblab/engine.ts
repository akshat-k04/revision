/* ------------------------------------------------------------------ *
 * A tiny, real storage engine for the Database Lab.
 *
 * Modelled on InnoDB: a clustered B+tree on the primary key holding the
 * rows, a secondary B+tree holding (city, id), a buffer pool, a redo log
 * (WAL), an undo log for MVCC, a lock manager with record / gap /
 * next-key / insert-intention locks, and page latches taken by crabbing.
 * A Postgres-style heap is kept alongside purely for contrast.
 *
 * Nothing here is drawn by hand: splits, latch order, lock conflicts,
 * deadlocks and visibility are all computed. Every operation narrates
 * itself into `steps`, each carrying a full snapshot of the engine.
 *
 * Operations are generators so two sessions can interleave: an operation
 * that must wait for a lock or a latch yields, and the scheduler resumes
 * it when the engine wakes that session.
 * ------------------------------------------------------------------ */

export type TxName = string;
export type IndexName = "PRIMARY" | "idx_city";
export type Iso = "READ UNCOMMITTED" | "READ COMMITTED" | "REPEATABLE READ";
export type Mode = "S" | "X";
export type Panel = "sessions" | "pipeline" | "PRIMARY" | "idx_city" | "pool" | "wal" | "locks" | "mvcc" | "pg" | "disk";

export interface Row {
  id: number;
  owner: string;
  city: string;
  balance: number;
}

type SKey = [string, number];
export type Key = number | SKey;

interface Rec {
  key: Key;
  row?: Row; // clustered index only: the current version of the row
  trxId: number; // DB_TRX_ID — who wrote this version
  rollPtr: number | null; // DB_ROLL_PTR — undo record holding the previous version
  deleted: boolean; // delete-mark
}

interface Node {
  id: string;
  index: IndexName;
  leaf: boolean;
  keys: Key[]; // internal: separators; child i holds keys < keys[i]
  children: string[];
  recs: Rec[];
  next: string | null;
  pageLsn: number;
}

interface UndoRec {
  no: number;
  tx: TxName;
  trxId: number;
  type: "insert" | "update" | "delete";
  id: number;
  before: Row | null;
  prevTrxId: number;
  prevRollPtr: number | null;
  prevDeleted: boolean;
}

interface WalRec {
  lsn: number;
  tx: TxName | "—";
  type: "INSERT" | "UPDATE" | "DELETE" | "COMMIT" | "ABORT" | "CLR" | "SPLIT" | "CHECKPOINT";
  page?: string;
  desc: string;
  id?: number;
  before?: Row | null;
  after?: Row | null;
}

export interface LockReq {
  id: number;
  index: IndexName;
  key: Key | "sup";
  tx: TxName;
  mode: Mode;
  rec: boolean; // covers the record
  gap: boolean; // covers the gap before the record
  ii: boolean; // insert intention
  granted: boolean;
}

interface ReadView {
  creator: number;
  ids: number[]; // trx ids active when the view was made
  up: number; // below this: visible
  low: number; // at or above this: invisible
}

interface Txn {
  name: TxName;
  trxId: number;
  iso: Iso;
  state: "active" | "waiting" | "committed" | "aborted";
  rv: ReadView | null;
  stmts: { sql: string; status: "running" | "done" | "waiting" | "failed"; result?: string }[];
  undo: number[];
  wrote: boolean;
}

interface PgTuple {
  ctid: string;
  id: number;
  row: Row;
  xmin: number;
  xmax: number | null;
  removed?: boolean;
}

export type Wait = { lock: LockReq } | { latch: string } | { pause: true };
export type Op<T = void> = Generator<Wait, T, void>;

export class DeadlockError extends Error {}

/* ---------------- snapshot types (what the UI draws) ---------------- */

export interface Vis {
  ok: boolean;
  why: string;
}

export interface View {
  trees: Record<IndexName, { name: IndexName; height: number; levels: NodeView[][] }>;
  pool: {
    capacity: number;
    frames: { page: string; pin: number; dirty: boolean; lsn: number; hl: boolean }[];
    stats: { hits: number; misses: number; reads: number; writes: number };
  };
  wal: { records: { lsn: number; tx: string; type: string; desc: string; hl: boolean; lost?: boolean }[]; flushed: number; checkpoint: number };
  locks: { id: number; res: string; kind: string; tx: string; granted: boolean; hl: boolean }[];
  waits: [string, string][];
  deadlock: string[] | null;
  txns: { name: string; trxId: number; iso: Iso; state: Txn["state"]; rv: ReadView | null; stmts: Txn["stmts"] }[];
  chains: { id: number; versions: { label: string; trxId: number; where: string; deleted: boolean; vis: Record<string, Vis> }[] }[];
  pg: { ctid: string; id: number; label: string; xmin: number; xmax: number | null; vis: Record<string, Vis>; removed: boolean }[];
  disk: { id: number; disk: string; mem: string }[] | null;
  pipeline: PipelineView | null;
  crashed: boolean;
}

export interface NodeView {
  id: string;
  leaf: boolean;
  keys: { label: string; hl: boolean; deleted: boolean }[];
  latches: { tx: string; mode: Mode }[];
  hl: boolean;
  next: string | null;
}

export interface PipelineView {
  stage: number; // 0 parse, 1 optimize, 2 execute, 3 return
  sql: string;
  parse?: string;
  plans?: { name: string; cost: number; chosen: boolean; note: string }[];
}

export interface Step {
  title: string;
  text: string;
  actor?: TxName;
  focus: Panel[];
  view: View;
}

/* ------------------------------------------------------------------ */

const LEAF_MAX = 3;
const INTERNAL_MAX = 2;

export function cmp(a: Key | "sup", b: Key | "sup"): number {
  if (a === "sup") return b === "sup" ? 0 : 1;
  if (b === "sup") return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  const [ac, ai] = a as SKey;
  const [bc, bi] = b as SKey;
  return ac < bc ? -1 : ac > bc ? 1 : ai - bi;
}

export function keyLabel(k: Key | "sup"): string {
  if (k === "sup") return "+∞";
  if (typeof k === "number") return String(k);
  return `${k[0]}·${Number.isFinite(k[1]) ? k[1] : "−∞"}`;
}

export const rowLabel = (r: Row | null | undefined) => (r ? `${r.owner}, ${r.city}, ₹${r.balance}` : "∅");

const clone = <T,>(x: T): T => structuredClone(x);

export interface EngineOpts {
  capacity?: number;
  warm?: boolean;
  pg?: boolean;
  watch?: number[];
  disk?: number[];
}

export const SEED: Row[] = [
  { id: 10, owner: "Asha", city: "Delhi", balance: 500 },
  { id: 20, owner: "Bilal", city: "Pune", balance: 300 },
  { id: 30, owner: "Chen", city: "Delhi", balance: 800 },
  { id: 40, owner: "Divya", city: "Mumbai", balance: 150 },
  { id: 50, owner: "Eshan", city: "Delhi", balance: 920 },
  { id: 60, owner: "Farah", city: "Goa", balance: 40 },
  { id: 70, owner: "Gopal", city: "Delhi", balance: 610 },
  { id: 80, owner: "Hina", city: "Pune", balance: 275 },
  { id: 90, owner: "Ivan", city: "Delhi", balance: 1200 },
  { id: 100, owner: "Jaya", city: "Mumbai", balance: 85 },
  { id: 110, owner: "Kabir", city: "Delhi", balance: 430 },
  { id: 120, owner: "Leela", city: "Pune", balance: 660 },
  // arrived later, out of key order — which is what leaves some pages full
  { id: 35, owner: "Meera", city: "Goa", balance: 330 },
  { id: 95, owner: "Nikhil", city: "Mumbai", balance: 720 },
];

const SEED_TRX = 90;

export class Engine {
  nodes = new Map<string, Node>();
  disk = new Map<string, Node>();
  roots: Record<IndexName, string> = { PRIMARY: "p1", idx_city: "s1" };
  private pageNo = { PRIMARY: 1, idx_city: 1 };

  capacity: number;
  frames: string[] = []; // MRU first
  pins = new Map<string, number>();
  dirty = new Set<string>();
  stats = { hits: 0, misses: 0, reads: 0, writes: 0 };

  wal: WalRec[] = [];
  flushed = 0;
  checkpoint = 0;
  lsn = 0;
  lostLsns: number[] = [];

  undo: UndoRec[] = [];
  txns = new Map<TxName, Txn>();
  status = new Map<number, "active" | "committed" | "aborted">([[SEED_TRX, "committed"]]);
  nextTrx = 101;

  locks: LockReq[] = [];
  private lockNo = 1;
  latches = new Map<string, { tx: TxName; mode: Mode }[]>();
  latchWaiters: { tx: TxName; page: string }[] = [];
  woken: TxName[] = [];
  deadlock: string[] | null = null;

  pg: PgTuple[] = [];
  pgOn: boolean;
  watch: number[];
  diskWatch: number[] | null;
  crashed = false;

  steps: Step[] = [];
  tracing = false;
  pipeline: PipelineView | null = null;
  private hlNodes = new Set<string>();
  private hlKeys = new Set<string>();
  private hlFrames = new Set<string>();
  private hlLsn = new Set<number>();
  private hlLocks = new Set<number>();

  constructor(opts: EngineOpts = {}) {
    this.capacity = opts.capacity ?? 8;
    this.pgOn = !!opts.pg;
    this.watch = opts.watch ?? [];
    this.diskWatch = opts.disk ?? null;

    this.nodes.set("p1", { id: "p1", index: "PRIMARY", leaf: true, keys: [], children: [], recs: [], next: null, pageLsn: 0 });
    this.nodes.set("s1", { id: "s1", index: "idx_city", leaf: true, keys: [], children: [], recs: [], next: null, pageLsn: 0 });
    for (const r of SEED) {
      this.rawInsert("PRIMARY", { key: r.id, row: { ...r }, trxId: SEED_TRX, rollPtr: null, deleted: false });
      this.rawInsert("idx_city", { key: [r.city, r.id], trxId: SEED_TRX, rollPtr: null, deleted: false });
    }
    SEED.forEach((r, i) => this.pg.push({ ctid: `(${Math.floor(i / 4)},${(i % 4) + 1})`, id: r.id, row: { ...r }, xmin: SEED_TRX, xmax: null }));
    for (const [id, n] of this.nodes) this.disk.set(id, clone(n));

    if (opts.warm) {
      // root + internal pages of both indexes are hot, as in any running server
      for (const idx of ["PRIMARY", "idx_city"] as IndexName[]) {
        const stack = [this.roots[idx]];
        while (stack.length) {
          const n = this.node(stack.pop()!);
          if (!n.leaf) {
            if (this.frames.length < this.capacity) this.frames.push(n.id);
            stack.push(...n.children);
          }
        }
      }
    }
  }

  /* ================================================================ *
   * B+tree primitives (no narration)
   * ================================================================ */

  node(id: string): Node {
    const n = this.nodes.get(id);
    if (!n) throw new Error(`no page ${id}`);
    return n;
  }

  private newPage(index: IndexName, leaf: boolean): Node {
    this.pageNo[index]++;
    const id = `${index === "PRIMARY" ? "p" : "s"}${this.pageNo[index]}`;
    const n: Node = { id, index, leaf, keys: [], children: [], recs: [], next: null, pageLsn: 0 };
    this.nodes.set(id, n);
    return n;
  }

  private childFor(n: Node, key: Key | "sup"): number {
    let i = 0;
    while (i < n.keys.length && cmp(key, n.keys[i]) >= 0) i++;
    return i;
  }

  /** root → leaf page ids for a key */
  path(index: IndexName, key: Key | "sup"): string[] {
    const out = [this.roots[index]];
    let n = this.node(out[0]);
    while (!n.leaf) {
      n = this.node(n.children[this.childFor(n, key)]);
      out.push(n.id);
    }
    return out;
  }

  height(index: IndexName) {
    return this.path(index, "sup").length;
  }

  leaves(index: IndexName): string[] {
    let n = this.node(this.roots[index]);
    while (!n.leaf) n = this.node(n.children[0]);
    const out: string[] = [];
    let cur: Node | null = n;
    while (cur) {
      out.push(cur.id);
      cur = cur.next ? this.node(cur.next) : null;
    }
    return out;
  }

  /** insert into a leaf, splitting upwards as needed; returns the pages created */
  private rawInsert(index: IndexName, rec: Rec): { created: string[]; splits: string[] } {
    const path = this.path(index, rec.key);
    const leaf = this.node(path[path.length - 1]);
    const pos = leaf.recs.findIndex((r) => cmp(rec.key, r.key) < 0);
    leaf.recs.splice(pos < 0 ? leaf.recs.length : pos, 0, rec);
    const created: string[] = [];
    const splits: string[] = [];
    if (leaf.recs.length <= LEAF_MAX) return { created, splits };

    // ---- split the leaf ----
    splits.push(leaf.id);
    let sepKey: Key;
    let left = leaf;
    let right: Node;
    if (path.length === 1) {
      // the root is a leaf: keep the root page number, move content into two new pages
      const a = this.newPage(index, true);
      const b = this.newPage(index, true);
      a.recs = leaf.recs.slice(0, 2);
      b.recs = leaf.recs.slice(2);
      a.next = b.id;
      created.push(a.id, b.id);
      leaf.leaf = false;
      leaf.recs = [];
      leaf.keys = [b.recs[0].key];
      leaf.children = [a.id, b.id];
      return { created, splits };
    }
    right = this.newPage(index, true);
    created.push(right.id);
    right.recs = left.recs.splice(2);
    right.next = left.next;
    left.next = right.id;
    sepKey = right.recs[0].key;

    // ---- push the separator up ----
    for (let level = path.length - 2; level >= 0; level--) {
      const parent = this.node(path[level]);
      const ci = parent.children.indexOf(left.id);
      parent.keys.splice(ci, 0, sepKey);
      parent.children.splice(ci + 1, 0, right.id);
      if (parent.keys.length <= INTERNAL_MAX) return { created, splits };

      splits.push(parent.id);
      const mid = Math.floor(parent.keys.length / 2);
      const upKey = parent.keys[mid];
      if (level === 0) {
        // root split: root page id stays, content moves down
        const a = this.newPage(index, false);
        const b = this.newPage(index, false);
        a.keys = parent.keys.slice(0, mid);
        a.children = parent.children.slice(0, mid + 1);
        b.keys = parent.keys.slice(mid + 1);
        b.children = parent.children.slice(mid + 1);
        created.push(a.id, b.id);
        parent.keys = [upKey];
        parent.children = [a.id, b.id];
        return { created, splits };
      }
      const sib = this.newPage(index, false);
      created.push(sib.id);
      sib.keys = parent.keys.slice(mid + 1);
      sib.children = parent.children.slice(mid + 1);
      parent.keys = parent.keys.slice(0, mid);
      parent.children = parent.children.slice(0, mid + 1);
      left = parent;
      right = sib;
      sepKey = upKey;
    }
    return { created, splits };
  }

  findRec(index: IndexName, key: Key): { leaf: Node; rec: Rec | undefined } {
    const p = this.path(index, key);
    const leaf = this.node(p[p.length - 1]);
    return { leaf, rec: leaf.recs.find((r) => cmp(r.key, key) === 0) };
  }

  /** the first record with key > k in the index (for gap / insert-intention locks) */
  nextKey(index: IndexName, k: Key): Key | "sup" {
    for (const id of this.leaves(index)) for (const r of this.node(id).recs) if (cmp(r.key, k) > 0) return r.key;
    return "sup";
  }

  /* ================================================================ *
   * buffer pool
   * ================================================================ */

  /** bring a page into the pool and pin it; returns a short description for narration */
  fix(page: string): string {
    this.hlFrames.add(page);
    const at = this.frames.indexOf(page);
    if (at >= 0) {
      this.frames.splice(at, 1);
      this.frames.unshift(page);
      this.stats.hits++;
      this.pins.set(page, (this.pins.get(page) ?? 0) + 1);
      return "buffer pool **hit**";
    }
    this.stats.misses++;
    let note = "";
    if (this.frames.length >= this.capacity) {
      const victim = [...this.frames].reverse().find((p) => !(this.pins.get(p) ?? 0));
      if (!victim) throw new Error("buffer pool full of pinned pages");
      if (this.dirty.has(victim)) note = `pool full — evicting **dirty** ${victim}: ${this.flushPage(victim)}`;
      else note = `pool full — evicted clean ${victim}, the least recently used`;
      this.frames.splice(this.frames.indexOf(victim), 1);
    }
    this.frames.unshift(page);
    this.stats.reads++;
    this.pins.set(page, (this.pins.get(page) ?? 0) + 1);
    return `buffer pool **miss** → read ${page} from disk${note ? ` (${note.trim().replace(/\.$/, "")})` : ""}`;
  }

  unfix(page: string) {
    this.pins.set(page, Math.max(0, (this.pins.get(page) ?? 1) - 1));
  }

  /** write a page to disk — first forcing the log up to the page's LSN (WAL rule) */
  flushPage(page: string): string {
    const n = this.node(page);
    let note = "";
    if (this.flushed < n.pageLsn) {
      note = `log first: flush redo up to LSN ${n.pageLsn} (WAL rule), then `;
      this.flushLog(n.pageLsn);
    }
    this.disk.set(page, clone(n));
    this.dirty.delete(page);
    this.stats.writes++;
    this.hlFrames.add(page);
    return `${note}write ${page} to disk`;
  }

  flushLog(upTo: number) {
    if (upTo > this.flushed) {
      for (const r of this.wal) if (r.lsn > this.flushed && r.lsn <= upTo) this.hlLsn.add(r.lsn);
      this.flushed = upTo;
    }
  }

  private dirtyPage(page: string, lsn: number) {
    const n = this.node(page);
    n.pageLsn = lsn;
    this.dirty.add(page);
    this.hlFrames.add(page);
  }

  /* ================================================================ *
   * redo log
   * ================================================================ */

  private log(r: Omit<WalRec, "lsn">): number {
    this.lsn++;
    this.wal.push({ ...r, lsn: this.lsn });
    this.hlLsn.add(this.lsn);
    return this.lsn;
  }

  /* ================================================================ *
   * latches — short, physical, protect a page while it is read or changed
   * ================================================================ */

  private latchFree(page: string, tx: TxName, mode: Mode) {
    const held = (this.latches.get(page) ?? []).filter((l) => l.tx !== tx);
    return held.every((l) => l.mode === "S" && mode === "S");
  }

  *latch(tx: TxName, page: string, mode: Mode): Op {
    while (!this.latchFree(page, tx, mode)) {
      this.latchWaiters.push({ tx, page });
      this.hlNodes.add(page);
      const holder = (this.latches.get(page) ?? []).map((l) => `${l.tx} (${l.mode})`).join(", ");
      this.setTx(tx, "waiting");
      this.step(`${tx} waits on a latch`, `${tx} needs an **${mode}-latch** on ${page}, but ${holder} holds one. A latch wait is short: it lasts only while the other thread is physically changing the page — not until its transaction commits.`, ["PRIMARY", "sessions"], tx);
      yield { latch: page };
      this.setTx(tx, "active");
    }
    const list = this.latches.get(page) ?? [];
    list.push({ tx, mode });
    this.latches.set(page, list);
  }

  unlatch(tx: TxName, page: string) {
    const list = (this.latches.get(page) ?? []).filter((l) => l.tx !== tx);
    this.latches.set(page, list);
    const waiting = this.latchWaiters.filter((w) => w.page === page);
    this.latchWaiters = this.latchWaiters.filter((w) => w.page !== page);
    for (const w of waiting) this.woken.push(w.tx);
  }

  private unlatchAll(tx: TxName) {
    for (const page of this.latches.keys()) if ((this.latches.get(page) ?? []).some((l) => l.tx === tx)) this.unlatch(tx, page);
  }

  /* ================================================================ *
   * locks — logical, held until commit, protect rows and gaps
   * ================================================================ */

  private resKey(index: IndexName, key: Key | "sup") {
    return `${index}:${keyLabel(key)}`;
  }

  private conflicts(held: LockReq, req: LockReq): boolean {
    if (held.tx === req.tx) return false;
    if (this.resKey(held.index, held.key) !== this.resKey(req.index, req.key)) return false;
    if (req.ii) return held.gap; // insert intention vs any gap-covering lock
    if (held.ii) return false;
    if (held.rec && req.rec && (held.mode === "X" || req.mode === "X")) return true;
    return false; // gap locks never conflict with each other
  }

  lockKind(l: LockReq): string {
    if (l.ii) return "INSERT INTENTION";
    if (l.rec && l.gap) return `${l.mode} next-key`;
    if (l.gap) return `${l.mode} gap`;
    return `${l.mode} record`;
  }

  /** acquire a lock, waiting (yielding) if needed; throws DeadlockError if waiting would deadlock */
  *lock(tx: TxName, spec: Omit<LockReq, "id" | "tx" | "granted">): Op<LockReq> {
    // an existing lock of ours already covers this request (never for insert intention: that's a different kind)
    const covered = spec.ii ? undefined : this.locks.find(
      (l) =>
        l.tx === tx &&
        l.granted &&
        !l.ii &&
        this.resKey(l.index, l.key) === this.resKey(spec.index, spec.key) &&
        (l.mode === "X" || spec.mode === "S") &&
        (l.rec || !spec.rec) &&
        (l.gap || !spec.gap),
    );
    if (covered) return covered;

    const req: LockReq = { ...spec, id: this.lockNo++, tx, granted: false };
    const blockers = this.locks.filter((l) => (l.granted || l.id < req.id) && this.conflicts(l, req));
    this.locks.push(req);
    this.hlLocks.add(req.id);
    if (!blockers.length) {
      req.granted = true;
      return req;
    }

    // would wait: check the wait-for graph for a cycle through us
    const cycle = this.findCycle(tx);
    if (cycle) {
      this.deadlock = cycle;
      this.locks = this.locks.filter((l) => l.id !== req.id);
      throw new DeadlockError(cycle.join(" → "));
    }
    this.setTx(tx, "waiting");
    const by = [...new Set(blockers.map((b) => b.tx))].join(", ");
    this.step(
      `${tx} waits for a lock`,
      `${tx} requests **${this.lockKind(req)}** on ${keyLabel(req.key)} (${req.index}), which conflicts with ${blockers
        .map((b) => `${b.tx}'s ${this.lockKind(b)}`)
        .join(", ")}. It is queued and ${tx} is suspended until ${by} commits or rolls back.`,
      ["locks", "sessions"],
      tx,
    );
    while (!req.granted) yield { lock: req };
    this.setTx(tx, "active");
    return req;
  }

  /** edges waiter → holder */
  waitEdges(): [string, string][] {
    const out: [string, string][] = [];
    for (const w of this.locks.filter((l) => !l.granted))
      for (const h of this.locks.filter((l) => (l.granted || l.id < w.id) && this.conflicts(l, w)))
        if (!out.some(([a, b]) => a === w.tx && b === h.tx)) out.push([w.tx, h.tx]);
    for (const w of this.latchWaiters)
      for (const h of this.latches.get(w.page) ?? []) if (h.tx !== w.tx) out.push([w.tx, h.tx]);
    return out;
  }

  private findCycle(start: TxName): string[] | null {
    // the new request is not in the graph yet: treat `start` as waiting on the conflicting holders
    const pending = this.locks[this.locks.length - 1];
    const edges = this.waitEdges().concat(
      this.locks.filter((l) => l !== pending && (l.granted || l.id < pending.id) && this.conflicts(l, pending)).map((l) => [start, l.tx] as [string, string]),
    );
    const seen = new Set<string>();
    const dfs = (n: string, path: string[]): string[] | null => {
      for (const [a, b] of edges) {
        if (a !== n) continue;
        if (b === start) return [...path, b];
        if (!seen.has(b)) {
          seen.add(b);
          const r = dfs(b, [...path, b]);
          if (r) return r;
        }
      }
      return null;
    };
    return dfs(start, [start]);
  }

  private releaseLocks(tx: TxName) {
    this.locks = this.locks.filter((l) => l.tx !== tx);
    for (const w of this.locks.filter((l) => !l.granted)) {
      const blocked = this.locks.some((l) => (l.granted || l.id < w.id) && l !== w && this.conflicts(l, w));
      if (!blocked) {
        w.granted = true;
        this.hlLocks.add(w.id);
        if (!this.woken.includes(w.tx)) this.woken.push(w.tx);
      }
    }
  }

  /* ================================================================ *
   * transactions and MVCC
   * ================================================================ */

  begin(name: TxName, iso: Iso = "REPEATABLE READ"): Txn {
    const t: Txn = { name, trxId: this.nextTrx++, iso, state: "active", rv: null, stmts: [], undo: [], wrote: false };
    this.txns.set(name, t);
    this.status.set(t.trxId, "active");
    return t;
  }

  tx(name: TxName) {
    const t = this.txns.get(name);
    if (!t) throw new Error(`no txn ${name}`);
    return t;
  }

  private setTx(name: TxName, s: Txn["state"]) {
    const t = this.txns.get(name);
    if (t && t.state !== "committed" && t.state !== "aborted") t.state = s;
  }

  stmt(tx: TxName, sql: string) {
    this.tx(tx).stmts.push({ sql, status: "running" });
  }

  endStmt(tx: TxName, result?: string, status: "done" | "failed" = "done") {
    const s = this.tx(tx).stmts.at(-1);
    if (s) {
      s.status = status;
      if (result !== undefined) s.result = result;
    }
  }

  /** the read view used by a consistent read: per statement under RC, per transaction under RR */
  readView(tx: TxName, fresh = false): ReadView {
    const t = this.tx(tx);
    if (t.rv && !fresh) return t.rv;
    const ids = [...this.status].filter(([id, s]) => s === "active" && id !== t.trxId).map(([id]) => id);
    const low = this.nextTrx;
    const rv: ReadView = { creator: t.trxId, ids, up: ids.length ? Math.min(...ids) : low, low };
    t.rv = rv;
    return rv;
  }

  visible(trxId: number, rv: ReadView): Vis {
    if (trxId === rv.creator) return { ok: true, why: "its own change" };
    if (trxId < rv.up) return { ok: true, why: `trx ${trxId} < up_limit ${rv.up}: committed before the view` };
    if (trxId >= rv.low) return { ok: false, why: `trx ${trxId} ≥ low_limit ${rv.low}: started after the view` };
    if (rv.ids.includes(trxId)) return { ok: false, why: `trx ${trxId} was active when the view was made` };
    return { ok: true, why: `trx ${trxId} had committed when the view was made` };
  }

  /** previous versions of a clustered record: [current, older, older …] */
  versions(rec: Rec): { row: Row | null; trxId: number; deleted: boolean; where: string }[] {
    const out = [{ row: rec.row ?? null, trxId: rec.trxId, deleted: rec.deleted, where: "page" }];
    let ptr = rec.rollPtr;
    while (ptr !== null) {
      const u = this.undo.find((x) => x.no === ptr);
      if (!u) break;
      out.push({ row: u.before, trxId: u.prevTrxId, deleted: u.prevDeleted || u.before === null, where: `undo #${u.no}` });
      ptr = u.prevRollPtr;
    }
    return out;
  }

  /** consistent read of one clustered record: walk the version chain to the version this view may see */
  consistentRead(tx: TxName, rec: Rec): { row: Row | null; trail: string[] } {
    const t = this.tx(tx);
    if (t.iso === "READ UNCOMMITTED") {
      return { row: rec.deleted ? null : (rec.row ?? null), trail: ["READ UNCOMMITTED: takes the newest version on the page, committed or not"] };
    }
    const rv = this.readView(tx);
    const trail: string[] = [];
    for (const v of this.versions(rec)) {
      const vis = this.visible(v.trxId, rv);
      trail.push(`${v.where} (trx ${v.trxId}): ${vis.ok ? "✓" : "✗"} ${vis.why}`);
      if (vis.ok) return { row: v.deleted ? null : v.row, trail };
    }
    return { row: null, trail };
  }

  /* ================================================================ *
   * narration
   * ================================================================ */

  step(title: string, text: string, focus: Panel[], actor?: TxName) {
    if (!this.tracing) return;
    this.steps.push({ title, text, focus, actor, view: this.snapshot() });
    this.hlNodes.clear();
    this.hlKeys.clear();
    this.hlFrames.clear();
    this.hlLsn.clear();
    this.hlLocks.clear();
  }

  hl(page: string, key?: Key) {
    this.hlNodes.add(page);
    if (key !== undefined) this.hlKeys.add(`${page}|${keyLabel(key)}`);
  }

  setPipeline(p: PipelineView | null) {
    this.pipeline = p ? clone(p) : null;
  }

  snapshot(): View {
    const trees = {} as View["trees"];
    for (const idx of ["PRIMARY", "idx_city"] as IndexName[]) {
      const levels: NodeView[][] = [];
      let level = [this.roots[idx]];
      while (level.length) {
        const nodes = level.map((id) => this.node(id));
        levels.push(
          nodes.map((n) => ({
            id: n.id,
            leaf: n.leaf,
            keys: (n.leaf ? n.recs.map((r) => r.key) : n.keys).map((k, i) => ({
              label: keyLabel(k),
              hl: this.hlKeys.has(`${n.id}|${keyLabel(k)}`),
              deleted: n.leaf ? n.recs[i].deleted : false,
            })),
            latches: [...(this.latches.get(n.id) ?? [])],
            hl: this.hlNodes.has(n.id),
            next: n.next,
          })),
        );
        level = nodes.flatMap((n) => n.children);
      }
      trees[idx] = { name: idx, height: levels.length, levels };
    }

    const active = [...this.txns.values()].filter((t) => t.state !== "committed" && t.state !== "aborted");
    const visFor = (trxId: number, deleted: boolean) => {
      const out: Record<string, Vis> = {};
      for (const t of active) {
        if (t.iso === "READ UNCOMMITTED") continue;
        if (!t.rv) continue;
        const v = this.visible(trxId, t.rv);
        out[t.name] = deleted && v.ok ? { ok: true, why: `${v.why} — a delete marker: the row is gone for ${t.name}` } : v;
      }
      return out;
    };

    const chains: View["chains"] = [];
    for (const id of this.watch) {
      const { rec } = this.findRec("PRIMARY", id);
      if (!rec) {
        chains.push({ id, versions: [] });
        continue;
      }
      chains.push({
        id,
        versions: this.versions(rec).map((v) => ({
          label: v.deleted ? "deleted" : rowLabel(v.row),
          trxId: v.trxId,
          where: v.where,
          deleted: v.deleted,
          vis: visFor(v.trxId, v.deleted),
        })),
      });
    }

    const pgVis = (tp: PgTuple): Record<string, Vis> => {
      const out: Record<string, Vis> = {};
      for (const t of active) {
        if (!t.rv) continue;
        const seesXmin =
          tp.xmin === t.trxId || (this.status.get(tp.xmin) === "committed" && this.visible(tp.xmin, t.rv).ok);
        if (!seesXmin) {
          out[t.name] = { ok: false, why: this.status.get(tp.xmin) === "aborted" ? `xmin ${tp.xmin} aborted` : `xmin ${tp.xmin} not visible` };
          continue;
        }
        const seesXmax =
          tp.xmax !== null && (tp.xmax === t.trxId || (this.status.get(tp.xmax) === "committed" && this.visible(tp.xmax, t.rv).ok));
        out[t.name] = seesXmax
          ? { ok: false, why: `deleted/updated by ${tp.xmax}, visible to it` }
          : { ok: true, why: tp.xmax === null ? `xmin ${tp.xmin} visible, no xmax` : `xmin visible; xmax ${tp.xmax} not visible` };
      }
      return out;
    };

    return {
      trees,
      pool: {
        capacity: this.capacity,
        frames: this.frames.map((p) => ({
          page: p,
          pin: this.pins.get(p) ?? 0,
          dirty: this.dirty.has(p),
          lsn: this.nodes.get(p)?.pageLsn ?? 0,
          hl: this.hlFrames.has(p),
        })),
        stats: { ...this.stats },
      },
      wal: {
        records: [
          ...this.wal.map((r) => ({ lsn: r.lsn, tx: r.tx, type: r.type, desc: r.desc, hl: this.hlLsn.has(r.lsn) })),
          ...(this.crashed ? this.lostLsns.map((lsn) => ({ lsn, tx: "?", type: "LOST", desc: "never reached disk", hl: false, lost: true })) : []),
        ].sort((a, b) => a.lsn - b.lsn),
        flushed: this.flushed,
        checkpoint: this.checkpoint,
      },
      locks: this.locks.map((l) => ({
        id: l.id,
        res: `${l.index} ${keyLabel(l.key)}`,
        kind: this.lockKind(l),
        tx: l.tx,
        granted: l.granted,
        hl: this.hlLocks.has(l.id),
      })),
      waits: this.waitEdges(),
      deadlock: this.deadlock,
      txns: [...this.txns.values()].map((t) => ({ name: t.name, trxId: t.trxId, iso: t.iso, state: t.state, rv: t.rv ? clone(t.rv) : null, stmts: clone(t.stmts) })),
      chains,
      pg: this.pgOn
        ? this.pg.map((tp) => ({
            ctid: tp.ctid,
            id: tp.id,
            label: rowLabel(tp.row),
            xmin: tp.xmin,
            xmax: tp.xmax,
            vis: tp.removed ? {} : pgVis(tp),
            removed: !!tp.removed,
          }))
        : [],
      disk: this.diskWatch
        ? this.diskWatch.map((id) => {
            const find = (map: Map<string, Node>) => {
              for (const n of map.values()) if (n.index === "PRIMARY" && n.leaf) for (const r of n.recs) if (r.key === id) return r.row ? `₹${r.row.balance}` : "∅";
              return "—";
            };
            return { id, disk: find(this.disk), mem: this.crashed ? "lost" : find(this.nodes) };
          })
        : null,
      pipeline: this.pipeline ? clone(this.pipeline) : null,
      crashed: this.crashed,
    };
  }

  /* ================================================================ *
   * operations
   * ================================================================ */

  /** descend an index with latch crabbing; leaves the leaf fixed and latched in `leafMode` */
  *descend(tx: TxName, index: IndexName, key: Key | "sup", leafMode: Mode, why: string): Op<string> {
    const path = this.path(index, key);
    let prev: string | null = null;
    const lines: string[] = [];
    for (let i = 0; i < path.length; i++) {
      const page = path[i];
      const isLeaf = i === path.length - 1;
      const io = this.fix(page);
      yield* this.latch(tx, page, isLeaf ? leafMode : "S");
      this.hl(page);
      if (prev) {
        this.unlatch(tx, prev);
        this.unfix(prev);
      }
      const n = this.node(page);
      if (isLeaf) lines.push(`**${page}** (leaf): ${io}; ${leafMode}-latch it.`);
      else {
        const ci = this.childFor(n, key);
        const rule = n.keys.length ? `${keyLabel(key)} vs separators [${n.keys.map((k) => keyLabel(k)).join(", ")}] → child ${n.children[ci]}` : "";
        lines.push(`**${page}** (${i === 0 ? "root" : "internal"}): ${io}; S-latch it${prev ? `, release ${prev}` : ""}. ${rule}.`);
      }
      prev = page;
    }
    this.step(
      `Descend ${index} to the leaf`,
      `${why}\n\n${lines.join("\n")}\n\n**Latch crabbing**: latch the child before releasing the parent, so no other thread can restructure the path in between — and hold at most two latches at a time.`,
      [index, "pool"],
      tx,
    );
    return path[path.length - 1];
  }

  private releaseLeaf(tx: TxName, page: string) {
    this.unlatch(tx, page);
    this.unfix(page);
  }

  /** SELECT … WHERE id = ? (consistent read, or a locking read with FOR UPDATE / FOR SHARE) */
  *selectById(tx: TxName, id: number, opts: { lock?: Mode; label?: string; quiet?: boolean } = {}): Op<Row | null> {
    const t = this.tx(tx);
    if (t.iso === "READ COMMITTED" && !opts.lock) this.readView(tx, true);
    const leaf = yield* this.descend(tx, "PRIMARY", id, "S", `Point lookup on the clustered index for id = ${id}.`);
    let rec = this.node(leaf).recs.find((r) => r.key === id);
    this.hl(leaf, id);

    if (opts.lock) {
      if (!rec) {
        this.releaseLeaf(tx, leaf);
        this.step(`No row ${id}`, `id ${id} isn't in the leaf.`, ["PRIMARY"], tx);
        return null;
      }
      // never wait for a lock while holding a latch
      this.releaseLeaf(tx, leaf);
      const l = yield* this.lock(tx, { index: "PRIMARY", key: id, mode: opts.lock, rec: true, gap: false, ii: false });
      rec = this.findRec("PRIMARY", id).rec;
      this.hl(this.findRec("PRIMARY", id).leaf.id, id);
      const row = rec && !rec.deleted ? clone(rec.row!) : null;
      this.step(
        `Locking read: ${this.lockKind(l)} on ${id}`,
        `A locking read (\`FOR ${opts.lock === "X" ? "UPDATE" : "SHARE"}\`) takes a **${this.lockKind(l)}** lock and reads the **newest committed** version — not a snapshot. Result: ${rowLabel(row)}.`,
        ["locks", "PRIMARY"],
        tx,
      );
      return row;
    }

    if (!rec) {
      this.releaseLeaf(tx, leaf);
      this.step(`No row ${id}`, `id ${id} isn't in the leaf, so the query returns nothing.`, ["PRIMARY"], tx);
      return null;
    }
    const { row, trail } = this.consistentRead(tx, rec);
    const rv = this.tx(tx).rv;
    this.releaseLeaf(tx, leaf);
    this.step(
      `Consistent read of ${id}`,
      `${opts.label ?? "No lock is taken"}: the row is read through ${tx}'s **read view**${rv ? ` (active trx [${rv.ids.join(", ") || "none"}], up_limit ${rv.up}, low_limit ${rv.low})` : ""}.\n\n${trail.map((l) => `• ${l}`).join("\n")}\n\nResult: **${rowLabel(row)}**.`,
      ["mvcc", "PRIMARY"],
      tx,
    );
    return row;
  }

  private writeUndo(tx: TxName, type: UndoRec["type"], id: number, rec: Rec | null): number {
    const t = this.tx(tx);
    const no = this.undo.length + 1;
    this.undo.push({
      no,
      tx,
      trxId: t.trxId,
      type,
      id,
      before: rec?.row ? clone(rec.row) : null,
      prevTrxId: rec?.trxId ?? t.trxId,
      prevRollPtr: rec?.rollPtr ?? null,
      prevDeleted: rec?.deleted ?? true,
    });
    t.undo.push(no);
    t.wrote = true;
    return no;
  }

  /** UPDATE accounts SET … WHERE id = ? */
  *update(tx: TxName, id: number, change: Partial<Row>, opts: { compute?: (r: Row) => Partial<Row> } = {}): Op<boolean> {
    const t = this.tx(tx);
    // current read: lock first, then read the newest version
    const leaf0 = yield* this.descend(tx, "PRIMARY", id, "X", `UPDATE finds id = ${id} on the clustered index (X-latch on the leaf: it will be modified).`);
    const exists = this.node(leaf0).recs.some((r) => r.key === id && !r.deleted);
    this.releaseLeaf(tx, leaf0);
    if (!exists) {
      this.step(`No row ${id}`, `Nothing to update.`, ["PRIMARY"], tx);
      return false;
    }
    const l = yield* this.lock(tx, { index: "PRIMARY", key: id, mode: "X", rec: true, gap: false, ii: false });
    this.step(
      `X lock on row ${id}`,
      `${tx} holds an **${this.lockKind(l)}** lock on id ${id} until it commits or rolls back. Other writers of this row will wait; plain readers won't — they use MVCC.`,
      ["locks"],
      tx,
    );

    const { leaf, rec } = this.findRec("PRIMARY", id);
    if (!rec) return false;
    this.fix(leaf.id);
    yield* this.latch(tx, leaf.id, "X");
    const before = clone(rec.row!);
    const delta = { ...change, ...(opts.compute ? opts.compute(before) : {}) };
    const after = { ...before, ...delta };

    const no = this.writeUndo(tx, "update", id, rec);
    this.step(
      `Undo record #${no}`,
      `Before touching the page, the **old version** (${rowLabel(before)}, written by trx ${rec.trxId}) is copied to the undo log as record #${no}. This is what lets other transactions keep reading the old value, and what a rollback restores.`,
      ["mvcc"],
      tx,
    );

    const lsn = this.log({ tx, type: "UPDATE", page: leaf.id, desc: `id ${id}: ${Object.entries(delta).map(([k, v]) => `${k}=${v}`).join(", ")}`, id, before, after });
    rec.row = after;
    rec.trxId = t.trxId;
    rec.rollPtr = no;
    this.dirtyPage(leaf.id, lsn);
    this.hl(leaf.id, id);
    this.step(
      `Change the page in memory`,
      `A redo record (LSN ${lsn}) describing the change is appended to the log buffer, then the row on ${leaf.id} is overwritten in the **buffer pool**: DB_TRX_ID = ${t.trxId}, DB_ROLL_PTR → undo #${no}. The page is now **dirty** — newer in memory than on disk. Nothing has been written to disk yet.`,
      ["PRIMARY", "wal", "pool", "mvcc"],
      tx,
    );
    this.releaseLeaf(tx, leaf.id);

    if (this.pgOn) {
      const old = this.pg.find((p) => p.id === id && p.xmax === null && this.status.get(p.xmin) !== "aborted");
      if (old) {
        old.xmax = t.trxId;
        const pageNo = Math.floor((this.pg.length) / 4);
        const ctid = `(${pageNo},${(this.pg.length % 4) + 1})`;
        this.pg.push({ ctid, id, row: clone(after), xmin: t.trxId, xmax: null });
        const hot = before.city === after.city && old.ctid.startsWith(`(${pageNo},`);
        this.step(
          `Meanwhile, in Postgres`,
          `Postgres doesn't overwrite. It sets **xmax = ${t.trxId}** on the old tuple ${old.ctid} and writes a **new tuple** ${ctid} with xmin = ${t.trxId}. Both stay in the table. ${
            hot
              ? "Same page and no indexed column changed → a HOT update: indexes need no new entry."
              : "Not a HOT update (new page or indexed column changed) → every index gets a new entry pointing at the new tuple."
          } Old tuples are removed later by VACUUM.`,
          ["pg"],
          tx,
        );
      }
    }

    if (before.city !== after.city) {
      // secondary index: delete-mark old entry, insert new one
      const { leaf: sl, rec: srec } = this.findRec("idx_city", [before.city, id]);
      if (srec) {
        srec.deleted = true;
        srec.trxId = t.trxId;
      }
      this.rawInsert("idx_city", { key: [after.city, id], trxId: t.trxId, rollPtr: null, deleted: false });
      const lsn2 = this.log({ tx, type: "UPDATE", page: sl.id, desc: `idx_city: mark (${before.city},${id}), add (${after.city},${id})` });
      this.dirtyPage(sl.id, lsn2);
      this.hl(sl.id, [before.city, id]);
      this.step(
        `Secondary index changes too`,
        `city changed, so idx_city can't be updated in place: the old entry (${before.city}·${id}) is **delete-marked** and a new entry (${after.city}·${id}) is inserted. Secondary entries carry no versions — a reader using this index must check the clustered record to know what it may see.`,
        ["idx_city", "wal"],
        tx,
      );
    }
    return true;
  }

  /** INSERT INTO accounts VALUES (…) */
  *insert(tx: TxName, row: Row, opts: { pauseAfterLatch?: boolean } = {}): Op<boolean> {
    const t = this.tx(tx);
    // 1. insert-intention lock on the gap the new key falls into
    const nk = this.nextKey("PRIMARY", row.id);
    const ii = yield* this.lock(tx, { index: "PRIMARY", key: nk, mode: "X", rec: false, gap: false, ii: true });
    this.step(
      `Insert-intention lock`,
      `id ${row.id} belongs in the gap before ${keyLabel(nk)}. ${tx} takes an **insert-intention** lock on that gap (${this.lockKind(ii)}): it doesn't block other inserts into the gap, but it must wait if anyone holds a **gap or next-key** lock there.`,
      ["locks"],
      tx,
    );

    // 2. optimistic descent: S latches down, X on the leaf
    const leaf = yield* this.descend(tx, "PRIMARY", row.id, "X", `INSERT of id ${row.id}: **optimistic** descent — S-latch internal pages, X-latch only the leaf, betting the leaf has room.`);
    if (opts.pauseAfterLatch) {
      this.step(`${tx} is mid-write on ${leaf}`, `${tx} holds the **X-latch** on ${leaf} while it modifies the page. (Paused here so another session can run.)`, ["PRIMARY"], tx);
      yield { pause: true };
    }
    const full = this.node(leaf).recs.length >= LEAF_MAX;
    if (this.node(leaf).recs.some((r) => r.key === row.id && !r.deleted)) {
      this.releaseLeaf(tx, leaf);
      this.step(`Duplicate key`, `id ${row.id} already exists: ERROR 1062 Duplicate entry.`, ["PRIMARY"], tx);
      return false;
    }

    let created: string[] = [];
    let splits: string[] = [];
    if (full) {
      this.releaseLeaf(tx, leaf);
      // pessimistic: X latch the whole path
      const path = this.path("PRIMARY", row.id);
      for (const p of path) {
        this.fix(p);
        yield* this.latch(tx, p, "X");
        this.hl(p);
      }
      this.step(
        `Leaf full → pessimistic retry`,
        `${leaf} already holds ${LEAF_MAX} records, so the insert must **split** it, which also changes its parent. The optimistic attempt is abandoned and the descent is redone with **X-latches on every page that may change** (${path.join(" → ")}). Splits are rare, so paying this only when needed keeps the common case cheap.`,
        ["PRIMARY"],
        tx,
      );
      const no = this.writeUndo(tx, "insert", row.id, null);
      const res = this.rawInsert("PRIMARY", { key: row.id, row: { ...row }, trxId: t.trxId, rollPtr: no, deleted: false });
      created = res.created;
      splits = res.splits;
      const lsn = this.log({ tx, type: "SPLIT", page: splits.join(","), desc: `split ${splits.join(", ")} → new ${created.join(", ")}` });
      for (const p of [...splits, ...created]) {
        this.dirtyPage(p, lsn);
        this.hl(p);
        if (!this.frames.includes(p)) {
          this.fix(p);
          this.unfix(p);
        }
      }
      const lsn2 = this.log({ tx, type: "INSERT", page: this.findRec("PRIMARY", row.id).leaf.id, desc: `id ${row.id}`, id: row.id, before: null, after: { ...row } });
      this.dirtyPage(this.findRec("PRIMARY", row.id).leaf.id, lsn2);
      this.hl(this.findRec("PRIMARY", row.id).leaf.id, row.id);
      for (const p of path) {
        this.unlatch(tx, p);
        this.unfix(p);
      }
      this.step(
        `Split ${splits.join(" and ")}`,
        `The ${LEAF_MAX + 1} records are divided between ${splits[0]} and new page${created.length > 1 ? "s" : ""} ${created.join(", ")}; the first key of the right half is pushed up as a separator${
          splits.length > 1 ? `, and that overflowed the parent too, so it split as well` : ""
        }. ${splits.includes(this.roots.PRIMARY) ? "The **root** split: InnoDB keeps the root's page number and moves its contents down into new pages, so the tree grows one level taller from the top. " : ""}All of it is redo-logged (LSN ${lsn}) so a crash can't leave a half-split tree. Latches released; undo #${no} records that this insert must be removed on rollback.`,
        ["PRIMARY", "wal", "pool"],
        tx,
      );
    } else {
      const no = this.writeUndo(tx, "insert", row.id, null);
      const lsn = this.log({ tx, type: "INSERT", page: leaf, desc: `id ${row.id}`, id: row.id, before: null, after: { ...row } });
      this.rawInsert("PRIMARY", { key: row.id, row: { ...row }, trxId: t.trxId, rollPtr: no, deleted: false });
      this.dirtyPage(leaf, lsn);
      this.hl(leaf, row.id);
      this.releaseLeaf(tx, leaf);
      this.step(
        `Write the record into ${leaf}`,
        `The leaf had room. Undo #${no} (an *insert* undo: "remove this on rollback"), redo record LSN ${lsn}, then the record is placed in key order on ${leaf} in the buffer pool. The page is dirty; the X-latch is released immediately — but the new row stays **locked** (implicitly, through its DB_TRX_ID) until ${tx} commits.`,
        ["PRIMARY", "wal", "pool"],
        tx,
      );
    }

    // the new record is locked by its inserter: implicit in InnoDB (via DB_TRX_ID), explicit here
    this.locks.push({ id: this.lockNo++, index: "PRIMARY", key: row.id, tx, mode: "X", rec: true, gap: false, ii: false, granted: true });
    if (ii.ii) this.locks = this.locks.filter((l) => l !== ii); // the insert-intention lock has done its job

    // secondary index
    const before = this.leaves("idx_city").length;
    const sres = this.rawInsert("idx_city", { key: [row.city, row.id], trxId: t.trxId, rollPtr: null, deleted: false });
    const sleaf = this.findRec("idx_city", [row.city, row.id]).leaf.id;
    const slsn = this.log({ tx, type: "INSERT", page: sleaf, desc: `idx_city (${row.city},${row.id})` });
    this.dirtyPage(sleaf, slsn);
    this.hl(sleaf, [row.city, row.id]);
    this.step(
      `Secondary index entry`,
      `idx_city gets (${row.city}, ${row.id}) in ${sleaf}${sres.splits.length ? ` — which split ${sres.splits.join(", ")} (${this.leaves("idx_city").length - before} new leaf)` : ""}. Every secondary index costs one more B+tree insert per row written. (InnoDB can defer this for pages not in memory — the *change buffer*.)`,
      ["idx_city", "wal"],
      tx,
    );
    if (this.pgOn) this.pg.push({ ctid: `(${Math.floor(this.pg.length / 4)},${(this.pg.length % 4) + 1})`, id: row.id, row: { ...row }, xmin: t.trxId, xmax: null });
    return true;
  }

  /** DELETE FROM accounts WHERE id = ? */
  *remove(tx: TxName, id: number): Op<boolean> {
    const t = this.tx(tx);
    yield* this.lock(tx, { index: "PRIMARY", key: id, mode: "X", rec: true, gap: false, ii: false });
    const { leaf, rec } = this.findRec("PRIMARY", id);
    if (!rec || rec.deleted) return false;
    this.fix(leaf.id);
    yield* this.latch(tx, leaf.id, "X");
    const no = this.writeUndo(tx, "delete", id, rec);
    const lsn = this.log({ tx, type: "DELETE", page: leaf.id, desc: `delete-mark id ${id}`, id, before: clone(rec.row!), after: null });
    rec.deleted = true;
    rec.trxId = t.trxId;
    rec.rollPtr = no;
    this.dirtyPage(leaf.id, lsn);
    this.hl(leaf.id, id);
    const s = this.findRec("idx_city", [rec.row!.city, id]);
    if (s.rec) s.rec.deleted = true;
    this.releaseLeaf(tx, leaf.id);
    this.step(
      `Delete-mark ${id}`,
      `DELETE doesn't remove the record. It sets the **delete-mark** on ${leaf.id} (and on the idx_city entry), stamps DB_TRX_ID = ${t.trxId}, and saves the old row as undo #${no}. Transactions whose read view predates this delete must still see the row — so it physically stays until **purge**.`,
      ["PRIMARY", "mvcc", "wal", "locks"],
      tx,
    );
    if (this.pgOn) {
      const tp = this.pg.find((p) => p.id === id && p.xmax === null);
      if (tp) {
        tp.xmax = t.trxId;
        this.step(`Meanwhile, in Postgres`, `The tuple ${tp.ctid} gets **xmax = ${t.trxId}**. Nothing moves; VACUUM reclaims it once no snapshot can see it.`, ["pg"], tx);
      }
    }
    return true;
  }

  /** a locking range scan: SELECT … WHERE id BETWEEN a AND b FOR UPDATE */
  *lockRange(tx: TxName, lo: number, hi: number): Op<number[]> {
    const t = this.tx(tx);
    const gapLocks = t.iso === "REPEATABLE READ";
    const leaf = yield* this.descend(tx, "PRIMARY", lo, "S", `Range scan id ${lo}…${hi} with FOR UPDATE: find the first key ≥ ${lo}, then walk right along the leaf chain.`);
    this.releaseLeaf(tx, leaf);
    const found: number[] = [];
    const taken: string[] = [];
    for (const pid of this.leaves("PRIMARY")) {
      for (const r of this.node(pid).recs) {
        if ((r.key as number) < lo) continue;
        const past = (r.key as number) > hi;
        if (past && !gapLocks) break;
        const l = yield* this.lock(tx, { index: "PRIMARY", key: r.key, mode: "X", rec: !past, gap: gapLocks, ii: false });
        taken.push(`${keyLabel(r.key)}: ${this.lockKind(l)}`);
        this.hl(pid, r.key);
        if (past) break;
        if (!r.deleted) found.push(r.key as number);
      }
      if (this.node(pid).recs.some((r) => (r.key as number) > hi)) break;
    }
    if (gapLocks && !this.leaves("PRIMARY").some((p) => this.node(p).recs.some((r) => (r.key as number) > hi))) {
      const l = yield* this.lock(tx, { index: "PRIMARY", key: "sup", mode: "X", rec: false, gap: true, ii: false });
      taken.push(`+∞: ${this.lockKind(l)}`);
    }
    this.step(
      `Locks on the scanned range`,
      gapLocks
        ? `Under **REPEATABLE READ** every record the scan touches gets a **next-key** lock — the record *and the gap before it* — and the first record past the range gets a **gap** lock. Nobody can insert a new key anywhere in ${lo}…${hi}: **no phantoms**.\n\n${taken.join("\n")}`
        : `Under **READ COMMITTED** only the matching records are locked — **record locks, no gap locks**. The gaps between them are open for inserts.\n\n${taken.join("\n")}`,
      ["locks", "PRIMARY"],
      tx,
    );
    return found;
  }

  /** COMMIT */
  *commit(tx: TxName): Op {
    const t = this.tx(tx);
    if (!t.wrote) {
      t.state = "committed";
      this.status.set(t.trxId, "committed");
      const had = this.locks.filter((l) => l.tx === tx).length;
      this.releaseLocks(tx);
      const woken = [...this.woken];
      this.step(
        `${tx} commits`,
        `${tx} wrote nothing, so there's no log to flush: commit just ends it, drops its read view${had ? `, and releases its ${had} lock${had === 1 ? "" : "s"}` : ""}.${woken.length ? ` ${woken.join(", ")} was waiting on one of them and now proceeds.` : ""}`,
        had ? ["sessions", "locks"] : ["sessions"],
        tx,
      );
      return;
    }
    const lsn = this.log({ tx, type: "COMMIT", desc: `trx ${t.trxId}` });
    this.flushLog(lsn);
    this.step(
      `${tx} commits: flush the log`,
      `A COMMIT record (LSN ${lsn}) is appended and the redo log is **fsync'd up to it**. That single sequential write is what makes the commit durable — the dirty data pages are *not* written now; if the server crashes, redo replays them. (\`innodb_flush_log_at_trx_commit=1\`. Concurrent commits share one fsync: *group commit*.)`,
      ["wal", "pool"],
      tx,
    );
    t.state = "committed";
    this.status.set(t.trxId, "committed");
    const had = this.locks.filter((l) => l.tx === tx).length;
    this.releaseLocks(tx);
    const woken = [...this.woken];
    this.step(
      `${tx} releases its locks`,
      `Only now are ${tx}'s ${had} lock${had === 1 ? "" : "s"} released — locks are held to the end of the transaction (strict two-phase locking).${woken.length ? ` ${woken.join(", ")} was waiting and is granted its lock.` : ""}`,
      ["locks", "sessions"],
      tx,
    );
  }

  /** ROLLBACK, or the victim of a deadlock */
  *rollback(tx: TxName, why = "ROLLBACK"): Op {
    const t = this.tx(tx);
    const restored: string[] = [];
    for (const no of [...t.undo].reverse()) {
      const u = this.undo.find((x) => x.no === no)!;
      const { leaf, rec } = this.findRec("PRIMARY", u.id);
      if (!rec) continue;
      const lsn = this.log({ tx, type: "CLR", page: leaf.id, desc: `undo #${no}: ${u.type === "insert" ? `remove ${u.id}` : `restore ${u.id}`}` });
      if (u.type === "insert") {
        leaf.recs = leaf.recs.filter((r) => r !== rec);
        const s = this.findRec("idx_city", [rec.row!.city, u.id]);
        if (s.rec) s.leaf.recs = s.leaf.recs.filter((r) => r !== s.rec);
        restored.push(`remove inserted ${u.id}`);
      } else {
        const city = rec.row?.city;
        rec.row = clone(u.before!);
        rec.trxId = u.prevTrxId;
        rec.rollPtr = u.prevRollPtr;
        rec.deleted = u.prevDeleted;
        if (city && u.before && city !== u.before.city) {
          const n = this.findRec("idx_city", [city, u.id]);
          if (n.rec) n.leaf.recs = n.leaf.recs.filter((r) => r !== n.rec);
          const o = this.findRec("idx_city", [u.before.city, u.id]);
          if (o.rec) o.rec.deleted = false;
        } else if (u.type === "delete") {
          const o = this.findRec("idx_city", [u.before!.city, u.id]);
          if (o.rec) o.rec.deleted = false;
        }
        restored.push(`restore ${u.id} → ${rowLabel(u.before)}`);
      }
      this.dirtyPage(leaf.id, lsn);
      this.hl(leaf.id, u.id);
    }
    if (this.pgOn) for (const tp of this.pg) if (tp.xmax === t.trxId) tp.xmax = null;
    this.log({ tx, type: "ABORT", desc: `trx ${t.trxId}` });
    t.state = "aborted";
    this.status.set(t.trxId, "aborted");
    this.releaseLocks(tx);
    this.unlatchAll(tx);
    this.latchWaiters = this.latchWaiters.filter((w) => w.tx !== tx);
    const woken = [...this.woken];
    this.step(
      `${tx} rolls back (${why})`,
      `Walk ${tx}'s undo records newest-first and apply them: ${restored.join("; ") || "nothing to undo"}. Each undo is itself logged (a *compensation* record, CLR) so a crash during rollback can't undo twice. Locks released${woken.length ? `; ${woken.join(", ")} can proceed` : ""}.${this.pgOn ? " In Postgres a rollback is nearly free: the aborted transaction's tuples are simply ignored by everyone." : ""}`,
      ["mvcc", "wal", "locks", "sessions"],
      tx,
    );
  }

  /** remove what no read view can need any more */
  purge() {
    const active = [...this.txns.values()].filter((t) => t.state === "active" || t.state === "waiting");
    const oldestView = Math.min(...active.map((t) => t.rv?.up ?? Infinity), this.nextTrx);
    const removed: string[] = [];
    for (const pid of this.leaves("PRIMARY")) {
      const n = this.node(pid);
      for (const r of [...n.recs]) {
        if (r.deleted && this.status.get(r.trxId) === "committed" && r.trxId < oldestView) {
          n.recs = n.recs.filter((x) => x !== r);
          removed.push(`record ${keyLabel(r.key)} from ${pid}`);
          this.hl(pid);
          const lsn = this.log({ tx: "—", type: "DELETE", page: pid, desc: `purge ${keyLabel(r.key)}` });
          this.dirtyPage(pid, lsn);
        }
      }
    }
    for (const pid of this.leaves("idx_city")) {
      const n = this.node(pid);
      const before = n.recs.length;
      n.recs = n.recs.filter((r) => !(r.deleted && this.status.get(r.trxId) === "committed" && r.trxId < oldestView));
      if (n.recs.length < before) removed.push(`${before - n.recs.length} idx_city entr${before - n.recs.length > 1 ? "ies" : "y"} from ${pid}`);
    }
    const kept = this.undo.length;
    this.undo = this.undo.filter((u) => !(this.status.get(u.trxId) === "committed" && u.trxId < oldestView));
    for (const pid of this.leaves("PRIMARY"))
      for (const r of this.node(pid).recs) if (r.rollPtr !== null && !this.undo.some((u) => u.no === r.rollPtr)) r.rollPtr = null;
    if (this.pgOn)
      for (const tp of this.pg)
        if (!tp.removed && tp.xmax !== null && this.status.get(tp.xmax) === "committed" && tp.xmax < oldestView) tp.removed = true;
    return { removed, undoFreed: kept - this.undo.length, oldestView };
  }

  /** take a checkpoint: flush every dirty page, then record how far redo can start from */
  takeCheckpoint() {
    const pages = [...this.dirty];
    const notes = pages.map((p) => this.flushPage(p));
    const lsn = this.log({ tx: "—", type: "CHECKPOINT", desc: "all dirty pages flushed" });
    this.flushLog(lsn);
    this.checkpoint = lsn;
    return notes;
  }

  /** power loss: memory gone, unflushed log gone, disk keeps what it had */
  crash() {
    this.lostLsns = this.wal.filter((r) => r.lsn > this.flushed).map((r) => r.lsn);
    this.wal = this.wal.filter((r) => r.lsn <= this.flushed);
    this.nodes = new Map([...this.disk].map(([k, v]) => [k, clone(v)]));
    this.frames = [];
    this.pins.clear();
    this.dirty.clear();
    this.locks = [];
    this.latches.clear();
    this.crashed = true;
    for (const t of this.txns.values())
      if (t.state !== "committed") {
        t.state = "aborted";
        this.status.set(t.trxId, "aborted");
      }
  }

  /** ARIES-style recovery, phase 1: redo history from the checkpoint */
  recoverRedo(): { redone: string[]; skipped: string[] } {
    this.crashed = false;
    const redone: string[] = [];
    const skipped: string[] = [];
    for (const r of this.wal.filter((x) => x.lsn > this.checkpoint && x.id !== undefined && x.page)) {
      const page = this.nodes.get(r.page!.split(",")[0]);
      if (!page) continue;
      if (page.pageLsn >= r.lsn) {
        skipped.push(`LSN ${r.lsn} (${r.tx}, id ${r.id}): ${page.id} on disk already has page LSN ${page.pageLsn} ≥ ${r.lsn} → skip`);
        continue;
      }
      const rec = page.recs.find((x) => x.key === r.id);
      const had = page.pageLsn;
      if (rec && r.after) rec.row = clone(r.after);
      page.pageLsn = r.lsn;
      this.dirty.add(page.id);
      if (!this.frames.includes(page.id)) this.frames.unshift(page.id);
      redone.push(`LSN ${r.lsn} (${r.tx}, id ${r.id}): ${page.id} on disk has page LSN ${had} < ${r.lsn} → reapply → ${rowLabel(r.after)}`);
    }
    return { redone, skipped };
  }

  /** ARIES-style recovery, phase 2: undo every transaction without a COMMIT record */
  recoverUndo(): string[] {
    const winners = new Set(this.wal.filter((r) => r.type === "COMMIT").map((r) => r.tx));
    const undone: string[] = [];
    for (const r of [...this.wal].reverse()) {
      if (r.id === undefined || !r.page || winners.has(r.tx) || r.type === "CLR") continue;
      const page = this.nodes.get(r.page.split(",")[0]);
      const rec = page?.recs.find((x) => x.key === r.id);
      if (page && rec && r.before) {
        rec.row = clone(r.before);
        const lsn = this.log({ tx: r.tx, type: "CLR", page: page.id, desc: `recovery undo id ${r.id}` });
        page.pageLsn = lsn;
        this.dirty.add(page.id);
        if (!this.frames.includes(page.id)) this.frames.unshift(page.id);
        undone.push(`${r.tx} never committed → restore id ${r.id} to ${rowLabel(r.before)} (CLR LSN ${lsn})`);
        this.hlLsn.add(lsn);
      }
    }
    return undone;
  }
}

/* ================================================================== *
 * scheduler — runs a script of per-session actions, interleaving them
 * ================================================================== */

export type Action = { s: TxName; run: (e: Engine) => Op<unknown> } | { s: TxName; resume: true };

export function runScript(e: Engine, script: Action[]) {
  const gens = new Map<TxName, Op<unknown>>();
  const blocked = new Set<TxName>();
  const paused = new Set<TxName>();
  const pending = new Map<TxName, Action[]>();
  const dead = new Set<TxName>();

  const startNext = (s: TxName) => {
    const q = pending.get(s) ?? [];
    const a = q.shift();
    if (a && "run" in a) gens.set(s, a.run(e));
  };

  const drive = (s: TxName) => {
    while (gens.has(s) && !dead.has(s)) {
      let r: IteratorResult<Wait, unknown>;
      try {
        r = gens.get(s)!.next();
      } catch (err) {
        if (err instanceof DeadlockError) {
          gens.delete(s);
          pending.delete(s);
          dead.add(s);
          blocked.delete(s);
          e.endStmt(s, "ERROR 1213: Deadlock found — transaction rolled back", "failed");
          e.step(
            `Deadlock: ${err.message}`,
            `${s}'s new wait would close a **cycle** in the wait-for graph (${err.message}). Neither could ever proceed, so InnoDB picks a **victim** — usually the transaction that has done less work — and rolls it back with error 1213. Here that's ${s}. The application must catch the error and retry the transaction.`,
            ["locks", "sessions"],
            s,
          );
          const rb = e.rollback(s, "deadlock victim");
          while (!rb.next().done);
          e.deadlock = null;
          flushWoken();
          return;
        }
        throw err;
      }
      if (r.done) {
        gens.delete(s);
        startNext(s);
        continue;
      }
      const w = r.value;
      if ("pause" in w) {
        paused.add(s);
        return;
      }
      blocked.add(s);
      return;
    }
  };

  const flushWoken = () => {
    while (e.woken.length) {
      const s = e.woken.shift()!;
      if (blocked.has(s)) {
        blocked.delete(s);
        drive(s);
      }
    }
  };

  for (const a of script) {
    if (dead.has(a.s)) continue;
    if ("resume" in a) {
      paused.delete(a.s);
      drive(a.s);
    } else if (blocked.has(a.s) || paused.has(a.s) || gens.has(a.s)) {
      const q = pending.get(a.s) ?? [];
      q.push(a);
      pending.set(a.s, q);
    } else {
      gens.set(a.s, a.run(e));
      drive(a.s);
    }
    flushWoken();
  }
}
