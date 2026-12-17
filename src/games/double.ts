// "DOUBLE STOP": stop the clock twice; the last digits (1/100 s) of the two records, multiplied, are the score.
// Whoever is tied for first plays again, until one is left.
type Pick = (n: number) => number; // uniform integer in [0, n)

/** Rematches played before a tie is settled by lot. */
export const MAX_REMATCHES = 5;

// One integer per player holds the running bout only: bout * 1e10 + (cs1 + 1) * 1e5 + (cs2 + 1).
// cs = hundredths of a second since the bout started; an empty slot is 0. A value from an earlier bout reads as "no stops".
const BOUT = 1e10;
const SLOT = 1e5;

/** The stops (in hundredths of a second) a stored value holds for `bout`: none, one or two. */
export function stopsOf(value: number | null | undefined, bout: number): number[] {
  if (value == null || Math.floor(value / BOUT) !== bout) return [];
  return [Math.floor(value / SLOT) % SLOT, value % SLOT].filter(Boolean).map((s) => s - 1);
}

/** The stored value after one more stop at `ms` into the bout, or null when both stops are used up. */
export function addStop(value: number | null | undefined, bout: number, ms: number): number | null {
  const stops = stopsOf(value, bout);
  if (stops.length >= 2) return null;
  const slot = Math.min(SLOT - 2, Math.max(0, Math.floor(ms / 10))) + 1;
  return stops.length ? value! + slot : bout * BOUT + slot * SLOT;
}

/** Two stops closer together than this are refused: the same hundredth twice would square one digit. */
export const MIN_GAP_MS = 300;

/** Last digit times last digit. Fewer than two stops scores nothing. */
export const score = (stops: number[]) => (stops.length === 2 ? (stops[0] % 10) * (stops[1] % 10) : 0);

type BoutRecord = {
  /** Best score of the bout. */
  top: number;
  /** How many stopped twice, and how many of them share the best score. */
  players: number;
  tied: number;
  /** Up to twelve of those who share it, with their two records. */
  names: { nickname: string; stops: number[] }[];
};

export type DoubleResult = {
  bouts: BoutRecord[];
  /** Pids tied for first after the last judged bout: the players of the next one. */
  alive: string[];
  winner: { pid: string; nickname: string } | null;
  /** True when the tie outlasted MAX_REMATCHES and the winner was drawn by lot. */
  lot: boolean;
  done: boolean;
};

/** What screens get. Everything in it is already (about to land) on stage. */
export type Double = Omit<DoubleResult, "alive" | "winner"> & {
  winner: string | null;
  /** Server time the latest bout was judged, so every screen lands it at the same moment. */
  at: number;
};

/**
 * Judges the next bout. The first one is open to everyone; a rematch only to those tied for first.
 * Only those who stopped twice are ranked: one stop is no record, and is out of a rematch like no stop at all.
 * A single best score wins. A shared one (all zeros included) is played again by those who share it.
 * If nobody stops twice, the game ends without a winner.
 */
export function judgeDouble(prev: DoubleResult | null, entries: { pid: string; nickname: string; value: number }[], pick: Pick): DoubleResult {
  const bout = prev?.bouts.length ?? 0;
  const alive = new Set(prev?.alive);
  const contenders = entries
    .map((e) => ({ ...e, stops: stopsOf(e.value, bout) }))
    .filter((e) => e.stops.length === 2 && (bout === 0 || alive.has(e.pid)));
  const base = prev ?? { bouts: [], alive: [], winner: null, lot: false, done: false };
  if (!contenders.length) return { ...base, done: true };
  const top = Math.max(...contenders.map((e) => score(e.stops)));
  const tied = contenders.filter((e) => score(e.stops) === top);
  const lot = tied.length > 1 && bout >= MAX_REMATCHES;
  const first = tied.length === 1 ? tied[0] : lot ? tied[pick(tied.length)] : null;
  return {
    bouts: [...base.bouts, { top, players: contenders.length, tied: tied.length, names: tied.slice(0, 12).map((e) => ({ nickname: e.nickname, stops: e.stops })) }],
    alive: first ? [first.pid] : tied.map((e) => e.pid),
    winner: first && { pid: first.pid, nickname: first.nickname },
    lot,
    done: !!first,
  };
}

export const publicDouble = ({ alive: _, winner, ...r }: DoubleResult, at: number): Double => ({ ...r, winner: winner?.nickname ?? null, at });
