"use client";

import { useEffect, useState } from "react";

type Theme = "light" | "dark";

/** Runs before paint so the stored theme is applied without a flash. */
export const THEME_INIT_SCRIPT = `
(function () {
  try {
    // Light by DEFAULT — the OS preference is deliberately ignored. Dark is
    // opt-in via the toggle, which is what localStorage records.
    var stored = localStorage.getItem("theme");
    document.documentElement.classList.add(stored === "dark" ? "dark" : "light");
  } catch (e) {
    document.documentElement.classList.add("light");
  }
})();
`;

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme | null>(null);

  useEffect(() => {
    setTheme(document.documentElement.classList.contains("dark") ? "dark" : "light");
  }, []);

  function toggle() {
    const next: Theme = theme === "dark" ? "light" : "dark";
    document.documentElement.classList.remove("light", "dark");
    document.documentElement.classList.add(next);
    localStorage.setItem("theme", next);
    setTheme(next);
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label="Toggle colour theme"
      className="flex size-8 items-center justify-center rounded-md border border-border-base text-fg-muted transition-colors hover:border-border-strong hover:text-fg"
    >
      {/* Rendered only once mounted, so SSR and client markup agree. */}
      {theme === "dark" ? (
        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8">
          <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" />
        </svg>
      )}
    </button>
  );
}
