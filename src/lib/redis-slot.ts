/* ------------------------------------------------------------------ *
 * Redis Cluster key → slot, exactly as the server computes it:
 * CRC16 (XMODEM: poly 0x1021, init 0) of the key — or of its hash tag —
 * mod 16384. Checked against the spec's vector CRC16("123456789") = 0x31C3.
 * ------------------------------------------------------------------ */

export const SLOTS = 16384;

function crc16(bytes: Uint8Array): number {
  let crc = 0;
  for (const b of bytes) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}

/**
 * The part of the key that is hashed. Only the FIRST `{` counts, closed by
 * the first `}` after it, and only if something is between them — so `{}x`
 * and `x{` hash the whole key.
 */
export function hashTag(key: string): string | null {
  const s = key.indexOf("{");
  if (s === -1) return null;
  const e = key.indexOf("}", s + 1);
  if (e === -1 || e === s + 1) return null;
  return key.slice(s + 1, e);
}

export function keySlot(key: string): number {
  return crc16(new TextEncoder().encode(hashTag(key) ?? key)) % SLOTS;
}

export const crc16ForTest = (s: string) => crc16(new TextEncoder().encode(s));
