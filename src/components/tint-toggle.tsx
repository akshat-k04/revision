"use client";

import { useEffect, useState } from "react";

type Tint = "blue" | "yellow";

/** Runs before paint so the saved tint is applied without a flash. */
export const TINT_INIT_SCRIPT = `
(function () {
  try {
    if (localStorage.getItem("tint") === "yellow")
      document.documentElement.classList.add("tint-yellow");
  } catch (e) {}
})();
`;

export function TintToggle() {
  const [tint, setTint] = useState<Tint | null>(null);

  useEffect(() => {
    // Genuinely reading from an external system: the class is written by the
    // pre-hydration script in <head>, so it cannot be known during render
    // without causing a server/client mismatch.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTint(document.documentElement.classList.contains("tint-yellow") ? "yellow" : "blue");
  }, []);

  function toggle() {
    const next: Tint = tint === "yellow" ? "blue" : "yellow";
    document.documentElement.classList.toggle("tint-yellow", next === "yellow");
    localStorage.setItem("tint", next);
    setTint(next);
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={`Background tint: ${tint ?? "blue"}. Click to switch.`}
      title="Switch background tint"
      className="flex size-8 items-center justify-center rounded-md border border-border-base transition-colors hover:border-border-strong"
    >
      {/* Rendered only once mounted, so SSR and client markup agree. */}
      <span
        aria-hidden
        className="size-3.5 rounded-full border border-border-strong"
        style={{ background: tint === "yellow" ? "#ece5d2" : "#e1e5ec" }}
      />
    </button>
  );
}
