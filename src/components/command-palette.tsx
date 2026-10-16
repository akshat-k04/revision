"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { SearchEntry } from "@/lib/content";

/** Subsequence match: "acsel" finds "Activity Selection". Returns null if no match. */
function score(entry: SearchEntry, query: string): number | null {
  if (!query) return 0;
  const q = query.toLowerCase();
  const haystack = `${entry.context} ${entry.title}`.toLowerCase();

  // Exact substring ranks above a scattered subsequence.
  const direct = haystack.indexOf(q);
  if (direct !== -1) return direct;

  let i = 0;
  let lastHit = -1;
  let gaps = 0;
  for (let c = 0; c < haystack.length && i < q.length; c++) {
    if (haystack[c] === q[i]) {
      if (lastHit !== -1) gaps += c - lastHit - 1;
      lastHit = c;
      i++;
    }
  }
  return i === q.length ? 1000 + gaps : null;
}

export function CommandPalette({ entries }: { entries: SearchEntry[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const results = useMemo(() => {
    return entries
      .map((entry) => ({ entry, s: score(entry, query) }))
      .filter((r): r is { entry: SearchEntry; s: number } => r.s !== null)
      .sort((a, b) => a.s - b.s)
      .slice(0, 12)
      .map((r) => r.entry);
  }, [entries, query]);

  const openPalette = useCallback(() => {
    setQuery("");                       // reset here rather than in an effect,
    setActive(0);                       // which would cost a second render
    setOpen(true);
  }, []);

  // Global open/close shortcut.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => {
          if (!v) { setQuery(""); setActive(0); }
          return !v;
        });
      }
      if (e.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Focusing is a DOM side effect, which is what an effect is actually for.
  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  // Keep the highlighted row in view when arrowing past the fold.
  useEffect(() => {
    listRef.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [active]);

  function go(entry: SearchEntry) {
    setOpen(false);
    router.push(entry.href);
  }

  function onInputKey(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => (i + 1) % Math.max(results.length, 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (i - 1 + results.length) % Math.max(results.length, 1));
    } else if (e.key === "Enter" && results[active]) {
      e.preventDefault();
      go(results[active]);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={openPalette}
        className="flex h-9 items-center gap-2 rounded-md border border-border-base px-2.5 text-[13px] text-fg-faint transition-colors hover:border-border-strong hover:text-fg-muted"
      >
        <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
        <span className="hidden sm:inline">Jump to…</span>
        <kbd className="hidden rounded border border-border-base bg-bg-sunken px-1 font-mono text-[10px] sm:inline">
          ⌘K
        </kbd>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-[100] flex items-start justify-center bg-black/40 px-3 pt-[8vh] backdrop-blur-sm sm:px-4 sm:pt-[12vh]"
          onClick={() => setOpen(false)}
          role="presentation"
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-xl border border-border-strong bg-bg-raised shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);           // a new query invalidates the highlight
              }}
              onKeyDown={onInputKey}
              placeholder="Jump to a topic or problem…"
              aria-label="Search topics and problems"
              className="w-full border-b border-border-base bg-transparent px-4 py-3.5 text-[15px] outline-none placeholder:text-fg-faint"
            />

            <ul ref={listRef} className="max-h-[60vh] overflow-y-auto overscroll-contain p-1.5">
              {results.length === 0 && (
                <li className="px-3 py-6 text-center text-sm text-fg-faint">No match</li>
              )}
              {results.map((entry, i) => (
                <li key={entry.href}>
                  <button
                    type="button"
                    onMouseEnter={() => setActive(i)}
                    onClick={() => go(entry)}
                    className={`flex w-full items-baseline gap-2.5 rounded-lg px-3 py-2 text-left transition-colors ${
                      i === active ? "bg-accent-soft" : ""
                    }`}
                  >
                    <span
                      className={`font-mono text-[10px] tracking-wide uppercase ${
                        entry.kind === "topic" || entry.kind === "subject"
                          ? "text-accent"
                          : "text-fg-faint"
                      }`}
                    >
                      {entry.kind === "subject"
                        ? "subj"
                        : entry.kind === "topic"
                          ? "topic"
                          : entry.kind === "template"
                            ? "tpl"
                            : "q"}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{entry.title}</span>
                      {entry.context && (
                        <span className="block truncate text-xs text-fg-faint">
                          {entry.context}
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>

            <div className="flex gap-4 border-t border-border-base px-4 py-2 font-mono text-[10px] text-fg-faint">
              <span>↑↓ move</span>
              <span>⏎ open</span>
              <span>esc close</span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
