"use client";

import { useEffect, useId, useRef, useState } from "react";

/* ------------------------------------------------------------------ *
 * <Mermaid> — renders a ```mermaid fence (class, sequence, state and
 * flow diagrams). The remark plugin in lib/mdx turns the fence into
 * <Mermaid code="…" />, because next-mdx-remote drops `{…}` props.
 *
 * Mermaid is loaded only on pages that have a diagram, and painted
 * from the reading panel's own tokens so it follows the dark theme.
 * ------------------------------------------------------------------ */

function token(el: Element, name: string) {
  return getComputedStyle(el).getPropertyValue(name).trim();
}

export function Mermaid({ code }: { code: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const id = "m" + useId().replace(/[^a-zA-Z0-9]/g, "");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const el = ref.current;
    if (!el) return;

    (async () => {
      const mermaid = (await import("mermaid")).default;
      const t = (n: string) => token(el, n);
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        theme: "base",
        fontFamily: "var(--font-inter), ui-sans-serif, system-ui, sans-serif",
        themeVariables: {
          darkMode: true,
          background: t("--bg-raised"),
          primaryColor: t("--accent-soft"),
          primaryTextColor: t("--fg"),
          primaryBorderColor: t("--accent"),
          secondaryColor: t("--bg-sunken"),
          tertiaryColor: t("--bg-raised"),
          lineColor: t("--fg-faint"),
          textColor: t("--fg"),
          mainBkg: t("--accent-soft"),
          nodeBorder: t("--accent"),
          clusterBkg: t("--bg-sunken"),
          clusterBorder: t("--border-strong"),
          titleColor: t("--fg-muted"),
          edgeLabelBackground: t("--bg-raised"),
          actorBkg: t("--accent-soft"),
          actorBorder: t("--accent"),
          actorTextColor: t("--fg"),
          signalColor: t("--fg-muted"),
          signalTextColor: t("--fg"),
          labelBoxBkgColor: t("--bg-sunken"),
          noteBkgColor: t("--insight-bg"),
          noteBorderColor: t("--insight-border"),
          noteTextColor: t("--fg"),
          fontSize: "13px",
        },
      });
      try {
        const { svg } = await mermaid.render(id, code);
        if (!cancelled) el.innerHTML = svg;
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [code, id]);

  return (
    <figure className="not-prose my-6 overflow-x-auto rounded-xl border border-border-base bg-bg-raised p-4">
      {error ? (
        <pre className="text-[12px] whitespace-pre-wrap text-pitfall">{error}</pre>
      ) : (
        <div ref={ref} className="flex min-h-16 justify-center [&_svg]:h-auto [&_svg]:max-w-full" />
      )}
    </figure>
  );
}
