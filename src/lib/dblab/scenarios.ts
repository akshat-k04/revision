/* ------------------------------------------------------------------ *
 * The Database Lab catalog. Each scenario runs real operations on a
 * fresh Engine and returns the narrated steps. Parameters change what
 * the engine actually does — not which pre-drawn picture is shown.
 * ------------------------------------------------------------------ */

import { Engine, SEED, keyLabel, rowLabel, runScript, type Action, type Iso, type Key, type Op, type Panel, type Row, type Step, type TxName } from "@/lib/dblab/engine";

export interface Param {
  key: string;
  label: string;
  options: { value: string; label: string }[];
}

export interface Scenario {
  id: string;
  group: "Reads" | "Writes" | "Concurrency" | "Durability";
  title: string;
  blurb: string;
  panels: Panel[];
  params: Param[];
  build: (p: Record<string, string>) => Step[];
}

/* ---------------- helpers ---------------- */

function* sql<T>(e: Engine, tx: TxName, text: string, body: Op<T>, fmt?: (r: T) => string): Op<T> {
  e.stmt(tx, text);
  const r = yield* body;
  e.endStmt(tx, fmt ? fmt(r) : undefined);
  return r;
}

function drain<T>(g: Op<T>): T {
  let r = g.next();
  while (!r.done) r = g.next();
  return r.value;
}

const fmtRow = (r: Row | null) => (r ? `${r.id} | ${r.owner} | ${r.city} | ${r.balance}` : "(no row)");
const ISO: Record<string, Iso> = { RU: "READ UNCOMMITTED", RC: "READ COMMITTED", RR: "REPEATABLE READ" };
const isoOptions = (keys: string[]) => keys.map((k) => ({ value: k, label: ISO[k] }));
const idOptions = SEED.map((r) => r.id)
  .sort((a, b) => a - b)
  .map((id) => ({ value: String(id), label: String(id) }));

function start(e: Engine, title: string, text: string, focus: Panel[]) {
  e.tracing = true;
  e.step(title, text, focus);
}

/** costs for the plans the optimizer considers */
function costPlans(e: Engine, kind: "pk" | "city" | "cityCovering" | "range", arg: { id?: number; city?: string; lo?: number; hi?: number }) {
  const rows = SEED.length;
  const leavesP = e.leaves("PRIMARY").length;
  const hP = e.height("PRIMARY");
  const hS = e.height("idx_city");
  const full = { name: "Full scan of the clustered index", cost: +(leavesP * 1 + rows * 0.1).toFixed(1), note: `read all ${leavesP} leaf pages sequentially, test ${rows} rows` };
  if (kind === "pk") return [{ name: "PRIMARY point lookup", cost: +(hP + 0.1).toFixed(1), note: `${hP} page reads root→leaf, 1 row` }, full];
  if (kind === "range") {
    const n = SEED.filter((r) => r.id >= arg.lo! && r.id <= arg.hi!).length;
    const pages = Math.ceil(n / 2) + 1;
    return [{ name: "PRIMARY range scan", cost: +(hP + pages + n * 0.1).toFixed(1), note: `descend once, then ~${pages} leaves via next-page links` }, full];
  }
  const m = SEED.filter((r) => r.city === arg.city).length;
  if (kind === "cityCovering")
    return [
      { name: "idx_city index-only scan", cost: +(hS + Math.ceil(m / 3) + m * 0.1).toFixed(1), note: `idx_city alone holds (city, id) — no table access` },
      full,
    ];
  return [
    { name: "idx_city lookup + clustered lookups", cost: +(hS + m * hP + m * 0.1).toFixed(1), note: `${m} matching entr${m === 1 ? "y" : "ies"} × a ${hP}-page random lookup in PRIMARY each` },
    full,
  ];
}

function choose(plans: { name: string; cost: number; note: string }[]) {
  const best = Math.min(...plans.map((p) => p.cost));
  return plans.map((p) => ({ ...p, chosen: p.cost === best }));
}

function pipelineSteps(e: Engine, tx: TxName, sqlText: string, parse: string, plans: ReturnType<typeof choose>) {
  e.setPipeline({ stage: 0, sql: sqlText, parse });
  e.step(
    "Parse",
    `The SQL text is tokenised and parsed into a tree, names are resolved against the data dictionary (does \`accounts\` exist? which columns, which indexes?), and the query is checked.\n\n\`${parse}\``,
    ["pipeline"],
    tx,
  );
  e.setPipeline({ stage: 1, sql: sqlText, parse, plans });
  const chosen = plans.find((p) => p.chosen)!;
  e.step(
    "Optimize",
    `The optimizer lists the access paths that can answer the query and estimates each one's **cost** from table statistics (row counts, index cardinality, tree height). Cheapest wins: **${chosen.name}** (${chosen.cost}).\n\n${plans.map((p) => `${p.chosen ? "▸" : "•"} ${p.name}: ${p.cost} — ${p.note}`).join("\n")}`,
    ["pipeline"],
    tx,
  );
  e.setPipeline({ stage: 2, sql: sqlText, parse, plans });
}

/* ================================================================== */

const pkLookup: Scenario = {
  id: "pk-lookup",
  group: "Reads",
  title: "Point lookup by primary key",
  blurb: "SELECT by id: parse, plan, then root → leaf through the clustered index and the buffer pool.",
  panels: ["sessions", "pipeline", "PRIMARY", "pool"],
  params: [
    { key: "id", label: "id", options: [...idOptions, { value: "45", label: "45 (doesn't exist)" }] },
    { key: "pool", label: "buffer pool", options: [{ value: "warm", label: "warm (index tops cached)" }, { value: "cold", label: "cold (just restarted)" }] },
  ],
  build: (p) => {
    const id = Number(p.id);
    const e = new Engine({ warm: p.pool === "warm" });
    e.begin("T1");
    start(
      e,
      "The table",
      `\`accounts(id PK, owner, city, balance)\` with ${SEED.length} rows and a secondary index \`idx_city(city)\`. In InnoDB the table **is** the PRIMARY B+tree: rows live in its leaves, sorted by id. The buffer pool is ${p.pool === "warm" ? "warm — the root and internal pages are cached, as on any busy server" : "cold — nothing cached, as right after a restart"}.`,
      ["PRIMARY", "pool"],
    );
    const text = `SELECT * FROM accounts WHERE id = ${id}`;
    pipelineSteps(e, "T1", text, `SELECT(*) FROM accounts WHERE id = ${id}  → equality on the primary key`, choose(costPlans(e, "pk", { id })));
    const row = drain(sql(e, "T1", text, e.selectById("T1", id, { label: "A plain SELECT takes no row locks" }), fmtRow));
    e.setPipeline({ stage: 3, sql: text, parse: "", plans: choose(costPlans(e, "pk", { id })) });
    e.step(
      "Return the row",
      `${row ? `The row goes back to the client: ${fmtRow(row)}.` : "Empty result."} Cost: ${e.height("PRIMARY")} page visits (${e.stats.hits} hits, ${e.stats.misses} misses). On a warm server the root and internal pages are almost always cached, so a PK lookup is usually **one** leaf read at most — this is why the primary key is the fastest way in.`,
      ["sessions", "pool"],
      "T1",
    );
    return e.steps;
  },
};

const cities = ["Goa", "Mumbai", "Pune", "Delhi"].map((c) => ({ value: c, label: `${c} (${SEED.filter((r) => r.city === c).length} rows)` }));

const secondary: Scenario = {
  id: "secondary-lookup",
  group: "Reads",
  title: "Secondary index lookup (and when the optimizer refuses it)",
  blurb: "SELECT by city: walk idx_city, then go back to the clustered index per match — unless a full scan is cheaper.",
  panels: ["sessions", "pipeline", "idx_city", "PRIMARY", "pool"],
  params: [{ key: "city", label: "city", options: cities }],
  build: (p) => {
    const city = p.city;
    const e = new Engine({ warm: true });
    e.begin("T1");
    start(
      e,
      "Two B+trees",
      `**PRIMARY** holds the rows, sorted by id. **idx_city** holds only **(city, id)** pairs, sorted by city — a secondary index stores the primary key, not a pointer to a disk location, so rows can move between pages without touching it.`,
      ["idx_city", "PRIMARY"],
    );
    const text = `SELECT * FROM accounts WHERE city = '${city}'`;
    const plans = choose(costPlans(e, "city", { city }));
    pipelineSteps(e, "T1", text, `SELECT(*) FROM accounts WHERE city = '${city}'  → equality on an indexed column`, plans);
    const useIndex = plans[0].chosen;
    const found: Row[] = [];
    e.stmt("T1", text);
    if (useIndex) {
      const startKey: Key = [city, -Infinity];
      let leaf = drain(e.descend("T1", "idx_city", startKey, "S", `Find the first entry ≥ (${city}, −∞) in idx_city.`));
      const entries: number[] = [];
      for (;;) {
        const n = e.node(leaf);
        for (const r of n.recs) {
          const [c, id] = r.key as [string, number];
          if (c === city) {
            entries.push(id);
            e.hl(leaf, r.key);
          }
        }
        const last = n.recs.at(-1);
        if (n.next && last && (last.key as [string, number])[0] <= city) {
          // crabbing sideways: latch the next leaf before letting go of this one
          e.fix(n.next);
          drain(e.latch("T1", n.next, "S"));
          e.unlatch("T1", leaf);
          e.unfix(leaf);
          leaf = n.next;
          continue;
        }
        break;
      }
      e.unlatch("T1", leaf);
      e.unfix(leaf);
      e.step(
        `Scan idx_city for '${city}'`,
        `Entries for '${city}' are adjacent in the index: ${entries.map((i) => `${city}·${i}`).join(", ")}. Each gives only an **id**; every other column is in the clustered index.`,
        ["idx_city"],
        "T1",
      );
      for (const id of entries) {
        const row = drain(e.selectById("T1", id, { label: `Back to the table for id ${id} — the "bookmark lookup"` }));
        if (row) found.push(row);
      }
    } else {
      const lines: string[] = [];
      for (const pid of e.leaves("PRIMARY")) {
        const io = e.fix(pid);
        e.hl(pid);
        const hits = e.node(pid).recs.filter((r) => r.row!.city === city);
        hits.forEach((r) => e.hl(pid, r.key));
        found.push(...hits.map((r) => r.row!));
        lines.push(`${pid}: ${io.replace(/\*\*/g, "")}; ${hits.length} match${hits.length === 1 ? "" : "es"}`);
        e.unfix(pid);
      }
      e.step(
        "Full scan of the clustered index",
        `With ${SEED.filter((r) => r.city === city).length} of ${SEED.length} rows matching, ${SEED.filter((r) => r.city === city).length} random lookups would cost more than reading every leaf once in order. So the index is **ignored**: walk the leaf chain left to right and test each row.\n\n${lines.join("\n")}`,
        ["PRIMARY", "pool"],
        "T1",
      );
    }
    e.endStmt("T1", `${found.length} row${found.length === 1 ? "" : "s"}: ${found.map((r) => r.id).join(", ")}`);
    e.setPipeline({ stage: 3, sql: text, plans });
    e.step(
      "Return",
      useIndex
        ? `${found.length} row${found.length === 1 ? "" : "s"}, at the cost of ${found.length} extra clustered lookup${found.length === 1 ? "" : "s"}. A secondary-index read is **two** tree walks per row. Try **Delhi** to see the optimizer give up on the index.`
        : `The index existed and was correctly **not used**: low selectivity (many matches) makes per-row lookups more expensive than one sequential pass. "Why isn't my index used?" is very often this.`,
      ["sessions", "pipeline"],
      "T1",
    );
    return e.steps;
  },
};

const covering: Scenario = {
  id: "covering-index",
  group: "Reads",
  title: "Covering index: never touch the table",
  blurb: "SELECT id FROM … WHERE city = ? is answered from idx_city alone, because the secondary index already stores the id.",
  panels: ["sessions", "pipeline", "idx_city", "pool"],
  params: [{ key: "city", label: "city", options: cities }],
  build: (p) => {
    const city = p.city;
    const e = new Engine({ warm: true });
    e.begin("T1");
    start(e, "Same index, different question", `This time the query wants only **id** — and every idx_city entry is already (city, **id**).`, ["idx_city"]);
    const text = `SELECT id FROM accounts WHERE city = '${city}'`;
    const plans = choose(costPlans(e, "cityCovering", { city }));
    pipelineSteps(e, "T1", text, `SELECT(id) FROM accounts WHERE city = '${city}'  → every needed column is in idx_city`, plans);
    e.stmt("T1", text);
    let leaf = drain(e.descend("T1", "idx_city", [city, -Infinity], "S", `Find the first entry ≥ (${city}, −∞).`));
    const ids: number[] = [];
    for (;;) {
      const n = e.node(leaf);
      for (const r of n.recs) if ((r.key as [string, number])[0] === city) {
        ids.push((r.key as [string, number])[1]);
        e.hl(leaf, r.key);
      }
      const last = n.recs.at(-1);
      if (n.next && last && (last.key as [string, number])[0] <= city) {
        e.fix(n.next);
        drain(e.latch("T1", n.next, "S"));
        e.unlatch("T1", leaf);
        e.unfix(leaf);
        leaf = n.next;
        continue;
      }
      break;
    }
    e.unlatch("T1", leaf);
    e.unfix(leaf);
    e.endStmt("T1", ids.join(", "));
    e.setPipeline({ stage: 3, sql: text, plans });
    e.step(
      "Answered from the index alone",
      `ids ${ids.join(", ")} come straight from the idx_city leaves — **zero** clustered lookups (EXPLAIN shows \`Using index\`). Even for Delhi's 6 rows this beats a full scan, unlike \`SELECT *\`. Adding a column to an index so it *covers* a hot query is one of the cheapest big wins in tuning.\n\nOne MVCC caveat: secondary entries carry no versions. If the page was recently changed by a transaction this reader can't see yet, InnoDB still visits the clustered record to check visibility.`,
      ["idx_city", "sessions"],
      "T1",
    );
    return e.steps;
  },
};

const range: Scenario = {
  id: "range-scan",
  group: "Reads",
  title: "Range scan along the leaf chain",
  blurb: "id BETWEEN a AND b: one descent, then sideways along the linked leaves — why B+trees keep leaves linked.",
  panels: ["sessions", "pipeline", "PRIMARY", "pool"],
  params: [
    {
      key: "range",
      label: "range",
      options: [
        { value: "30-60", label: "30 … 60" },
        { value: "10-40", label: "10 … 40" },
        { value: "70-120", label: "70 … 120" },
      ],
    },
  ],
  build: (p) => {
    const [lo, hi] = p.range.split("-").map(Number);
    const e = new Engine({ warm: true });
    e.begin("T1");
    start(e, "Sorted leaves, linked", `Every leaf of a B+tree points to the next one. A range needs one descent to its start, then only sideways moves.`, ["PRIMARY"]);
    const text = `SELECT * FROM accounts WHERE id BETWEEN ${lo} AND ${hi}`;
    const plans = choose(costPlans(e, "range", { lo, hi }));
    pipelineSteps(e, "T1", text, `SELECT(*) FROM accounts WHERE id ≥ ${lo} AND id ≤ ${hi}  → range on the primary key`, plans);
    e.stmt("T1", text);
    e.readView("T1");
    let leaf = drain(e.descend("T1", "PRIMARY", lo, "S", `Descend once, to the leaf where id ${lo} would be.`));
    const rows: Row[] = [];
    const walked: string[] = [leaf];
    for (;;) {
      const n = e.node(leaf);
      for (const r of n.recs) {
        const k = r.key as number;
        if (k >= lo && k <= hi) {
          const v = e.consistentRead("T1", r).row;
          if (v) rows.push(v);
          e.hl(leaf, r.key);
        }
      }
      const last = n.recs.at(-1)?.key as number | undefined;
      if (n.next && last !== undefined && last < hi) {
        e.fix(n.next);
        drain(e.latch("T1", n.next, "S"));
        e.unlatch("T1", leaf);
        e.unfix(leaf);
        leaf = n.next;
        walked.push(leaf);
        e.hl(leaf);
        continue;
      }
      break;
    }
    e.unlatch("T1", leaf);
    e.unfix(leaf);
    e.endStmt("T1", rows.map((r) => r.id).join(", "));
    e.setPipeline({ stage: 3, sql: text, plans });
    e.step(
      "Walk right until past the end",
      `Leaves visited: ${walked.join(" → ")} — following each page's *next* pointer, latching the next leaf before releasing the current one. Rows: ${rows.map((r) => r.id).join(", ")}. The scan stops at the first key > ${hi}. No return trips to the root: this is why ranges, ORDER BY on the index, and pagination by key are cheap.`,
      ["PRIMARY", "pool", "sessions"],
      "T1",
    );
    return e.steps;
  },
};

/* ================================================================== */

function insertOutcome(ids: number[]): string {
  const e = new Engine();
  e.begin("T1");
  const h = e.height("PRIMARY");
  for (const id of ids) drain(e.insert("T1", { id, owner: "New", city: "Goa", balance: 100 }));
  const pages = [...e.nodes.values()].filter((n) => n.index === "PRIMARY").length - [...new Engine().nodes.values()].filter((n) => n.index === "PRIMARY").length;
  if (e.height("PRIMARY") > h) return "splits up to the root — tree grows a level";
  if (pages > 1) return "leaf + parent split";
  if (pages === 1) return "leaf split";
  return "fits in the leaf";
}

const insertSets = [[15], [45], [105], [45, 42, 41, 43, 44], [121, 122, 123, 124, 125, 126]];

const insert: Scenario = {
  id: "insert-split",
  group: "Writes",
  title: "INSERT: undo, redo, dirty pages, page splits",
  blurb: "Insert-intention lock, optimistic vs pessimistic latching, a real page split, and the secondary index.",
  panels: ["sessions", "PRIMARY", "idx_city", "wal", "pool", "locks"],
  params: [
    {
      key: "ids",
      label: "insert",
      options: insertSets.map((s) => ({ value: s.join(","), label: `${s.length > 1 ? `${s[0]} … ${s.at(-1)} (${s.length} rows)` : s[0]} — ${insertOutcome(s)}` })),
    },
  ],
  build: (p) => {
    const ids = p.ids.split(",").map(Number);
    const e = new Engine({ warm: true, capacity: 10 });
    e.begin("T1");
    start(
      e,
      "Before the insert",
      `Leaves hold at most 3 records and internal pages 2 separators (tiny on purpose — real 16 KB pages hold hundreds — so splits are visible). ${ids.length > 1 ? `Inserting ${ids.length} rows into one transaction, then committing.` : ""}`,
      ["PRIMARY"],
    );
    const cityFor = (id: number) => ["Goa", "Delhi", "Pune", "Mumbai"][id % 4];
    const quiet = ids.length > 1;
    for (const [i, id] of ids.entries()) {
      const row: Row = { id, owner: `New${i + 1}`, city: cityFor(id), balance: 100 };
      const text = `INSERT INTO accounts VALUES (${id}, '${row.owner}', '${row.city}', 100)`;
      const leafHasRoom = e.node(e.path("PRIMARY", id).at(-1)!).recs.length < 3;
      // only summarise the inserts that simply fit; any insert that splits is narrated in full
      if (quiet && i > 0 && i < ids.length - 1 && leafHasRoom) {
        const saved = e.tracing;
        const splitsBefore = e.nodes.size;
        e.tracing = false;
        drain(sql(e, "T1", text, e.insert("T1", row)));
        e.tracing = saved;
        e.hl(e.findRec("PRIMARY", id).leaf.id, id);
        e.step(
          `INSERT ${id}`,
          e.nodes.size > splitsBefore ? `Fits in ${e.findRec("PRIMARY", id).leaf.id}; the secondary index split.` : `Fits in ${e.findRec("PRIMARY", id).leaf.id} — no split.`,
          ["PRIMARY"],
          "T1",
        );
        continue;
      }
      drain(sql(e, "T1", text, e.insert("T1", row)));
    }
    drain(sql(e, "T1", "COMMIT", e.commit("T1")));
    const monotonic = ids.length > 1 && ids.every((v, i) => i === 0 || v > ids[i - 1]) && ids[0] > 120;
    e.step(
      "What it cost",
      `Every write: an undo record, redo records, a dirty leaf in each index, and — once in a while — a split that touches parents too. ${
        monotonic
          ? "Increasing keys always land in the **rightmost** leaf: splits happen only at the right edge and pages stay compact. That's why AUTO_INCREMENT primary keys insert so cheaply."
          : ids.length > 1
            ? "Keys clustered in one spot keep splitting the same region; random keys (like UUIDv4) would scatter writes over every leaf, causing splits all over the tree and half-empty pages — why random primary keys hurt InnoDB."
            : "Pages were only changed in memory; the commit wrote just the log. The dirty pages reach disk later, in the background."
      }`,
      ["PRIMARY", "pool", "wal"],
    );
    return e.steps;
  },
};

const updateMvcc: Scenario = {
  id: "update-mvcc",
  group: "Writes",
  title: "UPDATE: a new version, the old one in undo (vs Postgres)",
  blurb: "One UPDATE, step by step: X lock, undo record, redo, dirty page, commit — and what Postgres does instead.",
  panels: ["sessions", "locks", "PRIMARY", "mvcc", "pg", "wal", "pool"],
  params: [
    { key: "id", label: "id", options: idOptions },
    { key: "what", label: "change", options: [{ value: "balance", label: "balance (not indexed)" }, { value: "city", label: "city (indexed column)" }] },
  ],
  build: (p) => {
    const id = Number(p.id);
    const e = new Engine({ warm: true, pg: true, watch: [id] });
    e.begin("T1");
    const r0 = SEED.find((r) => r.id === id)!;
    const change = p.what === "city" ? { city: r0.city === "Goa" ? "Pune" : "Goa" } : { balance: r0.balance + 100 };
    start(e, "One row, one version", `Row ${id} currently has a single version, written by the loading transaction (trx 90).`, ["mvcc", "pg"]);
    const text = `UPDATE accounts SET ${Object.entries(change).map(([k, v]) => `${k} = ${typeof v === "string" ? `'${v}'` : v}`).join(", ")} WHERE id = ${id}`;
    drain(sql(e, "T1", text, e.update("T1", id, change), () => "1 row affected"));
    drain(sql(e, "T1", "COMMIT", e.commit("T1")));
    e.step(
      "After commit",
      `The page holds the new version; undo #1 still holds the old one, in case some older read view needs it. Once no read view can, **purge** discards it. Postgres instead has two tuples in the table until **VACUUM**. Same idea — keep old versions for older snapshots — with opposite storage: InnoDB keeps the **newest** in place and old ones aside; Postgres appends every version into the table itself.`,
      ["mvcc", "pg"],
    );
    return e.steps;
  },
};

const deletePurge: Scenario = {
  id: "delete-purge",
  group: "Writes",
  title: "DELETE, purge and VACUUM",
  blurb: "A delete only marks the row. An older snapshot keeps it alive; purge removes it once nobody can see it.",
  panels: ["sessions", "PRIMARY", "mvcc", "pg", "locks"],
  params: [{ key: "id", label: "id", options: idOptions }],
  build: (p) => {
    const id = Number(p.id);
    const e = new Engine({ warm: true, pg: true, watch: [id] });
    e.begin("T1");
    e.begin("T2");
    start(e, "Two sessions", `T2 starts a REPEATABLE READ transaction and reads; T1 deletes the same row.`, ["sessions"]);
    runScript(e, [
      { s: "T2", run: (x) => sql(x, "T2", `SELECT * FROM accounts WHERE id = ${id}`, x.selectById("T2", id), fmtRow) },
      { s: "T1", run: (x) => sql(x, "T1", `DELETE FROM accounts WHERE id = ${id}`, x.remove("T1", id), () => "1 row deleted") },
      { s: "T1", run: (x) => sql(x, "T1", "COMMIT", x.commit("T1")) },
      { s: "T2", run: (x) => sql(x, "T2", `SELECT * FROM accounts WHERE id = ${id}`, x.selectById("T2", id), fmtRow) },
    ]);
    let pr = e.purge();
    e.step(
      "Purge runs — and keeps the row",
      `The purge thread may only remove what **no active read view** can see. T2's view (up_limit ${e.tx("T2").rv?.up}) predates the delete, so the delete-marked record and its undo stay. ${pr.removed.length ? `Removed: ${pr.removed.join(", ")}.` : "Removed: nothing."} This is the cost of a **long-running transaction**: it pins every version created after it started — undo grows (InnoDB's "history list length"), and in Postgres the table bloats.`,
      ["mvcc", "PRIMARY", "pg"],
    );
    runScript(e, [{ s: "T2", run: (x) => sql(x, "T2", "COMMIT", x.commit("T2")) }]);
    pr = e.purge();
    e.step(
      "Purge again",
      `No read view needs the old row now. Purge physically removes ${pr.removed.join(", ") || "nothing"} and frees ${pr.undoFreed} undo record${pr.undoFreed === 1 ? "" : "s"}. In Postgres, VACUUM does the same job: marks the dead tuple's space reusable (and, separately, freezes old xids).`,
      ["PRIMARY", "mvcc", "pg"],
    );
    return e.steps;
  },
};

/* ================================================================== */

const dirtyRead: Scenario = {
  id: "dirty-read",
  group: "Concurrency",
  title: "Uncommitted change: who sees it?",
  blurb: "T1 changes a row and later rolls back. T2 reads in between — what it sees depends on the isolation level.",
  panels: ["sessions", "mvcc", "locks", "PRIMARY"],
  params: [{ key: "iso", label: "T2 isolation", options: isoOptions(["RU", "RC", "RR"]) }],
  build: (p) => {
    const id = 50;
    const e = new Engine({ warm: true, watch: [id] });
    e.begin("T1");
    e.begin("T2", ISO[p.iso]);
    start(e, "Setup", `Row 50 (Eshan, ₹920). T1 will set the balance to 0, then roll back. T2 runs at **${ISO[p.iso]}**.`, ["sessions", "mvcc"]);
    runScript(e, [
      { s: "T1", run: (x) => sql(x, "T1", "UPDATE accounts SET balance = 0 WHERE id = 50", x.update("T1", id, { balance: 0 }), () => "1 row affected") },
      { s: "T2", run: (x) => sql(x, "T2", "SELECT * FROM accounts WHERE id = 50", x.selectById("T2", id), fmtRow) },
      { s: "T1", run: (x) => sql(x, "T1", "ROLLBACK", x.rollback("T1")) },
      { s: "T2", run: (x) => sql(x, "T2", "COMMIT", x.commit("T2")) },
    ]);
    const saw = e.tx("T2").stmts[0]?.result ?? "";
    e.step(
      p.iso === "RU" ? "A dirty read" : "No dirty read — and no waiting",
      p.iso === "RU"
        ? `T2 read **${saw}** — a balance that never officially existed, since T1 rolled back. That's a **dirty read**, and READ UNCOMMITTED allows it.`
        : `T2 read **${saw}** even though T1 held an X lock on the row: a plain SELECT doesn't take locks, it reads the committed version from **undo**. Readers don't block writers and writers don't block readers — that is the point of MVCC.`,
      ["sessions", "mvcc"],
    );
    return e.steps;
  },
};

const nonRepeatable: Scenario = {
  id: "non-repeatable",
  group: "Concurrency",
  title: "Read the same row twice: RC vs RR",
  blurb: "T2 reads, T1 updates and commits, T2 reads again. Same value or new value? The read view decides.",
  panels: ["sessions", "mvcc", "PRIMARY"],
  params: [{ key: "iso", label: "T2 isolation", options: isoOptions(["RC", "RR"]) }],
  build: (p) => {
    const id = 20;
    const e = new Engine({ warm: true, watch: [id] });
    e.begin("T2", ISO[p.iso]);
    e.begin("T1");
    start(e, "Setup", `Row 20 (Bilal, ₹300). T2 runs at **${ISO[p.iso]}** and reads it twice; between the reads, T1 adds 100 and commits.`, ["sessions"]);
    runScript(e, [
      { s: "T2", run: (x) => sql(x, "T2", "SELECT * FROM accounts WHERE id = 20", x.selectById("T2", id), fmtRow) },
      { s: "T1", run: (x) => sql(x, "T1", "UPDATE accounts SET balance = balance + 100 WHERE id = 20", x.update("T1", id, {}, { compute: (r) => ({ balance: r.balance + 100 }) }), () => "1 row affected") },
      { s: "T1", run: (x) => sql(x, "T1", "COMMIT", x.commit("T1")) },
      { s: "T2", run: (x) => sql(x, "T2", "SELECT * FROM accounts WHERE id = 20", x.selectById("T2", id), fmtRow) },
      { s: "T2", run: (x) => sql(x, "T2", "COMMIT", x.commit("T2")) },
    ]);
    const [a, b] = e.tx("T2").stmts.map((s) => s.result);
    e.step(
      p.iso === "RC" ? "Non-repeatable read" : "Repeatable read",
      p.iso === "RC"
        ? `T2 got ${a} then ${b}. **READ COMMITTED** builds a fresh read view **per statement**, so the second read sees T1's commit. Fine for many apps — wrong if T2 computes something from both reads.`
        : `T2 got ${a} both times. **REPEATABLE READ** builds the read view at the **first read** and keeps it for the whole transaction: T1 (trx ${e.tx("T1").trxId}) was not visible then, so it stays invisible — T2 follows the chain into undo for the old version.`,
      ["sessions", "mvcc"],
    );
    return e.steps;
  },
};

const lostUpdate: Scenario = {
  id: "lost-update",
  group: "Concurrency",
  title: "Lost update, and three ways to avoid it",
  blurb: "Two sessions add to the same balance. Read-then-write loses one change; FOR UPDATE or an atomic UPDATE don't.",
  panels: ["sessions", "locks", "mvcc", "PRIMARY"],
  params: [
    {
      key: "how",
      label: "approach",
      options: [
        { value: "naive", label: "SELECT, compute in app, UPDATE" },
        { value: "forupdate", label: "SELECT … FOR UPDATE first" },
        { value: "atomic", label: "UPDATE balance = balance + x" },
      ],
    },
  ],
  build: (p) => {
    const id = 40;
    const e = new Engine({ warm: true, watch: [id] });
    e.begin("T1");
    e.begin("T2");
    start(e, "Setup", `Row 40 (Divya, ₹150). T1 deposits 100, T2 withdraws 50. Correct final balance: **₹200**.`, ["sessions"]);
    let r1: Row | null = null;
    let r2: Row | null = null;
    const script: Action[] =
      p.how === "atomic"
        ? [
            { s: "T1", run: (x) => sql(x, "T1", "UPDATE accounts SET balance = balance + 100 WHERE id = 40", x.update("T1", id, {}, { compute: (r) => ({ balance: r.balance + 100 }) }), () => "1 row affected") },
            { s: "T2", run: (x) => sql(x, "T2", "UPDATE accounts SET balance = balance - 50 WHERE id = 40", x.update("T2", id, {}, { compute: (r) => ({ balance: r.balance - 50 }) }), () => "1 row affected") },
            { s: "T1", run: (x) => sql(x, "T1", "COMMIT", x.commit("T1")) },
            { s: "T2", run: (x) => sql(x, "T2", "COMMIT", x.commit("T2")) },
          ]
        : [
            {
              s: "T1",
              run: function* (x) {
                r1 = yield* sql(x, "T1", `SELECT balance FROM accounts WHERE id = 40${p.how === "forupdate" ? " FOR UPDATE" : ""}`, x.selectById("T1", id, p.how === "forupdate" ? { lock: "X" } : {}), (r) => `₹${r?.balance}`);
              },
            },
            {
              s: "T2",
              run: function* (x) {
                r2 = yield* sql(x, "T2", `SELECT balance FROM accounts WHERE id = 40${p.how === "forupdate" ? " FOR UPDATE" : ""}`, x.selectById("T2", id, p.how === "forupdate" ? { lock: "X" } : {}), (r) => `₹${r?.balance}`);
              },
            },
            { s: "T1", run: (x) => sql(x, "T1", `UPDATE accounts SET balance = ${(r1?.balance ?? 0) + 100} WHERE id = 40   -- T1's read + 100`, x.update("T1", id, {}, { compute: () => ({ balance: (r1?.balance ?? 0) + 100 }) }), () => "1 row affected") },
            { s: "T2", run: (x) => sql(x, "T2", `UPDATE accounts SET balance = ‹T2's read − 50› WHERE id = 40`, x.update("T2", id, {}, { compute: () => ({ balance: (r2?.balance ?? 0) - 50 }) }), () => "1 row affected") },
            { s: "T1", run: (x) => sql(x, "T1", "COMMIT", x.commit("T1")) },
            { s: "T2", run: (x) => sql(x, "T2", "COMMIT", x.commit("T2")) },
          ];
    runScript(e, script);
    const final = e.findRec("PRIMARY", id).rec!.row!.balance;
    e.step(
      final === 200 ? `Final balance ₹${final} — correct` : `Final balance ₹${final} — T1's deposit is lost`,
      p.how === "naive"
        ? `Both read ₹150 from their snapshots, before either wrote. T1 wrote 250 and committed. T2's UPDATE waited for T1's row lock — but it wrote a value **computed in the application from a stale read** (150 − 50). The row lock serialized the *writes*, not the read-modify-write. This is the **lost update**, and plain REPEATABLE READ in InnoDB does not prevent it.`
        : p.how === "forupdate"
          ? `\`FOR UPDATE\` makes the read a **locking read**: T2 waited at its SELECT until T1 committed, then read the **newest** value (₹250), not its snapshot. Reading and writing became one critical section per row.`
          : `No application-side read at all: each UPDATE locks the row and computes from the **newest** version at that moment. T2 waited for T1, then applied −50 to ₹250. The simplest fix when the change is arithmetic.`,
      ["sessions", "mvcc"],
    );
    return e.steps;
  },
};

const deadlock: Scenario = {
  id: "deadlock",
  group: "Concurrency",
  title: "Deadlock: two transfers in opposite order",
  blurb: "T1 locks A then B; T2 locks B then A. The lock manager finds the cycle and rolls one back.",
  panels: ["sessions", "locks", "mvcc", "PRIMARY"],
  params: [
    {
      key: "order",
      label: "lock order",
      options: [
        { value: "opposite", label: "opposite (T1: 10→90, T2: 90→10)" },
        { value: "same", label: "same (both 10→90)" },
      ],
    },
  ],
  build: (p) => {
    const e = new Engine({ warm: true, watch: [10, 90] });
    e.begin("T1");
    e.begin("T2");
    start(
      e,
      "Two transfers",
      `T1 moves ₹50 from account 10 to 90; T2 moves ₹50 from 90 to 10. Each updates both rows in one transaction. ${p.order === "same" ? "Both lock in the **same order** (lower id first)." : "Each locks its **source** account first."}`,
      ["sessions"],
    );
    const upd = (tx: TxName, id: number, d: number): Action => ({
      s: tx,
      run: (x) => sql(x, tx, `UPDATE accounts SET balance = balance ${d > 0 ? "+" : "−"} 50 WHERE id = ${id}`, x.update(tx, id, {}, { compute: (r) => ({ balance: r.balance + d }) }), () => "1 row affected"),
    });
    const t2a = p.order === "same" ? 10 : 90;
    const t2b = p.order === "same" ? 90 : 10;
    runScript(e, [
      upd("T1", 10, -50),
      upd("T2", t2a, t2a === 90 ? -50 : 50),
      upd("T1", 90, 50),
      upd("T2", t2b, t2b === 90 ? -50 : 50),
      { s: "T1", run: (x) => sql(x, "T1", "COMMIT", x.commit("T1")) },
      { s: "T2", run: (x) => sql(x, "T2", "COMMIT", x.commit("T2")) },
    ]);
    e.step(
      p.order === "same" ? "No deadlock" : "Survived — with a retry needed",
      p.order === "same"
        ? `Taking locks in one global order (here, ascending id) makes a cycle impossible: whoever gets row 10 first gets everything; the other simply waits. **Consistent lock ordering** is the standard prevention.`
        : `T1 waited for T2 and T2 for T1 — a cycle. InnoDB detects it immediately (\`innodb_deadlock_detect\`) when the cycle closes, rolls back the victim and lets the other finish. Deadlocks are normal under contention: keep transactions short, lock rows in a consistent order, and **retry on error 1213**.`,
      ["locks", "sessions"],
    );
    return e.steps;
  },
};

const phantom: Scenario = {
  id: "phantom",
  group: "Concurrency",
  title: "Phantoms and gap locks",
  blurb: "T1 locks a range; T2 inserts into it. Next-key locks under RR block the insert; RC lets the phantom in.",
  panels: ["sessions", "locks", "PRIMARY"],
  params: [{ key: "iso", label: "isolation", options: isoOptions(["RR", "RC"]) }],
  build: (p) => {
    const iso = ISO[p.iso];
    const e = new Engine({ warm: true });
    e.begin("T1", iso);
    e.begin("T2", iso);
    start(e, "A range under lock", `T1 runs \`SELECT … WHERE id BETWEEN 30 AND 60 FOR UPDATE\` (say, to total the balances before a payout). T2 inserts id 45 — inside that range. Isolation: **${iso}**.`, ["sessions", "PRIMARY"]);
    runScript(e, [
      { s: "T1", run: (x) => sql(x, "T1", "SELECT * FROM accounts WHERE id BETWEEN 30 AND 60 FOR UPDATE", x.lockRange("T1", 30, 60), (ids) => ids.join(", ")) },
      { s: "T2", run: (x) => sql(x, "T2", "INSERT INTO accounts VALUES (45, 'Omar', 'Pune', 75)", x.insert("T2", { id: 45, owner: "Omar", city: "Pune", balance: 75 }), (ok) => (ok ? "1 row inserted" : "")) },
      { s: "T2", run: (x) => sql(x, "T2", "COMMIT", x.commit("T2")) },
      { s: "T1", run: (x) => sql(x, "T1", "SELECT * FROM accounts WHERE id BETWEEN 30 AND 60 FOR UPDATE", x.lockRange("T1", 30, 60), (ids) => ids.join(", ")) },
      { s: "T1", run: (x) => sql(x, "T1", "COMMIT", x.commit("T1")) },
    ]);
    const [a, b] = e.tx("T1").stmts.map((s) => s.result);
    e.step(
      a === b ? "Same rows both times" : "A phantom appeared",
      a === b
        ? `T1 saw ${a} both times. T2's insert into the gap (40, 50) needed an **insert-intention** lock, which conflicts with T1's **next-key** lock on 50 (it covers the gap before 50). So T2 waited until T1 committed. Gap locks are how InnoDB's REPEATABLE READ prevents phantoms for locking reads — at the price of blocking inserts into whole ranges.`
        : `T1 saw ${a}, then ${b}: row 45 is a **phantom** — a row that didn't exist in the range the first time. READ COMMITTED takes no gap locks, so nothing stopped T2's insert. More concurrency, weaker guarantee.`,
      ["sessions", "locks"],
    );
    return e.steps;
  },
};

const latchVsLock: Scenario = {
  id: "latch-vs-lock",
  group: "Concurrency",
  title: "Latch vs lock",
  blurb: "A reader waits microseconds for a page latch, never for a row lock; a writer waits for the row lock until commit.",
  panels: ["sessions", "PRIMARY", "locks"],
  params: [],
  build: () => {
    const e = new Engine({ warm: true });
    e.begin("T1");
    e.begin("T2");
    start(
      e,
      "Two kinds of waiting",
      `**Latches** protect a page's bytes while a thread reads or changes them — held for microseconds, never across user actions, no deadlock detection (prevented by latch ordering instead). **Locks** protect logical rows and ranges for a transaction — held until commit, visible in the lock table, deadlock-detected.`,
      ["PRIMARY", "locks"],
    );
    runScript(e, [
      { s: "T1", run: (x) => sql(x, "T1", "INSERT INTO accounts VALUES (55, 'Pia', 'Goa', 50)", x.insert("T1", { id: 55, owner: "Pia", city: "Goa", balance: 50 }, { pauseAfterLatch: true }), () => "1 row inserted") },
      { s: "T2", run: (x) => sql(x, "T2", "SELECT * FROM accounts WHERE id = 60", x.selectById("T2", 60), fmtRow) },
      { s: "T1", resume: true },
      { s: "T2", run: (x) => sql(x, "T2", "UPDATE accounts SET balance = 0 WHERE id = 55", x.update("T2", 55, { balance: 0 }), () => "1 row affected") },
      { s: "T1", run: (x) => sql(x, "T1", "COMMIT", x.commit("T1")) },
      { s: "T2", run: (x) => sql(x, "T2", "COMMIT", x.commit("T2")) },
    ]);
    e.step(
      "Two waits, very different",
      `T2's **read** of row 60 waited only while T1 had the leaf page X-latched mid-write — then read it with MVCC, no lock involved. T2's **update** of row 55 waited for T1's **row lock** until T1 committed — that wait could have lasted seconds or minutes. When a query is "stuck", it is almost always waiting on a lock; latch waits show up as CPU contention on hot pages instead.`,
      ["sessions", "locks"],
    );
    return e.steps;
  },
};

/* ================================================================== */

const bufferPool: Scenario = {
  id: "buffer-pool",
  group: "Durability",
  title: "Buffer pool: LRU, eviction, and the WAL rule",
  blurb: "A small pool fills up; a dirty page must be evicted — and the log must reach disk before the page may.",
  panels: ["sessions", "pool", "wal", "PRIMARY"],
  params: [{ key: "cap", label: "pool size", options: [{ value: "4", label: "4 frames" }, { value: "6", label: "6 frames" }] }],
  build: (p) => {
    const e = new Engine({ capacity: Number(p.cap) });
    e.begin("T1");
    start(
      e,
      "An empty pool",
      `${p.cap} frames, nothing cached. Every page a query touches must be in a frame first; when the pool is full, the **least recently used** unpinned page is evicted. (InnoDB refines LRU with a "young/old" midpoint so one big scan can't flush the hot set.)`,
      ["pool"],
    );
    const script: Action[] = [
      { s: "T1", run: (x) => sql(x, "T1", "UPDATE accounts SET balance = 0 WHERE id = 70", x.update("T1", 70, { balance: 0 }), () => "1 row affected") },
      ...[10, 110, 40, 100].map((id): Action => ({ s: "T1", run: (x) => sql(x, "T1", `SELECT * FROM accounts WHERE id = ${id}`, x.selectById("T1", id), fmtRow) })),
      { s: "T1", run: (x) => sql(x, "T1", "COMMIT", x.commit("T1")) },
    ];
    runScript(e, script);
    e.step(
      "What to notice",
      `Hits ${e.stats.hits}, misses ${e.stats.misses}, disk reads ${e.stats.reads}, page writes ${e.stats.writes}. The root stays cached because every lookup touches it. ${
        e.stats.writes
          ? "When the dirty page holding row 70 was evicted, its redo had **not** been flushed yet (T1 hadn't committed) — so the log was forced to disk **first**. That is the **write-ahead logging** rule: a data page may never reach disk ahead of the log describing it, or a crash could leave a change on disk that recovery can't undo."
          : "With more frames nothing dirty had to be evicted: the changed page simply stays in memory after commit and is written later by the background page cleaner. Try 4 frames to force a dirty eviction."
      }`,
      ["pool", "wal"],
    );
    return e.steps;
  },
};

const crashRecovery: Scenario = {
  id: "crash-recovery",
  group: "Durability",
  title: "Crash and recovery",
  blurb: "One committed, one uncommitted-but-flushed, one never-logged change. Power fails. Redo, then undo.",
  panels: ["sessions", "wal", "disk", "pool"],
  params: [],
  build: () => {
    const e = new Engine({ warm: true, disk: [20, 50, 90] });
    e.begin("T1");
    e.begin("T2");
    e.begin("T3");
    start(
      e,
      "Disk vs memory",
      `The **disk** column is what the data files hold; **memory** is the buffer pool. They differ for every dirty page. Changes become durable through the **log**, not through data pages.`,
      ["disk"],
    );
    runScript(e, [
      { s: "T1", run: (x) => sql(x, "T1", "UPDATE accounts SET balance = 999 WHERE id = 20", x.update("T1", 20, { balance: 999 }), () => "1 row affected") },
      { s: "T1", run: (x) => sql(x, "T1", "COMMIT", x.commit("T1")) },
      { s: "T2", run: (x) => sql(x, "T2", "UPDATE accounts SET balance = 0 WHERE id = 50", x.update("T2", 50, { balance: 0 }), () => "1 row affected") },
    ]);
    const p50 = e.findRec("PRIMARY", 50).leaf.id;
    const note = e.flushPage(p50);
    e.step(
      `Background flush of ${p50}`,
      `The page cleaner writes dirty pages in the background to make room and shorten recovery. It picks ${p50} — which holds T2's **uncommitted** change. Allowed ("steal"), but WAL applies: ${note}. Now the disk holds a change that may have to be undone.`,
      ["disk", "wal", "pool"],
    );
    runScript(e, [{ s: "T3", run: (x) => sql(x, "T3", "UPDATE accounts SET balance = 1 WHERE id = 90", x.update("T3", 90, { balance: 1 }), () => "1 row affected") }]);
    e.crash();
    e.step(
      "⚡ Power failure",
      `Memory is gone: the buffer pool, the log buffer (T3's record, never flushed — marked lost), locks, everything. Disk has: row 20 **old** (T1's page was never written, though T1 committed), row 50 **= 0** (T2's uncommitted change), row 90 old. Without recovery the database would be wrong in two directions at once.`,
      ["disk", "wal", "pool", "sessions"],
    );
    const res = e.recoverRedo();
    e.step(
      "Recovery, phase 1: redo",
      `Read the log forward from the last checkpoint and **repeat history**: reapply every logged change whose page on disk is older than the record (page LSN < record LSN).\n\n${[...res.redone, ...res.skipped].map((l) => `• ${l}`).join("\n")}\n\nRow 20 gets T1's committed value back — durability comes from the log alone. Row 50 is still ₹0: redo restores the state at the crash, *including* T2's uncommitted change.`,
      ["wal", "disk", "pool"],
    );
    const undone = e.recoverUndo();
    e.step(
      "Recovery, phase 2: undo",
      `Every transaction with no COMMIT record is a **loser** and is rolled back.\n\n${undone.map((l) => `• ${l}`).join("\n") || "• nothing to undo"}\n\nT3 needs nothing: its change never reached the log *or* the disk. Result: exactly the committed state — row 20 = ₹999, row 50 = ₹920, row 90 = ₹1200.`,
      ["disk", "wal", "sessions"],
    );
    return e.steps;
  },
};

export const SCENARIOS: Scenario[] = [pkLookup, secondary, covering, range, insert, updateMvcc, deletePurge, dirtyRead, nonRepeatable, lostUpdate, deadlock, phantom, latchVsLock, bufferPool, crashRecovery];

export function defaults(s: Scenario): Record<string, string> {
  return Object.fromEntries(s.params.map((p) => [p.key, p.options[0].value]));
}

void keyLabel;
void rowLabel;
