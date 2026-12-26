/* ------------------------------------------------------------------ *
 * The rules behind <KafkaCluster>: layouts, and what happens when nodes die.
 *
 * Deliberately simple — unclean election off, ISR = live replicas not marked
 * lagging, the first live voter wins a Raft election — but every rule applied
 * is a real Kafka rule. Pure functions, no React, so it can be tested alone.
 * ------------------------------------------------------------------ */

export type Kind = "broker" | "controller" | "combined";

export interface KNode {
  id: string;
  name: string;
  host: string;
  kind: Kind;
}

export interface Part {
  key: string;
  topic: string;
  /** replica list in preference order — replicas[0] is the preferred leader */
  replicas: string[];
  /** replicas that have fallen behind: out of the ISR, never eligible */
  lag?: string[];
}

export interface Layout {
  label: string;
  blurb: string;
  nodes: KNode[];
  parts: Part[];
  /** the __consumer_offsets partition that group order-svc hashes to */
  offsets: Part;
  bootstrap: string[];
}

export const GROUP = "order-svc";

export const LAYOUTS: Record<"dedicated" | "combined", Layout> = {
  dedicated: {
    label: "Dedicated controllers",
    blurb: "Production style: 3 controller-only nodes run the metadata quorum, 4 brokers hold the data.",
    nodes: [
      { id: "c1", name: "Controller 1", host: "c1:9093", kind: "controller" },
      { id: "c2", name: "Controller 2", host: "c2:9093", kind: "controller" },
      { id: "c3", name: "Controller 3", host: "c3:9093", kind: "controller" },
      { id: "b1", name: "Broker 1", host: "b1:9092", kind: "broker" },
      { id: "b2", name: "Broker 2", host: "b2:9092", kind: "broker" },
      { id: "b3", name: "Broker 3", host: "b3:9092", kind: "broker" },
      { id: "b4", name: "Broker 4", host: "b4:9092", kind: "broker" },
    ],
    parts: [
      { key: "orders-0", topic: "orders", replicas: ["b1", "b2", "b3"] },
      { key: "orders-1", topic: "orders", replicas: ["b2", "b3", "b4"] },
      { key: "orders-2", topic: "orders", replicas: ["b3", "b4", "b1"], lag: ["b1"] },
      { key: "payments-0", topic: "payments", replicas: ["b4", "b1", "b2"] },
      { key: "payments-1", topic: "payments", replicas: ["b1", "b3", "b4"] },
    ],
    offsets: { key: "__consumer_offsets-17", topic: "__consumer_offsets", replicas: ["b2", "b4", "b1"] },
    bootstrap: ["b1", "b2"],
  },
  combined: {
    label: "Combined mode",
    blurb: "Small clusters and dev: each node is a broker AND a controller voter. One crash costs both roles.",
    nodes: [
      { id: "n1", name: "Node 1", host: "n1:9092", kind: "combined" },
      { id: "n2", name: "Node 2", host: "n2:9092", kind: "combined" },
      { id: "n3", name: "Node 3", host: "n3:9092", kind: "combined" },
    ],
    parts: [
      { key: "orders-0", topic: "orders", replicas: ["n1", "n2", "n3"] },
      { key: "orders-1", topic: "orders", replicas: ["n2", "n3", "n1"] },
      { key: "orders-2", topic: "orders", replicas: ["n3", "n1", "n2"], lag: ["n2"] },
      { key: "payments-0", topic: "payments", replicas: ["n1", "n3", "n2"] },
      { key: "payments-1", topic: "payments", replicas: ["n2", "n1", "n3"] },
    ],
    offsets: { key: "__consumer_offsets-17", topic: "__consumer_offsets", replicas: ["n3", "n1", "n2"] },
    bootstrap: ["n1", "n2"],
  },
};

export type Highlight = null | "leaders" | "controllers" | "coordinator" | "bootstrap";
export type Selection = null | { type: "node"; id: string } | { type: "part"; key: string };

export interface State {
  down: string[];
  /** current leader per partition key; null = offline */
  leaders: Record<string, string | null>;
  /** which voter currently leads the Raft quorum; null = no quorum */
  active: string | null;
  /** newest action first; each action is its lines in order */
  log: string[][];
}

export const votes = (k: Kind) => k !== "broker";
export const stores = (k: Kind) => k !== "controller";

export function initial(L: Layout): State {
  const leaders: Record<string, string | null> = {};
  for (const p of [...L.parts, L.offsets]) leaders[p.key] = p.replicas[0];
  return { down: [], leaders, active: L.nodes.find((n) => votes(n.kind))!.id, log: [] };
}

export function allParts(L: Layout) {
  return [...L.parts, L.offsets];
}

export function nameOf(L: Layout, id: string | null) {
  return id ? (L.nodes.find((n) => n.id === id)?.name ?? id) : "—";
}

/** Recompute the quorum leader after a change in who is alive. */
function electController(L: Layout, down: string[], prev: string | null, log: string[]): string | null {
  const voters = L.nodes.filter((n) => votes(n.kind));
  const alive = voters.filter((n) => !down.includes(n.id));
  if (alive.length <= voters.length / 2) {
    if (prev) log.push(`Quorum lost: ${alive.length} of ${voters.length} controller voters alive, a majority is ${Math.floor(voters.length / 2) + 1}. Metadata is frozen.`);
    if (prev) log.push(`The data plane keeps running: brokers serve Produce and Fetch with their last metadata, and consumer groups keep committing. What stops is every change — no new leaders, no ISR shrink (so acks=all writes stall once a follower dies), no topic or config changes — until a voter returns.`);
    return null;
  }
  if (prev && !down.includes(prev)) return prev;
  const next = alive[0].id;
  log.push(
    prev
      ? `${nameOf(L, prev)} was the active controller. The surviving voters hold a Raft election: ${nameOf(L, next)} wins and becomes the active controller.`
      : `Quorum restored (${alive.length} of ${voters.length} voters). ${nameOf(L, next)} is elected active controller.`,
  );
  return next;
}

/** Give every leaderless partition a leader from its live, in-sync replicas. */
function electLeaders(L: Layout, s: State, log: string[]) {
  if (!s.active) return;
  for (const p of allParts(L)) {
    const cur = s.leaders[p.key];
    if (cur && !s.down.includes(cur)) continue;
    const next = p.replicas.find((r) => !s.down.includes(r) && !p.lag?.includes(r)) ?? null;
    if (next === cur) continue;
    s.leaders[p.key] = next;
    if (next) log.push(`${p.key}: ${nameOf(L, s.active)} (active controller) elects ${nameOf(L, next)} as leader — it is the first live replica in the ISR.`);
    else log.push(`${p.key}: no live in-sync replica left, so it goes OFFLINE. Unclean election is off, so an out-of-sync copy is not promoted.`);
  }
}

export function kill(L: Layout, prev: State, id: string): State {
  const log: string[] = [];
  const s: State = { ...prev, down: [...prev.down, id], leaders: { ...prev.leaders } };
  const n = L.nodes.find((x) => x.id === id)!;
  log.push(`${n.name} crashes.`);

  if (votes(n.kind)) s.active = electController(L, s.down, prev.active, log);

  if (stores(n.kind)) {
    const lost = allParts(L).filter((p) => prev.leaders[p.key] === id);
    if (lost.length && !s.active) {
      for (const p of lost) {
        s.leaders[p.key] = null;
        log.push(`${p.key} lost its leader, and with no active controller nobody can elect a new one — OFFLINE.`);
      }
    }
    electLeaders(L, s, log);
    if (prev.leaders[L.offsets.key] === id)
      log.push(`Group coordinator for ${GROUP} moves with ${L.offsets.key}'s leadership → ${nameOf(L, s.leaders[L.offsets.key])}. Consumers find it again with FindCoordinator; a rebalance follows.`);
    if (L.bootstrap.includes(id)) {
      const left = L.bootstrap.filter((b) => !s.down.includes(b));
      log.push(
        left.length
          ? `${n.name} is in bootstrap.servers. New clients just try the next address (${left.join(", ")}). Running clients don't care — they already have the full metadata.`
          : `Every address in bootstrap.servers is down. NEW clients cannot start, even though other brokers are alive — they are not in the list.`,
      );
    }
  }
  return { ...s, log: [log, ...prev.log].slice(0, 8) };
}

export function restart(L: Layout, prev: State, id: string): State {
  const log: string[] = [];
  const s: State = { ...prev, down: prev.down.filter((d) => d !== id), leaders: { ...prev.leaders } };
  const n = L.nodes.find((x) => x.id === id)!;
  log.push(`${n.name} restarts.`);
  if (votes(n.kind)) {
    const before = prev.active;
    s.active = electController(L, s.down, prev.active, log);
    if (before && s.active === before) log.push(`It rejoins the quorum as a standby voter and replays the metadata log it missed.`);
  }
  if (stores(n.kind))
    log.push(`Its replicas rejoin as followers and fetch what they missed; each re-enters the ISR once caught up. It does NOT take leadership back — that waits for preferred leader election.`);
  // a returning voter can restore the quorum, which unblocks every offline partition
  electLeaders(L, s, log);
  return { ...s, log: [log, ...prev.log].slice(0, 8) };
}

export function preferred(L: Layout, prev: State): State {
  const log: string[] = ["Preferred leader election runs (Kafka checks for this every 5 min by default)."];
  const s: State = { ...prev, leaders: { ...prev.leaders } };
  if (!s.active) {
    log.push("Preferred leader election needs an active controller — none right now.");
  } else {
    for (const p of allParts(L)) {
      const want = p.replicas[0];
      if (s.leaders[p.key] !== want && !s.down.includes(want) && !p.lag?.includes(want)) {
        log.push(`${p.key}: leadership moves back to its preferred replica ${nameOf(L, want)}.`);
        s.leaders[p.key] = want;
      }
    }
    if (log.length === 1) log.push("Every partition is already led by its preferred replica (or it is down).");
  }
  return { ...s, log: [log, ...prev.log].slice(0, 8) };
}
