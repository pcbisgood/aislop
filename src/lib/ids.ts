import { randomBytes } from "node:crypto";

const ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz"; // Crockford-ish, no i/l/o/u

/** Monotonic-ish ULID: 10 chars time + 16 chars randomness. */
export function ulid(at: Date = new Date()): string {
  let time = BigInt(at.getTime());
  const out: string[] = new Array(10);
  for (let i = 9; i >= 0; i -= 1) {
    out[i] = ALPHABET[Number(time & 31n)];
    time >>= 5n;
  }
  const rand = randomBytes(16);
  let randPart = "";
  for (let i = 0; i < 16; i += 1) {
    randPart += ALPHABET[rand[i]! % 32];
  }
  return out.join("") + randPart;
}

export function newId(prefix: string): string {
  return `${prefix}_${ulid()}`;
}

export function slugify(input: string): string {
  return input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 72);
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

/** Versions must never be reused inside a component. */
export function nextPatchVersion(current: string | null): string {
  if (!current) return "1.0.0";
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(current);
  if (!m) return "1.0.1";
  return `${m[1]}.${m[2]}.${Number(m[3]) + 1}`;
}
