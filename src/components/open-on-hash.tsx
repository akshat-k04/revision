"use client";

import { useEffect } from "react";

/**
 * Anchors can scroll to a <details> but cannot open it, so a nav link to a
 * collapsed template would land on a closed box. Open whatever the hash points at.
 */
export function OpenOnHash() {
  useEffect(() => {
    function reveal() {
      const id = decodeURIComponent(window.location.hash.slice(1));
      if (!id) return;
      const el = document.getElementById(id);
      if (el instanceof HTMLDetailsElement) {
        el.open = true;
        // Re-scroll: the browser measured the element while it was collapsed.
        requestAnimationFrame(() => el.scrollIntoView({ block: "start" }));
      }
    }
    reveal();
    window.addEventListener("hashchange", reveal);
    return () => window.removeEventListener("hashchange", reveal);
  }, []);

  return null;
}
