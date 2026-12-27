"use client";

import { useState } from "react";

/* ------------------------------------------------------------------ *
 * <VendingMachineDemo> — the State pattern, live.
 *
 * Same logic as the Java on the Behavioural page: the machine forwards
 * every action to its current state object, and that object decides
 * both the reply and the next state. Price 20, starts with 1 in stock.
 * ------------------------------------------------------------------ */

type StateName = "Idle" | "HasMoney" | "Dispensing" | "OutOfStock";
type Action = "insert10" | "select" | "cancel" | "refill";

interface Machine {
  state: StateName;
  balance: number;
  stock: number;
}

const PRICE = 20;
const STATES: StateName[] = ["Idle", "HasMoney", "Dispensing", "OutOfStock"];

/** One function per state class: (machine, action) -> [next machine, message]. */
const HANDLERS: Record<StateName, (m: Machine, a: Action) => [Machine, string]> = {
  Idle: (m, a) => {
    if (a === "insert10") return [{ ...m, state: "HasMoney", balance: m.balance + 10 }, `Coin 10 accepted. Balance ${m.balance + 10}.`];
    if (a === "refill") return [{ ...m, stock: m.stock + 3 }, `Refilled. Stock ${m.stock + 3}.`];
    return [m, a === "select" ? "Insert money first." : "Nothing to cancel."];
  },
  HasMoney: (m, a) => {
    if (a === "insert10") return [{ ...m, balance: m.balance + 10 }, `Coin 10 accepted. Balance ${m.balance + 10}.`];
    if (a === "cancel") return [{ ...m, state: "Idle", balance: 0 }, `Refunded ${m.balance}.`];
    if (a === "refill") return [{ ...m, stock: m.stock + 3 }, `Refilled. Stock ${m.stock + 3}.`];
    if (m.balance < PRICE) return [m, `Need ${PRICE - m.balance} more.`];
    // HasMoney -> Dispensing, and Dispensing immediately dispenses.
    return HANDLERS.Dispensing({ ...m, state: "Dispensing" }, "select");
  },
  Dispensing: (m) => {
    const stock = m.stock - 1;
    return [
      { state: stock === 0 ? "OutOfStock" : "Idle", balance: 0, stock },
      `Dispensed. Change ${m.balance - PRICE}. → ${stock === 0 ? "OutOfStock" : "Idle"}`,
    ];
  },
  OutOfStock: (m, a) => {
    if (a === "refill") return [{ ...m, state: "Idle", stock: m.stock + 3 }, `Refilled. Stock ${m.stock + 3}.`];
    return [m, a === "insert10" ? "Sold out. Coin 10 returned." : a === "cancel" ? "Nothing to cancel." : "Sold out."];
  },
};

const ACTIONS: { id: Action; label: string }[] = [
  { id: "insert10", label: "insertCoin(10)" },
  { id: "select", label: "selectProduct()" },
  { id: "cancel", label: "cancel()" },
  { id: "refill", label: "refill(3)" },
];

const BTN = "rounded-md border px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors";
const START: Machine = { state: "Idle", balance: 0, stock: 1 };

export function VendingMachineDemo() {
  const [m, setM] = useState<Machine>(START);
  const [log, setLog] = useState<string[]>([]);

  function act(a: Action) {
    const from = m.state;
    const [next, msg] = HANDLERS[from](m, a);
    setM(next);
    setLog((l) => [`${from}.${ACTIONS.find((x) => x.id === a)!.label} — ${msg}`, ...l].slice(0, 8));
  }

  return (
    <figure className="not-prose my-6 overflow-hidden rounded-xl border border-border-base bg-bg-raised">
      <figcaption className="border-b border-border-base px-4 py-2 font-mono text-[11px] tracking-[0.06em] text-fg-faint uppercase">
        Vending machine · price {PRICE}
      </figcaption>
      <div className="space-y-4 p-4 text-[13px]">
        <div className="flex flex-wrap gap-2">
          {STATES.map((s) => (
            <span
              key={s}
              className={`rounded-full border px-3 py-1 font-mono text-[12px] ${
                s === m.state ? "border-accent bg-accent-soft text-accent" : "border-border-base text-fg-faint"
              }`}
            >
              {s}State
            </span>
          ))}
          <span className="ml-auto font-mono text-[12px] text-fg-muted">
            balance {m.balance} · stock {m.stock}
          </span>
        </div>

        <div className="flex flex-wrap gap-2">
          {ACTIONS.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => act(a.id)}
              className={`${BTN} border-border-strong text-fg hover:border-accent hover:text-accent`}
            >
              {a.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setM(START);
              setLog([]);
            }}
            className={`${BTN} border-border-base text-fg-faint hover:text-fg`}
          >
            reset
          </button>
        </div>

        <ol className="m-0 min-h-24 list-none space-y-1 rounded-md bg-bg-sunken p-3 font-mono text-[12px] text-fg-muted">
          {log.length === 0 && <li className="text-fg-faint">Press an action. The same call means something different in each state.</li>}
          {log.map((l, i) => (
            <li key={i} className={i === 0 ? "text-fg" : ""}>
              {l}
            </li>
          ))}
        </ol>
      </div>
    </figure>
  );
}
