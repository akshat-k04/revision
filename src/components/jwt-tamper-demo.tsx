"use client";

import { useEffect, useState } from "react";

/* ------------------------------------------------------------------ *
 * <JwtTamperDemo> — a real HS256 token, signed with Web Crypto.
 *
 * The server's secret is fixed. The reader can change the payload
 * (the signature is left as it was) or re-sign with a secret they guess.
 * The server always verifies with its own secret, so only an untouched
 * token passes.
 * ------------------------------------------------------------------ */

const SERVER_SECRET = "server-secret-9f2c";
const HEADER = { alg: "HS256", typ: "JWT" };
const ORIGINAL = { sub: "42", role: "user", exp: 1767225600 };

const enc = new TextEncoder();

function b64url(bytes: Uint8Array): string {
  let s = "";
  bytes.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const b64urlJson = (o: unknown) => b64url(enc.encode(JSON.stringify(o)));

async function hmac(secret: string, text: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(text))));
}

type Role = "user" | "admin";

export function JwtTamperDemo() {
  const [role, setRole] = useState<Role>("user");
  const [resignWith, setResignWith] = useState<string | null>(null); // null = keep the server's signature
  const [guess, setGuess] = useState("password123");
  const [token, setToken] = useState<{ h: string; p: string; s: string } | null>(null);
  const [verdict, setVerdict] = useState<{ ok: boolean; expected: string } | null>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      const h = b64urlJson(HEADER);
      const originalP = b64urlJson(ORIGINAL);
      const p = b64urlJson({ ...ORIGINAL, role });
      // The signature the server issued covers the original payload.
      const issued = await hmac(SERVER_SECRET, `${h}.${originalP}`);
      const s = resignWith === null ? issued : await hmac(resignWith, `${h}.${p}`);
      const expected = await hmac(SERVER_SECRET, `${h}.${p}`);
      if (!live) return;
      setToken({ h, p, s });
      setVerdict({ ok: s === expected, expected });
    })();
    return () => {
      live = false;
    };
  }, [role, resignWith]);

  const BTN = "rounded-md border px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors";
  const on = "border-accent bg-accent-soft text-accent";
  const off = "border-border-strong text-fg hover:border-accent hover:text-accent";

  return (
    <figure className="not-prose my-6 overflow-hidden rounded-xl border border-border-base bg-bg-raised">
      <figcaption className="border-b border-border-base px-4 py-2 font-mono text-[11px] tracking-[0.06em] text-fg-faint uppercase">
        JWT · HS256 · the server&apos;s secret is hidden from you
      </figcaption>
      <div className="space-y-4 p-4 text-[13px]">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[11px] text-fg-faint">payload role:</span>
          {(["user", "admin"] as Role[]).map((r) => (
            <button key={r} type="button" onClick={() => setRole(r)} className={`${BTN} ${role === r ? on : off}`}>
              {r}
            </button>
          ))}
          <span className="ml-2 font-mono text-[11px] text-fg-faint">signature:</span>
          <button type="button" onClick={() => setResignWith(null)} className={`${BTN} ${resignWith === null ? on : off}`}>
            keep the issued one
          </button>
          <button type="button" onClick={() => setResignWith(guess)} className={`${BTN} ${resignWith !== null ? on : off}`}>
            re-sign with my guess
          </button>
          <input
            value={guess}
            onChange={(e) => {
              setGuess(e.target.value);
              if (resignWith !== null) setResignWith(e.target.value);
            }}
            aria-label="Guessed secret"
            className="w-36 rounded-md border border-border-base bg-bg px-2 py-1 font-mono text-[11px] text-fg"
          />
        </div>

        {token && verdict && (
          <>
            <div className="rounded-md bg-bg-sunken p-3 font-mono text-[11.5px] break-all">
              <span className="text-accent">{token.h}</span>.<span className="text-fg">{token.p}</span>.
              <span className={verdict.ok ? "text-fg-muted" : "text-pitfall"}>{token.s}</span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-md border border-border-base p-3">
                <div className="mb-1 font-mono text-[10px] tracking-[0.08em] text-fg-faint uppercase">
                  anyone can decode the payload
                </div>
                <pre className="m-0 font-mono text-[11.5px] whitespace-pre-wrap text-fg-muted">
                  {JSON.stringify({ ...ORIGINAL, role }, null, 1)}
                </pre>
              </div>
              <div className={`rounded-md border p-3 ${verdict.ok ? "border-border-base" : "border-pitfall-border bg-pitfall-bg"}`}>
                <div className="mb-1 font-mono text-[10px] tracking-[0.08em] text-fg-faint uppercase">
                  server: HMAC(its secret, header.payload)
                </div>
                <div className="font-mono text-[11px] break-all text-fg-muted">{verdict.expected}</div>
                <div className={`mt-2 font-semibold ${verdict.ok ? "text-accent" : "text-pitfall"}`}>
                  {verdict.ok
                    ? "✓ matches: 200 OK, role = " + role
                    : resignWith === null
                      ? "✗ payload changed, old signature no longer matches: 401"
                      : "✗ signed with the wrong secret: 401"}
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </figure>
  );
}
