// Ranking shared by the score games (stopwatch now, clicker next).
export type Scored = { pid: string; nickname: string; value: number };
export type Ranked = Scored & { rank: number };

/** What screens get once the round is over. */
export type Board = {
  total: number;
  top: { rank: number; nickname: string; value: number }[];
  winners: { rank: number; nickname: string; value: number }[];
};

/** What is stored when a score round closes. `winners` = the ranks that win. */
export type RankedResult = { ranked: Ranked[]; winners: number[] };

export const STOPWATCH_TARGET_MS = 10_000;

/**
 * Orders entries by `key` (smaller is better) and numbers them 1..n.
 * Exact ties are ordered by a server draw: shuffle first, then stable-sort.
 * `pickIndex(n)` must return a uniform integer in [0, n).
 */
export function rank(entries: Scored[], key: (e: Scored) => number, pickIndex: (n: number) => number): Ranked[] {
  const a = [...entries];
  for (let i = a.length - 1; i > 0; i--) {
    const j = pickIndex(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.sort((x, y) => key(x) - key(y)).map((e, i) => ({ ...e, rank: i + 1 }));
}

/** Stopwatch: closest to 10.000s wins, early or late alike. `value` is elapsed ms on the server clock. */
export const rankStopwatch = (entries: Scored[], pickIndex: (n: number) => number) =>
  rank(entries, (e) => Math.abs(e.value - STOPWATCH_TARGET_MS), pickIndex);

/** Clicker: most clicks first. `value` is the click count. */
export const rankClicker = (entries: Scored[], pickIndex: (n: number) => number) => rank(entries, (e) => -e.value, pickIndex);

/** Clicks the server will credit `elapsedMs` into a round: at most 20 a second. */
export const CLICKER_MAX_PER_SEC = 20;
export const clickCap = (elapsedMs: number) => Math.ceil((CLICKER_MAX_PER_SEC * Math.max(0, elapsedMs)) / 1000);

export function publicBoard(ranked: Ranked[], winnerRanks: number[], shown = 5): Board {
  const pub = ({ rank, nickname, value }: Ranked) => ({ rank, nickname, value });
  return {
    total: ranked.length,
    top: ranked.slice(0, shown).map(pub),
    winners: ranked.filter((r) => winnerRanks.includes(r.rank)).map(pub),
  };
}
