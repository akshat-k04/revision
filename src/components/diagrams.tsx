import { Children, cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";

/* ------------------------------------------------------------------ *
 * Diagram components for concept notes (Kafka and later subjects).
 *
 * All server-rendered, zero client JS, painted only with theme tokens so
 * they follow the dark reading panel. `not-prose` keeps the typography
 * plugin's margins and colours out of them.
 * ------------------------------------------------------------------ */

function Frame({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <figure className="not-prose my-6 overflow-hidden rounded-xl border border-border-base bg-bg-raised">
      {title && (
        <figcaption className="border-b border-border-base px-4 py-2 font-mono text-[11px] tracking-[0.06em] text-fg-faint uppercase">
          {title}
        </figcaption>
      )}
      <div className="p-4">{children}</div>
    </figure>
  );
}

const prose = "text-[13.5px] leading-relaxed text-fg-muted [&_code]:rounded [&_code]:bg-bg-sunken [&_code]:px-1 [&_code]:py-px [&_code]:text-[12px] [&_p]:my-1 [&_strong]:text-fg";

/* ------------------------------------------------------------------ *
 * <Flow> — a numbered pipeline of hops, top to bottom.
 *
 *   <Flow title="Life of a message">
 *     <Step actor="Producer" title="Pick a partition">…<Breaks>…</Breaks></Step>
 *   </Flow>
 * ------------------------------------------------------------------ */

export function Flow({ title, children }: { title?: string; children: ReactNode }) {
  const steps = Children.toArray(children).filter(isValidElement) as ReactElement<StepProps>[];
  return (
    <Frame title={title}>
      <ol className="m-0 list-none p-0">
        {steps.map((s, i) => cloneElement(s, { key: i, n: i + 1, last: i === steps.length - 1 }))}
      </ol>
    </Frame>
  );
}

interface StepProps {
  actor?: string;
  title: string;
  children?: ReactNode;
  n?: number;
  last?: boolean;
}

export function Step({ actor, title, children, n, last }: StepProps) {
  return (
    <li className="relative grid grid-cols-[1.75rem_1fr] gap-x-3 pb-4 last:pb-0">
      {!last && <span aria-hidden className="absolute top-7 bottom-0 left-[0.8125rem] w-px bg-border-strong" />}
      <span className="z-10 flex size-7 items-center justify-center rounded-full border border-accent bg-accent-soft font-mono text-[12px] font-semibold text-accent">
        {n}
      </span>
      <div className="min-w-0 pt-0.5">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          {actor && (
            <span className="rounded border border-border-strong px-1.5 py-px font-mono text-[10.5px] tracking-wide text-fg-muted uppercase">
              {actor}
            </span>
          )}
          <span className="text-[14.5px] font-semibold text-fg">{title}</span>
        </div>
        {children && <div className={`mt-1 ${prose}`}>{children}</div>}
      </div>
    </li>
  );
}

/** "What can go wrong at this hop" — sits inside a <Step>. */
export function Breaks({ children }: { children: ReactNode }) {
  return (
    // Spans, not divs: MDX often folds <Breaks> into the step's paragraph, and a <div> inside a <p> is
    // invalid HTML that breaks hydration.
    <span className="mt-2 block rounded-md border border-pitfall-border bg-pitfall-bg px-3 py-1.5">
      <span className="block font-mono text-[10px] font-semibold tracking-[0.08em] text-pitfall uppercase">
        Breaks here
      </span>
      <span className="block [&_p]:my-0.5">{children}</span>
    </span>
  );
}

/* ------------------------------------------------------------------ *
 * <Sequence> — lifelines and request arrows between components.
 *
 *   <Sequence actors="Producer, Leader, Follower">
 *
 * `actors` is a comma-separated string, not an array: next-mdx-remote strips
 * {…} expressions from MDX props, so only plain strings survive.
 *     <Msg from="Producer" to="Leader">Produce</Msg>
 *     <Msg from="Leader" to="Producer" reply>ack</Msg>
 *     <Msg from="Leader" to="Producer" lost>ack</Msg>
 *     <Event at="Leader" tone="bad">crashes</Event>
 *   </Sequence>
 * ------------------------------------------------------------------ */

interface RowProps {
  actors?: string[];
}

export function Sequence({
  actors: actorList,
  title,
  children,
}: {
  actors: string;
  title?: string;
  children: ReactNode;
}) {
  const actors = actorList.split(",").map((a) => a.trim()).filter(Boolean);
  const cols = `repeat(${actors.length}, minmax(5.5rem, 1fr))`;
  const rows = Children.toArray(children).filter(isValidElement) as ReactElement<RowProps>[];

  return (
    <Frame title={title}>
      <div className="-mx-1 overflow-x-auto px-1">
        <div className="relative" style={{ minWidth: `${actors.length * 5.5}rem` }}>
          {/* lifelines */}
          <div aria-hidden className="absolute inset-0 grid" style={{ gridTemplateColumns: cols }}>
            {actors.map((a) => (
              <div key={a} className="flex justify-center pt-8">
                <span className="w-px bg-border-strong" />
              </div>
            ))}
          </div>

          <div className="relative grid" style={{ gridTemplateColumns: cols }}>
            {actors.map((a) => (
              <div key={a} className="flex justify-center px-1 pb-3">
                <span className="rounded-md border border-border-strong bg-bg-sunken px-2 py-1 text-center font-mono text-[11px] leading-tight font-semibold text-fg">
                  {a}
                </span>
              </div>
            ))}
          </div>

          <div className="relative space-y-1 pb-1">
            {rows.map((r, i) => cloneElement(r, { key: i, actors }))}
          </div>
        </div>
      </div>
    </Frame>
  );
}

function col(actors: string[] | undefined, name: string): number {
  const i = actors?.indexOf(name) ?? -1;
  if (i < 0) throw new Error(`Sequence: unknown actor "${name}" — expected one of ${actors?.join(", ")}`);
  return i;
}

export function Msg({
  from,
  to,
  reply,
  lost,
  fail,
  children,
  actors,
}: {
  from: string;
  to: string;
  /** a response: dashed, muted */
  reply?: boolean;
  /** never arrives: stops short, ends in ✗ */
  lost?: boolean;
  /** arrives but is rejected / errors */
  fail?: boolean;
  children: ReactNode;
} & RowProps) {
  const n = actors?.length ?? 1;
  const a = col(actors, from);
  const b = col(actors, to);
  const grid = { display: "grid", gridTemplateColumns: `repeat(${n}, minmax(5.5rem, 1fr))` };

  if (a === b) {
    return (
      <div style={grid}>
        <div style={{ gridColumn: `${a + 1}` }} className="flex justify-center px-1">
          <span className="rounded border border-border-base bg-bg px-2 py-0.5 text-center text-[12px] leading-snug text-fg-muted">
            {children}
          </span>
        </div>
      </div>
    );
  }

  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  const span = hi - lo + 1;
  const right = b > a;
  const color = lost || fail ? "var(--pitfall)" : reply ? "var(--fg-faint)" : "var(--accent)";
  const style = lost || reply ? "dashed" : "solid";

  return (
    <div style={grid}>
      <div style={{ gridColumn: `${lo + 1} / ${hi + 2}`, marginInline: `${50 / span}%` }} className="py-1">
        <div className="px-1 text-center text-[12px] leading-snug" style={{ color: lost || fail ? color : "var(--fg)" }}>
          {children}
        </div>
        <div className={`relative mt-1 flex items-center ${right ? "" : "flex-row-reverse"}`}>
          <span
            className="h-0"
            style={{ borderTop: `2px ${style} ${color}`, width: lost ? "60%" : "100%" }}
          />
          {lost ? (
            <span className="px-1 font-mono text-[13px] leading-none font-bold" style={{ color }}>
              ✗
            </span>
          ) : (
            <span
              aria-hidden
              className="absolute top-1/2 size-0 -translate-y-1/2"
              style={{
                [right ? "right" : "left"]: "-2px",
                borderTop: "5px solid transparent",
                borderBottom: "5px solid transparent",
                [right ? "borderLeft" : "borderRight"]: `7px solid ${color}`,
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}

const TONE = {
  bad: "border-pitfall-border bg-pitfall-bg text-pitfall",
  good: "border-proof-border bg-proof-bg text-proof",
  info: "border-insight-border bg-insight-bg text-insight",
};

/** Something that happens on a lifeline (a crash, a timer) or across all of them. */
export function Event({
  at,
  tone = "info",
  children,
  actors,
}: {
  /** an actor name, or omit to span every lifeline */
  at?: string;
  tone?: keyof typeof TONE;
  children: ReactNode;
} & RowProps) {
  const n = actors?.length ?? 1;
  const column = at ? `${col(actors, at) + 1}` : `1 / ${n + 1}`;
  return (
    <div style={{ display: "grid", gridTemplateColumns: `repeat(${n}, minmax(5.5rem, 1fr))` }} className="py-1">
      <div style={{ gridColumn: column }} className="flex justify-center px-1">
        <span className={`rounded-md border px-2 py-0.5 text-center text-[12px] leading-snug font-medium ${TONE[tone]}`}>
          {children}
        </span>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * <Cluster> — brokers and the partition replicas they hold.
 *
 *   <Cluster title="3 brokers, RF = 3">
 *     <Broker name="Broker 1"><R leader>P0</R><R>P1</R></Broker>
 *     <Broker name="Broker 2" down><R lag>P0</R></Broker>
 *   </Cluster>
 * ------------------------------------------------------------------ */

export function Cluster({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <Frame title={title}>
      <div className="flex flex-wrap gap-3">{children}</div>
      <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[10.5px] text-fg-faint">
        <span><Chip kind="leader">P</Chip> leader</span>
        <span><Chip kind="isr">P</Chip> follower, in sync</span>
        <span><Chip kind="lag">P</Chip> follower, out of ISR</span>
      </p>
    </Frame>
  );
}

export function Broker({
  name,
  note,
  down,
  children,
}: {
  name: string;
  /** a small tag after the name, e.g. "controller" or "coordinator" */
  note?: string;
  down?: boolean;
  children?: ReactNode;
}) {
  return (
    <div
      className={`min-w-[8.5rem] flex-1 rounded-lg border p-2.5 ${
        down ? "border-pitfall-border bg-pitfall-bg" : "border-border-strong bg-bg"
      }`}
    >
      <div className="mb-2 flex flex-wrap items-center gap-1.5">
        <span className={`font-mono text-[12px] font-semibold ${down ? "text-pitfall line-through" : "text-fg"}`}>
          {name}
        </span>
        {note && (
          <span className="rounded bg-insight-bg px-1 font-mono text-[10px] text-insight">{note}</span>
        )}
        {down && <span className="font-mono text-[10px] font-bold text-pitfall">DOWN</span>}
      </div>
      <div className={`flex flex-wrap gap-1.5 ${down ? "opacity-50" : ""}`}>{children}</div>
    </div>
  );
}

function Chip({ kind, children }: { kind: "leader" | "isr" | "lag"; children: ReactNode }) {
  const cls = {
    leader: "border-accent bg-accent text-accent-fg",
    isr: "border-accent text-accent",
    lag: "border-dashed border-fg-faint text-fg-faint",
  }[kind];
  return <span className={`inline-block rounded border px-1.5 py-px font-mono text-[11px] font-semibold ${cls}`}>{children}</span>;
}

/** One partition replica on a broker. Default is an in-sync follower. */
export function R({ leader, lag, children }: { leader?: boolean; lag?: boolean; children: ReactNode }) {
  return <Chip kind={leader ? "leader" : lag ? "lag" : "isr"}>{children}</Chip>;
}
