// "가위 바위 보": beat the hand on stage to stay in. Bouts repeat until one person is left.
type Pick = (n: number) => number; // uniform integer in [0, n)

/** 1 = 가위, 2 = 바위, 3 = 보. */
export const beats = (mine: number, theirs: number) => mine >= 1 && mine <= 3 && (mine - theirs + 3) % 3 === 1;

// One integer per player holds every bout: base-4 digit `bout` is the hand played there, 0 = none.
export const handAt = (value: number, bout: number) => Math.floor(value / 4 ** bout) % 4;

export const MAX_BOUTS = 24;

export type RpsResult = {
  /** The stage's hand in each bout judged so far. */
  hands: number[];
  /** Bouts nobody won: they are played again by the same people and knock nobody out. */
  redo: number[];
  /** Pids still in after the last judged bout. */
  alive: string[];
  /** counts[0] = who played bout 1; counts[k] = who was left after bout k. */
  counts: number[];
  /** Set by the bout that ends the game: the one person left, or nobody if no one played. */
  winner: { pid: string; nickname: string } | null;
  done: boolean;
};

/** What screens get. Everything in it is already (about to land) on stage. */
export type Rps = {
  hands: number[];
  redo: number[];
  counts: number[];
  winner: string | null;
  done: boolean;
  /** Server time the latest hand was drawn, so every screen lands it at the same moment. */
  at: number;
};

/**
 * Judges the next bout. Only a win keeps you in: a tie, a loss or no hand is out.
 * The game runs until exactly one person is left. A bout nobody wins is played again by the same people.
 * If none of them even shows a hand, the game ends without a winner (everyone has walked away).
 */
export function judgeBout(prev: RpsResult | null, entries: { pid: string; nickname: string; value: number }[], pick: Pick): RpsResult {
  const bout = prev?.hands.length ?? 0;
  const alive = new Set(prev?.alive);
  const contenders = entries.filter((e) => (bout === 0 ? handAt(e.value, 0) !== 0 : alive.has(e.pid)));
  const base = prev ?? { hands: [], redo: [], alive: [], counts: [contenders.length], winner: null, done: false };
  if (!contenders.some((e) => handAt(e.value, bout) !== 0)) return { ...base, done: true };
  // ponytail: one integer holds 26 bouts exactly (4^26 < 2^53). Reaching bout 25 takes about a one-in-a-million run of
  // replays, so it is settled by lot there; store hands as text if longer games are ever wanted.
  if (bout >= MAX_BOUTS) {
    const shown = contenders.filter((e) => handAt(e.value, bout) !== 0); // whoever walked away is not in the lot
    const w = shown[pick(shown.length)];
    return { ...base, alive: [w.pid], counts: [...base.counts, 1], winner: { pid: w.pid, nickname: w.nickname }, done: true };
  }
  const hand = pick(3) + 1;
  const stay = contenders.filter((e) => beats(handAt(e.value, bout), hand));
  const next = stay.length ? stay : contenders;
  return {
    hands: [...base.hands, hand],
    redo: stay.length ? base.redo : [...base.redo, bout],
    alive: next.map((e) => e.pid),
    counts: [...base.counts, next.length],
    winner: stay.length === 1 ? { pid: stay[0].pid, nickname: stay[0].nickname } : null,
    done: stay.length === 1,
  };
}

export const publicRps = (r: RpsResult, at: number): Rps => ({
  hands: r.hands,
  redo: r.redo,
  counts: r.counts,
  winner: r.winner?.nickname ?? null,
  done: r.done,
  at,
});
