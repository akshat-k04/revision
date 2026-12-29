import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import Link from "next/link";
import { getSubjects, getPartGroups, getSearchIndex } from "@/lib/content";
import { Sidebar, MobileNav } from "@/components/sidebar";
import { CommandPalette } from "@/components/command-palette";
import { TintToggle, TINT_INIT_SCRIPT } from "@/components/tint-toggle";
import { OpenOnHash } from "@/components/open-on-hash";
import { RandomTopicButton } from "@/components/random-topic";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const jetbrains = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "Revision", template: "%s · DSA Revision" },
  description: "Rules, templates and problems for revising data structures and algorithms.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const nav = getSubjects().map((subject) => ({
    slug: subject.slug,
    title: subject.title,
    priority: subject.priority,
    parts: getPartGroups(subject).map((part) => ({
      id: part.id,
      title: part.title,
      topics: part.topics.map((t) => ({
        slug: t.slug,
        title: t.title,
        itemsLabel: t.itemsLabel,
        templates: t.templates.map((x) => ({ slug: x.slug, title: x.name })),
        questions: t.questions.map((q) => ({ slug: q.slug, title: q.title })),
      })),
    })),
  }));

  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: TINT_INIT_SCRIPT }} />
      </head>
      <body className={`${inter.variable} ${jetbrains.variable} antialiased`}>
        <OpenOnHash />
        <header className="sticky top-0 z-50 border-b border-border-base bg-bg/85 backdrop-blur">
          <div className="mx-auto flex h-14 max-w-[104rem] items-center gap-3 px-4 sm:px-6">
            <Link href="/" className="flex items-center gap-2.5 font-semibold tracking-tight">
              <span
                aria-hidden
                className="flex size-6 items-center justify-center rounded bg-accent font-mono text-[11px] font-bold text-accent-fg"
              >
                ƒ
              </span>
              <span className="hidden sm:inline">Revision</span>
            </Link>

            <div className="ml-auto flex items-center gap-2">
              <CommandPalette entries={getSearchIndex()} />
              <RandomTopicButton
                hrefs={nav.flatMap((s) =>
                  s.parts.flatMap((p) => p.topics.map((t) => `/${s.slug}/${t.slug}/`)),
                )}
                label="Random"
                title="Open a random topic from any subject"
              />
              <TintToggle />
              <MobileNav subjects={nav} />
            </div>
          </div>
        </header>

        <div className="mx-auto flex max-w-[104rem] gap-0 px-4 sm:px-6">
          <Sidebar subjects={nav} />
          {children}
        </div>
      </body>
    </html>
  );
}
