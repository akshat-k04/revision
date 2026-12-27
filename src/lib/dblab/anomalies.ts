/* ------------------------------------------------------------------ *
 * A tiny two-session transaction simulator for the ACID page.
 *
 * It models just enough of InnoDB and Postgres to reproduce the classic
 * anomalies at each isolation level:
 *   - snapshots (per statement / per transaction) over committed versions
 *   - InnoDB: dirty reads in RU, locking reads that read the newest version,
 *     next-key (range) locks under RR/SERIALIZABLE, SERIALIZABLE = plain
 *     SELECTs become FOR SHARE, deadlock detection
 *   - Postgres: RU = RC, RC re-reads after waiting, RR/SER first-updater-wins
 *     (40001), SERIALIZABLE = SSI (abort on a read/write dependency cycle)
 * ------------------------------------------------------------------ */

export type Engine = "mysql" | "postgres";
export type Level = "RU" | "RC" | "RR" | "SER";
export type Sess = "T1" | "T2";
export const LEVELS: Level[] = ["RU", "RC", "RR", "SER"];
export const LEVEL_NAME: Record<Level, string> = {
  RU: "READ UNCOMMITTED",
  RC: "READ COMMITTED",
  RR: "REPEATABLE READ",
  SER: "SERIALIZABLE",
};
export const ENGINE_NAME: Record<Engine, string> = { mysql: "MySQL (InnoDB)", postgres: "PostgreSQL" };

type Data = Record<string, string | number>;
type Version = { ts: number; tx: string; data: Data | null };
type Pred = { text: string; test: (d: Data) => boolean };

type Op = { s: Sess; sql: string } & (
  | { kind: "begin" }
  | { kind: "read"; id: number; col: string; into: string; lock?: "update" }
  | { kind: "scan"; pred: Pred; into: string; lock?: "update" }
  | { kind: "update"; id: number; set: (cur: Data) => Data }
  | { kind: "insert"; id: number; data: Data }
  | { kind: "commit" }
  | { kind: "rollback" }
);

type Lock = { tx: Sess; mode: "S" | "X"; id?: number; range?: Pred };

type Tx = {
  name: Sess;
  status: "idle" | "active" | "committed" | "aborted";
  snap: number | null;
  /** the other transaction, if it was still running when the snapshot was taken */
  hides: Sess[];
  writes: Map<number, Data | null>;
  readIds: Set<number>;
  readPreds: Pred[];
  written: Map<number, Data>;
  commitTs?: number;
  blocked?: { op: Op; on: Sess };
  queue: Op[];
  error?: string;
};

export type Outcome = "ok" | "blocked" | "resumed" | "error" | "skipped" | "queued";

export type TableView = {
  name: string;
  cols: string[];
  rows: { id: number; committed: Data | null; pending: { tx: Sess; data: Data | null }[] }[];
};

export type SimEvent = {
  s: Sess;
  sql: string;
  outcome: Outcome;
  result?: string;
  note: string;
  table: TableView;
  locks: string[];
  txs: { name: Sess; status: Tx["status"]; snap: number | null; hides: Sess[]; waiting?: Sess }[];
};

export type Verdict = { kind: "anomaly" | "safe" | "abort"; short: string; text: string };

export type Scenario = {
  id: string;
  title: string;
  blurb: string;
  table: string;
  cols: string[];
  seed: Record<number, Data>;
  script: Op[];
  verdict: (r: SimResult) => Verdict;
};

export type SimResult = { events: SimEvent[]; vars: Record<Sess, Record<string, number>>; final: Map<number, Data>; aborted: Sess[] };

const other = (s: Sess): Sess => (s === "T1" ? "T2" : "T1");

class Sim {
  table = new Map<number, Version[]>();
  ts = 0;
  tx: Record<Sess, Tx>;
  locks: Lock[] = [];
  events: SimEvent[] = [];
  vars: Record<Sess, Record<string, number>> = { T1: {}, T2: {} };

  constructor(
    private sc: Scenario,
    private engine: Engine,
    private level: Level,
  ) {
    for (const [id, d] of Object.entries(sc.seed)) this.table.set(Number(id), [{ ts: 0, tx: "seed", data: d }]);
    const mk = (name: Sess): Tx => ({
      name,
      status: "idle",
      snap: null,
      hides: [],
      writes: new Map(),
      readIds: new Set(),
      readPreds: [],
      written: new Map(),
      queue: [],
    });
    this.tx = { T1: mk("T1"), T2: mk("T2") };
  }

  /* ---------------- visibility ---------------- */

  private eff(): Level {
    return this.engine === "postgres" && this.level === "RU" ? "RC" : this.level;
  }

  private latest(id: number): Data | null {
    const vs = this.table.get(id);
    return vs ? vs[vs.length - 1].data : null;
  }

  private at(id: number, ts: number): Data | null {
    const vs = this.table.get(id) ?? [];
    for (let k = vs.length - 1; k >= 0; k--) if (vs[k].ts <= ts) return vs[k].data;
    return null;
  }

  private view(t: Tx, id: number, mode: "dirty" | "current" | "snapshot"): Data | null {
    if (t.writes.has(id)) return t.writes.get(id)!;
    if (mode === "dirty") {
      const o = this.tx[other(t.name)];
      if (o.status === "active" && o.writes.has(id)) return o.writes.get(id)!;
    }
    return mode === "snapshot" ? this.at(id, t.snap!) : this.latest(id);
  }

  private ids(): number[] {
    const s = new Set<number>(this.table.keys());
    for (const t of Object.values(this.tx)) for (const id of t.writes.keys()) s.add(id);
    return [...s].sort((a, b) => a - b);
  }

  /* ---------------- locks ---------------- */

  private conflictRow(t: Sess, id: number, mode: "S" | "X"): Sess | undefined {
    const l = this.locks.find((l) => l.tx !== t && l.id === id && (mode === "X" || l.mode === "X"));
    return l?.tx;
  }

  private conflictInsert(t: Sess, d: Data): Lock | undefined {
    return this.locks.find((l) => l.tx !== t && l.range && l.range.test(d));
  }

  private addLock(l: Lock) {
    const has = this.locks.find((x) => x.tx === l.tx && x.id === l.id && x.range === l.range);
    if (has) {
      if (l.mode === "X") has.mode = "X";
    } else this.locks.push(l);
  }

  private release(t: Sess) {
    this.locks = this.locks.filter((l) => l.tx !== t);
  }

  /* ---------------- snapshot ---------------- */

  private record(op: Op, outcome: Outcome, note: string, result?: string) {
    const ids = this.ids();
    const table: TableView = {
      name: this.sc.table,
      cols: this.sc.cols,
      rows: ids.map((id) => ({
        id,
        committed: this.latest(id),
        pending: (["T1", "T2"] as Sess[])
          .filter((s) => this.tx[s].status === "active" && this.tx[s].writes.has(id))
          .map((s) => ({ tx: s, data: this.tx[s].writes.get(id)! })),
      })),
    };
    const locks = this.locks.map((l) => {
      if (l.range) {
        return this.engine === "mysql"
          ? `${l.tx} · ${l.mode} next-key locks on the scanned range (${l.range.text})`
          : `${l.tx} · SIREAD ${l.range.text}`;
      }
      return `${l.tx} · ${l.mode} lock on row id=${l.id}`;
    });
    const txs = (["T1", "T2"] as Sess[]).map((s) => ({
      name: s,
      status: this.tx[s].status,
      snap: this.tx[s].snap,
      hides: this.tx[s].hides,
      waiting: this.tx[s].blocked?.on,
    }));
    this.events.push({ s: op.s, sql: op.sql, outcome, note, result, table, locks, txs });
  }

  /* ---------------- execution ---------------- */

  run() {
    for (const op of this.sc.script) this.submit(op);
    return this;
  }

  private submit(op: Op) {
    const t = this.tx[op.s];
    if (t.blocked) {
      t.queue.push(op);
      this.record(op, "queued", `${op.s}'s session is still waiting on its previous statement — this one can't be sent yet.`);
      return;
    }
    if (t.status === "aborted") return this.skip(op);
    this.exec(op, false);
  }

  private skip(op: Op) {
    const t = this.tx[op.s];
    if (this.engine === "postgres") {
      if (op.kind === "commit") {
        this.record(op, "skipped", "COMMIT on an aborted transaction just ends it — Postgres replies ROLLBACK.", "ROLLBACK");
      } else {
        this.record(
          op,
          "error",
          "After any error Postgres refuses every statement until the transaction ends.",
          "ERROR: current transaction is aborted, commands ignored until end of transaction block",
        );
      }
    } else {
      this.record(
        op,
        "skipped",
        `${op.s} was already rolled back (${t.error}). Nothing to ${op.kind === "commit" ? "commit" : "run"} — the application has to retry the whole transaction from BEGIN.`,
      );
    }
  }

  /** returns false if the op blocked */
  private exec(op: Op, resumed: boolean): boolean {
    const t = this.tx[op.s];
    const lv = this.eff();
    const my = this.engine === "mysql";
    const outcome: Outcome = resumed ? "resumed" : "ok";

    if (op.kind !== "begin" && t.status === "idle") t.status = "active";

    // Postgres takes the RR/SER snapshot at the first statement of the transaction.
    const takeSnapPg = () => {
      if (!my && (lv === "RR" || lv === "SER") && t.snap === null && op.kind !== "begin") this.takeSnap(t);
    };

    switch (op.kind) {
      case "begin": {
        t.status = "active";
        const pgRu = !my && this.level === "RU" ? " Postgres has no READ UNCOMMITTED: it silently runs it as READ COMMITTED." : "";
        this.record(op, outcome, `Transaction starts at ${LEVEL_NAME[this.level]}. Nothing is read or locked yet.${pgRu}`);
        return true;
      }

      case "read":
      case "scan": {
        takeSnapPg();
        const locking = op.lock === "update" || (my && lv === "SER");
        let mode: "dirty" | "current" | "snapshot";
        let why: string;
        if (my) {
          if (locking) {
            mode = "current";
            why =
              op.lock === "update"
                ? "A **locking read** (FOR UPDATE) ignores the snapshot: it reads the **newest committed** version and X-locks it."
                : "SERIALIZABLE in InnoDB turns this plain SELECT into a locking `FOR SHARE` read: newest committed version, S locks.";
          } else if (lv === "RU") {
            mode = "dirty";
            why = "READ UNCOMMITTED reads the **newest version, committed or not**.";
          } else if (lv === "RC") {
            mode = "current";
            why = "READ COMMITTED: a **fresh snapshot for this statement** — everything committed before it started.";
          } else {
            mode = "snapshot";
            if (t.snap === null) {
              this.takeSnap(t);
              why = "REPEATABLE READ: this is the first read, so the **snapshot is taken now** and reused for the whole transaction.";
            } else why = "REPEATABLE READ: reads from the **snapshot taken at its first read** — later commits are invisible.";
          }
        } else {
          if (lv === "RC") {
            mode = "current";
            why = "READ COMMITTED: a **fresh snapshot for this statement**.";
          } else {
            mode = "snapshot";
            why =
              lv === "SER"
                ? "SERIALIZABLE (SSI): reads the transaction's snapshot and **records what it read** (SIREAD) — no blocking."
                : "REPEATABLE READ = snapshot isolation: reads the **snapshot taken at the transaction's first statement**.";
            if (op.lock === "update") why += " FOR UPDATE still uses that snapshot; it just locks the rows it returns.";
          }
        }

        // which rows, and locks needed
        const rowIds = op.kind === "read" ? [op.id] : this.ids().filter((id) => {
          const d = this.view(t, id, mode);
          return d !== null && op.pred.test(d);
        });
        const lockMode: "S" | "X" | null = my ? (locking ? (op.lock === "update" ? "X" : "S") : null) : op.lock === "update" ? "X" : null;
        if (lockMode) {
          for (const id of rowIds) {
            const h = this.conflictRow(op.s, id, lockMode);
            if (h) return this.block(op, h, `needs a ${lockMode} lock on row id=${id}, but ${h} holds an X lock until it ends → **waits**.`);
          }
        }
        // Postgres RR/SER: FOR UPDATE on a row changed since the snapshot → serialization failure
        if (!my && op.lock === "update" && (lv === "RR" || lv === "SER")) {
          for (const id of rowIds) {
            const vs = this.table.get(id) ?? [];
            if (vs[vs.length - 1].ts > t.snap!)
              return this.fail(op, "could not serialize access due to concurrent update", "40001", this.why40001(t, vs[vs.length - 1].tx, id));
          }
        }
        if (lockMode) {
          for (const id of rowIds) this.addLock({ tx: op.s, mode: lockMode, id });
          if (my && op.kind === "scan" && (lv === "RR" || lv === "SER")) this.addLock({ tx: op.s, mode: lockMode, range: op.pred });
          if (my && op.kind === "scan" && (lv === "RR" || lv === "SER"))
            why += " It also takes **next-key locks** on the scanned range, so nobody can insert into it.";
          if (my && op.kind === "scan" && lv === "RC") why += " READ COMMITTED takes **no gap locks** — inserts into the range are not blocked.";
        }
        for (const id of rowIds) t.readIds.add(id);
        if (op.kind === "scan") t.readPreds.push(op.pred);
        if (!my && lv === "SER" && op.kind === "scan" && !this.locks.some((l) => l.tx === op.s && l.range === op.pred))
          this.locks.push({ tx: op.s, mode: "S", range: op.pred });

        let value: number;
        let result: string;
        if (op.kind === "read") {
          const d = this.view(t, op.id, mode);
          value = Number(d?.[op.col] ?? NaN);
          result = `${op.col} = ${fmt(op.col, value)}`;
        } else {
          value = rowIds.length;
          result = `${value} row${value === 1 ? "" : "s"} (id ${rowIds.join(", ") || "—"})`;
        }
        this.vars[op.s][op.into] = value;
        this.record(op, outcome, why, result);
        return true;
      }

      case "update": {
        takeSnapPg();
        const h = this.conflictRow(op.s, op.id, "X");
        if (h) return this.block(op, h, `needs an X lock on row id=${op.id}, held by ${h} until it commits or rolls back → **waits**.`);
        if (!my && (lv === "RR" || lv === "SER") && !t.writes.has(op.id)) {
          const vs = this.table.get(op.id) ?? [];
          if (vs[vs.length - 1].ts > t.snap!)
            return this.fail(op, "could not serialize access due to concurrent update", "40001", this.why40001(t, vs[vs.length - 1].tx, op.id));
        }
        const base = t.writes.has(op.id) ? t.writes.get(op.id)! : this.latest(op.id)!;
        const next = op.set(base);
        t.writes.set(op.id, next);
        t.written.set(op.id, next);
        this.addLock({ tx: op.s, mode: "X", id: op.id });
        let note = `X-locks row id=${op.id} and writes a new, **uncommitted** version. Nobody else can change this row until ${op.s} ends.`;
        if (resumed && this.tx[other(op.s)].status === "aborted") {
          note = `${other(op.s)} was rolled back and its locks released, so the X lock is granted and the update goes through.`;
        } else if (resumed) {
          note = my
            ? `${other(op.s)} has finished, so the lock is granted. InnoDB's UPDATE always works on the **newest committed** row, whatever ${op.s}'s snapshot said — it writes its value over ${other(op.s)}'s.`
            : `${other(op.s)} has finished. Postgres READ COMMITTED **re-reads the newest version** after the wait and applies the UPDATE to it.`;
        }
        this.record(op, outcome, note, "1 row updated");
        return true;
      }

      case "insert": {
        takeSnapPg();
        const l = this.conflictInsert(op.s, op.data);
        if (l && my)
          return this.block(
            op,
            l.tx,
            `the new row falls in the range ${l.tx} has **next-key locked** (${l.range!.text}) → the insert-intention lock **waits** until ${l.tx} ends.`,
          );
        t.writes.set(op.id, op.data);
        t.written.set(op.id, op.data);
        this.addLock({ tx: op.s, mode: "X", id: op.id });
        this.record(
          op,
          outcome,
          resumed
            ? `${other(op.s)} has ended and released its range locks — the insert goes through now.`
            : my
              ? "Nothing locks this gap, so the row is inserted (uncommitted, X-locked)."
              : "Postgres never blocks an insert for a reader — the new tuple is written (uncommitted).",
          "1 row inserted",
        );
        return true;
      }

      case "commit": {
        if (!my && lv === "SER") {
          const o = this.tx[other(op.s)];
          if (o.status === "committed" && (t.snap === null || o.commitTs! > t.snap)) {
            const out = readsWrite(t, o);
            const inn = readsWrite(o, t);
            if (out && inn)
              return this.fail(
                op,
                "could not serialize access due to read/write dependencies among transactions",
                "40001",
                `SSI found a cycle: ${op.s} read rows ${o.name} wrote, and ${o.name} read rows ${op.s} wrote. No serial order explains both, so the second committer is aborted.`,
              );
          }
        }
        this.ts++;
        for (const [id, d] of t.writes) {
          const vs = this.table.get(id) ?? [];
          vs.push({ ts: this.ts, tx: op.s, data: d });
          this.table.set(id, vs);
        }
        t.writes.clear();
        t.status = "committed";
        t.commitTs = this.ts;
        const held = this.locks.some((l) => l.tx === op.s);
        this.release(op.s);
        this.record(
          op,
          outcome,
          t.written.size
            ? `Its versions become committed (visible to new snapshots)${held ? " and all its locks are released" : ""}.`
            : `Nothing written — the transaction just ends${held ? " and releases its locks" : ""}.`,
          "COMMIT",
        );
        this.wake(other(op.s));
        return true;
      }

      case "rollback": {
        t.writes.clear();
        t.status = "aborted";
        t.error = "ROLLBACK";
        this.release(op.s);
        this.record(op, outcome, "Its uncommitted versions are thrown away and its locks released — as if it never ran.", "ROLLBACK");
        this.wake(other(op.s));
        return true;
      }
    }
  }

  private takeSnap(t: Tx) {
    t.snap = this.ts;
    t.hides = (["T1", "T2"] as Sess[]).filter((s) => s !== t.name && this.tx[s].status === "active");
  }

  private why40001(t: Tx, writer: string, id: number): string {
    const running = t.hides.includes(writer as Sess) ? `${writer} was still running when ${t.name}'s snapshot was taken` : `${writer} committed after ${t.name}'s snapshot was taken`;
    return `${running}, so ${writer}'s new version of row id=${id} is **invisible** to ${t.name}. But an UPDATE can only change the **newest** version — and the version ${t.name} can see has already been replaced. Updating the newest one would overwrite a change ${t.name} never saw; REPEATABLE READ promised ${t.name} a frozen view, so Postgres refuses instead.`;
  }

  private block(op: Op, on: Sess, why: string): false {
    const t = this.tx[op.s];
    t.blocked = { op, on };
    const o = this.tx[on];
    if (o.blocked?.on === op.s) {
      // deadlock: the requester is the victim here
      t.blocked = undefined;
      this.record(op, "blocked", `${why} But ${on} is itself waiting for ${op.s} — a **deadlock**.`);
      const msg = this.engine === "mysql" ? "Deadlock found when trying to get lock; try restarting transaction" : "deadlock detected";
      const code = this.engine === "mysql" ? "1213" : "40P01";
      this.fail(
        op,
        msg,
        code,
        this.engine === "mysql"
          ? `InnoDB sees the cycle in the wait-for graph immediately and rolls one transaction back — here ${op.s}. ${on} gets its lock.`
          : `After deadlock_timeout (1 s) Postgres finds the cycle and aborts ${op.s}.`,
      );
      return false;
    }
    this.record(op, "blocked", why);
    return false;
  }

  private fail(op: Op, msg: string, code: string, extra?: string): false {
    const t = this.tx[op.s];
    t.writes.clear();
    t.status = "aborted";
    t.error = `ERROR ${code}`;
    t.blocked = undefined;
    this.release(op.s);
    const label = this.engine === "mysql" ? `ERROR ${code}: ${msg}` : `ERROR: ${msg} (SQLSTATE ${code})`;
    this.record(
      op,
      "error",
      `${extra ? extra + " " : ""}The whole transaction is rolled back; the application must **retry** it.`,
      label,
    );
    const q = t.queue.splice(0);
    for (const x of q) this.skip(x);
    this.wake(other(op.s));
    return false;
  }

  private wake(s: Sess) {
    const t = this.tx[s];
    if (!t.blocked) return;
    const { op } = t.blocked;
    t.blocked = undefined;
    if (!this.exec(op, true)) return;
    while (t.queue.length && !t.blocked) {
      const next = t.queue.shift()!;
      if (t.status === "aborted") this.skip(next);
      else if (!this.exec(next, true)) break;
    }
  }

  result(): SimResult {
    const final = new Map<number, Data>();
    for (const id of this.table.keys()) {
      const d = this.latest(id);
      if (d) final.set(id, d);
    }
    return {
      events: this.events,
      vars: this.vars,
      final,
      aborted: (["T1", "T2"] as Sess[]).filter((s) => this.tx[s].status === "aborted" && this.tx[s].error !== "ROLLBACK"),
    };
  }
}

function readsWrite(reader: Tx, writer: Tx): boolean {
  for (const [id, d] of writer.written) {
    if (reader.readIds.has(id)) return true;
    if (reader.readPreds.some((p) => p.test(d))) return true;
  }
  return false;
}

const fmt = (col: string, v: number) => (Number.isNaN(v) ? "—" : col === "balance" ? `₹${v}` : String(v));

export function simulate(sc: Scenario, engine: Engine, level: Level): SimResult {
  return new Sim(sc, engine, level).run().result();
}

/* ------------------------------------------------------------------ *
 * Scenarios
 * ------------------------------------------------------------------ */

const ACC = { 1: { owner: "Asha", balance: 500 } };

const amountOver100: Pred = { text: "amount > 100", test: (d) => Number(d.amount) > 100 };
const onCall: Pred = { text: "on_call = true", test: (d) => Number(d.on_call) === 1 };

export const ANOMALIES: Scenario[] = [
  {
    id: "dirty-read",
    title: "Dirty read",
    blurb: "T1 reads a change T2 has not committed — and T2 then rolls it back.",
    table: "accounts",
    cols: ["owner", "balance"],
    seed: ACC,
    script: [
      { s: "T2", kind: "begin", sql: "BEGIN;" },
      { s: "T2", kind: "update", id: 1, set: (d) => ({ ...d, balance: 0 }), sql: "UPDATE accounts SET balance = 0 WHERE id = 1;" },
      { s: "T1", kind: "begin", sql: "BEGIN;" },
      { s: "T1", kind: "read", id: 1, col: "balance", into: "r1", sql: "SELECT balance FROM accounts WHERE id = 1;" },
      { s: "T2", kind: "rollback", sql: "ROLLBACK;" },
      { s: "T1", kind: "read", id: 1, col: "balance", into: "r2", sql: "SELECT balance FROM accounts WHERE id = 1;" },
      { s: "T1", kind: "commit", sql: "COMMIT;" },
    ],
    verdict: (r) =>
      r.vars.T1.r1 === 0
        ? { kind: "anomaly", short: "dirty read", text: "T1 read **₹0** — a value that was never committed and then vanished when T2 rolled back. Any decision T1 made on it was based on fiction." }
        : { kind: "safe", short: "prevented", text: "T1 read **₹500** both times: T2's uncommitted change was invisible to it." },
  },
  {
    id: "non-repeatable",
    title: "Non-repeatable read",
    blurb: "T1 reads the same row twice; T2 commits a change in between.",
    table: "accounts",
    cols: ["owner", "balance"],
    seed: ACC,
    script: [
      { s: "T1", kind: "begin", sql: "BEGIN;" },
      { s: "T1", kind: "read", id: 1, col: "balance", into: "r1", sql: "SELECT balance FROM accounts WHERE id = 1;" },
      { s: "T2", kind: "begin", sql: "BEGIN;" },
      { s: "T2", kind: "update", id: 1, set: (d) => ({ ...d, balance: 400 }), sql: "UPDATE accounts SET balance = 400 WHERE id = 1;" },
      { s: "T2", kind: "commit", sql: "COMMIT;" },
      { s: "T1", kind: "read", id: 1, col: "balance", into: "r2", sql: "SELECT balance FROM accounts WHERE id = 1;" },
      { s: "T1", kind: "commit", sql: "COMMIT;" },
    ],
    verdict: (r) =>
      r.vars.T1.r1 !== r.vars.T1.r2
        ? { kind: "anomaly", short: "non-repeatable", text: `The same SELECT in one transaction returned **₹${r.vars.T1.r1}**, then **₹${r.vars.T1.r2}**.` }
        : { kind: "safe", short: "prevented", text: `Both reads returned **₹${r.vars.T1.r1}** — T1 kept reading its snapshot, even after T2 committed.` },
  },
  {
    id: "phantom",
    title: "Phantom read",
    blurb: "T1 counts rows in a range twice; T2 inserts a matching row in between. The last read is a locking read.",
    table: "orders",
    cols: ["customer", "amount"],
    seed: {
      1: { customer: "Asha", amount: 250 },
      2: { customer: "Ravi", amount: 120 },
      3: { customer: "Meera", amount: 80 },
      4: { customer: "Kabir", amount: 400 },
    },
    script: [
      { s: "T1", kind: "begin", sql: "BEGIN;" },
      { s: "T1", kind: "scan", pred: amountOver100, into: "c1", sql: "SELECT * FROM orders WHERE amount > 100;" },
      { s: "T2", kind: "begin", sql: "BEGIN;" },
      { s: "T2", kind: "insert", id: 5, data: { customer: "Dev", amount: 300 }, sql: "INSERT INTO orders VALUES (5, 'Dev', 300);" },
      { s: "T2", kind: "commit", sql: "COMMIT;" },
      { s: "T1", kind: "scan", pred: amountOver100, into: "c2", sql: "SELECT * FROM orders WHERE amount > 100;" },
      { s: "T1", kind: "scan", pred: amountOver100, into: "c3", lock: "update", sql: "SELECT * FROM orders WHERE amount > 100 FOR UPDATE;" },
      { s: "T1", kind: "commit", sql: "COMMIT;" },
    ],
    verdict: (r) => {
      const { c1, c2, c3 } = r.vars.T1;
      if (c1 !== c2) return { kind: "anomaly", short: "phantom", text: `The same query returned **${c1} rows, then ${c2}** — order 5 appeared out of nowhere.` };
      if (c1 !== c3)
        return {
          kind: "anomaly",
          short: "phantom on FOR UPDATE",
          text: `Plain SELECTs agreed (**${c1}** rows, the snapshot), but the **locking read** saw **${c3}** — it reads the newest committed data, not the snapshot. Classic InnoDB REPEATABLE READ surprise.`,
        };
      return { kind: "safe", short: "prevented", text: `All three reads returned **${c1} rows**.` };
    },
  },
  {
    id: "lost-update",
    title: "Lost update",
    blurb: "Both read ₹500, add in the app (+100 and +200), write back. The right answer is ₹800.",
    table: "accounts",
    cols: ["owner", "balance"],
    seed: ACC,
    script: [
      { s: "T1", kind: "begin", sql: "BEGIN;" },
      { s: "T2", kind: "begin", sql: "BEGIN;" },
      { s: "T1", kind: "read", id: 1, col: "balance", into: "a", sql: "SELECT balance FROM accounts WHERE id = 1;" },
      { s: "T2", kind: "read", id: 1, col: "balance", into: "b", sql: "SELECT balance FROM accounts WHERE id = 1;" },
      { s: "T1", kind: "update", id: 1, set: (d) => ({ ...d, balance: 600 }), sql: "UPDATE accounts SET balance = 600 WHERE id = 1;  -- app: 500 + 100" },
      { s: "T2", kind: "update", id: 1, set: (d) => ({ ...d, balance: 700 }), sql: "UPDATE accounts SET balance = 700 WHERE id = 1;  -- app: 500 + 200" },
      { s: "T1", kind: "commit", sql: "COMMIT;" },
      { s: "T2", kind: "commit", sql: "COMMIT;" },
    ],
    verdict: (r) => {
      const b = Number(r.final.get(1)?.balance);
      if (r.aborted.length)
        return {
          kind: "abort",
          short: "prevented · retry",
          text: `Final balance **₹${b}**: ${r.aborted.join(", ")} got an error instead of overwriting. Retrying it re-reads ₹${b} and ends at ₹800.`,
        };
      return b === 800
        ? { kind: "safe", short: "prevented", text: "Final balance **₹800**." }
        : { kind: "anomaly", short: "lost update", text: `Final balance **₹${b}**, not ₹800 — one deposit silently disappeared, and nobody got an error.` };
    },
  },
  {
    id: "write-skew",
    title: "Write skew",
    blurb: "Rule: at least one doctor stays on call. Each checks “2 on call — I can leave”, then signs off a different row.",
    table: "doctors",
    cols: ["name", "on_call"],
    seed: { 1: { name: "Alice", on_call: 1 }, 2: { name: "Bob", on_call: 1 } },
    script: [
      { s: "T1", kind: "begin", sql: "BEGIN;" },
      { s: "T2", kind: "begin", sql: "BEGIN;" },
      { s: "T1", kind: "scan", pred: onCall, into: "n", sql: "SELECT * FROM doctors WHERE on_call;" },
      { s: "T2", kind: "scan", pred: onCall, into: "n", sql: "SELECT * FROM doctors WHERE on_call;" },
      { s: "T1", kind: "update", id: 1, set: (d) => ({ ...d, on_call: 0 }), sql: "UPDATE doctors SET on_call = false WHERE id = 1;  -- Alice leaves" },
      { s: "T2", kind: "update", id: 2, set: (d) => ({ ...d, on_call: 0 }), sql: "UPDATE doctors SET on_call = false WHERE id = 2;  -- Bob leaves" },
      { s: "T1", kind: "commit", sql: "COMMIT;" },
      { s: "T2", kind: "commit", sql: "COMMIT;" },
    ],
    verdict: (r) => {
      const n = [...r.final.values()].filter((d) => Number(d.on_call) === 1).length;
      if (n === 0)
        return {
          kind: "anomaly",
          short: "write skew",
          text: "**Nobody is on call.** Each transaction was correct on its own snapshot, and they touched different rows — so no lock and no write-conflict check fired.",
        };
      return r.aborted.length
        ? { kind: "abort", short: "prevented · retry", text: `**${n} doctor on call.** ${r.aborted.join(", ")} was aborted; on retry it sees only 1 on call and stays.` }
        : { kind: "safe", short: "prevented", text: `**${n} on call.**` };
    },
  },
];
