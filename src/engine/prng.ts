/** Stable, platform-independent seed helpers. No crypto or backend is required. */

export function hashString(input: string): number {
  let hash = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  // Final avalanche so similar labels ("AQUIFER-9421" / "AQUIFER-9422") diverge.
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b) >>> 0;
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35) >>> 0;
  hash ^= hash >>> 16;
  return hash >>> 0;
}

export function mixSeed(seed: number, salt: number): number {
  let value = (seed ^ Math.imul(salt + 1, 0x9e3779b1)) >>> 0;
  value ^= value >>> 15;
  value = Math.imul(value, 0x2c1b3c6d) >>> 0;
  value ^= value >>> 12;
  value = Math.imul(value, 0x297a2d39) >>> 0;
  value ^= value >>> 15;
  return value >>> 0;
}

/** Mulberry32 — compact, fast, and identical across browsers and runtimes. */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function utcDateString(date: Date = new Date()): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function dailySeedLabel(date: string): string {
  return `DAILY-${date}`;
}

/** Short, unambiguous, easy-to-read seed code (32 symbols, no 0/O/1/I). */
export const SEED_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
export const SEED_PATTERN = /^[2-9A-HJ-NP-Z]{3}-[2-9A-HJ-NP-Z]{3}$/;

/** A fresh random seed label like "K7M-Q2X" — every new field gets a new one. */
export function randomSeedLabel(): string {
  const values = new Uint32Array(6);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(values);
  } else {
    for (let i = 0; i < values.length; i += 1) values[i] = Math.floor(Math.random() * 0xffffffff);
  }
  const chars = Array.from(values, (value) => SEED_ALPHABET[value % SEED_ALPHABET.length]);
  return `${chars.slice(0, 3).join("")}-${chars.slice(3).join("")}`;
}

export function normalizeSeedLabel(raw: string): string {
  const trimmed = raw.trim().replace(/\s+/g, "-").replace(/[^A-Za-z0-9_.:-]/g, "").toUpperCase();
  return trimmed.slice(0, 48) || randomSeedLabel();
}
