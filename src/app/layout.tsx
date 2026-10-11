import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import Link from "next/link";
import { getTopics } from "@/lib/content";
import { Sidebar, MobileNav } from "@/components/sidebar";
import { ThemeToggle, THEME_INIT_SCRIPT } from "@/components/theme-toggle";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const jetbrains = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "DSA Handbook",
    template: "%s · DSA Handbook",
  },
  description:
    "Data structures and algorithms explained from the idea down to the code — the thinking, the complexity derivation, and a C++ implementation for each.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const topics = getTopics();

  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className={`${inter.variable} ${jetbrains.variable} antialiased`}>
        <header className="sticky top-0 z-50 border-b border-border-base bg-bg/85 backdrop-blur">
          <div className="mx-auto flex h-14 max-w-[90rem] items-center gap-4 px-6">
            <Link href="/" className="flex items-center gap-2.5 font-semibold tracking-tight">
              <span
                aria-hidden
                className="flex size-6 items-center justify-center rounded bg-accent font-mono text-[11px] font-bold text-accent-fg"
              >
                ƒ
              </span>
              DSA Handbook
            </Link>

            <div className="ml-auto flex items-center gap-2">
              <ThemeToggle />
              <MobileNav topics={topics} />
            </div>
          </div>
        </header>

        <div className="mx-auto flex max-w-[90rem] gap-0 px-6">
          <Sidebar topics={topics} />
          {children}
        </div>
      </body>
    </html>
  );
}
