import type { Config } from "../protocol";

const int = (v: unknown, min: number, max: number, fallback: number) =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : fallback;

/** Turns whatever the host sent into a valid config for this game; bad values fall back to defaults. */
/** A nickname may take this many cells on the big screen: 한글 5자 or 영문·숫자 10자. */
export const NICK_CELLS = 10;
/** What a person sees as one character: an accent stays with its letter, a family emoji is one. */
const graphemes = (s: string) =>
  typeof Intl.Segmenter === "function" ? [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(s)].map((g) => g.segment) : [...s];
/** Composed form (Hangul typed or pasted as loose jamo becomes syllables), no spaces around. */
export const cleanNick = (raw: string) => raw.normalize("NFC").trim();
/** Latin letters, digits and their punctuation are one cell wide; Hangul, other scripts and emoji count as two. */
export const nickCells = (name: string) => graphemes(name.normalize("NFC")).reduce((n, g) => n + (/^[\u0020-\u024F]/.test(g) ? 1 : 2), 0);
/**
 * For a cleaned name: fits the big screen, shows something (not only blank-looking fillers),
 * carries nothing that breaks or turns the line around (tabs, line breaks, direction controls),
 * and no single character built from a pile of code points.
 */
export const nickOk = (name: string) =>
  name.length > 0 &&
  nickCells(name) <= NICK_CELLS &&
  // One "character" must not hide a pile: emoji chained without end, or marks stacked on a letter.
  [...name].length <= NICK_CELLS * 2 &&
  graphemes(name).every((g) => [...g].length <= 10 && (g.match(/\p{M}/gu)?.length ?? 0) <= 3) &&
  !/[\p{Cc}\u2028\u2029\u200E\u200F\u061C\u202A-\u202E\u2066-\u2069]/u.test(name) &&
  /[\p{L}\p{N}\p{P}\p{S}]/u.test(name.replace(/[\u3164\u115F\u1160\uFFA0\u2800]/g, ""));

export function cleanConfig(slug: string, raw: unknown, playerCount: number): Config {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  if (slug === "clicker") {
    const ranks = Array.isArray(r.ranks) ? [...new Set(r.ranks.filter((n) => int(n, 1, 1000, 0) > 0))] : [];
    return { ranks: ranks.length ? (ranks as number[]).sort((a, b) => a - b).slice(0, 10) : [1] };
  }
  if (slug === "number") {
    const suggested = Math.min(200, Math.max(20, Math.round(playerCount / 2)));
    return { max: int(r.max, 2, 500, suggested), seconds: int(r.seconds, 10, 300, 30) };
  }
  if (slug === "lotto") return { count: int(r.count, 1, 50, 1), seconds: int(r.seconds, 10, 300, 60) };
  if (slug === "draw") return { count: int(r.count, 1, 50, 1) };
  if (slug === "rps") return { seconds: int(r.seconds, 5, 30, 8) };
  if (slug === "double") return { seconds: int(r.seconds, 5, 30, 15) };
  return {};
}

export function durationMs(slug: string, config: Config) {
  if (slug === "clicker") return 10_000;
  if (slug === "number") return (config.seconds ?? 30) * 1000;
  if (slug === "lotto") return (config.seconds ?? 60) * 1000;
  if (slug === "rps") return (config.seconds ?? 8) * 1000;
  if (slug === "double") return (config.seconds ?? 15) * 1000;
  return 15_000; // stopwatch auto-ends 5s after the 10s target
}
