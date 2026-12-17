// "실시간 로또" and "제비뽑기": the winners are fixed in one go, then shown on stage step by step.
export const LOTTO_MAX = 45;
export const LOTTO_PICKS = 6;

type Pick = (n: number) => number; // uniform integer in [0, n)
type Winner = { pid: string; nickname: string; hits: number };

export type StageResult = {
  kind: "lotto" | "draw";
  /** Lotto: the six winning numbers in the order they are revealed. */
  drawn: number[];
  /** Lotto: tallies[k][h] = how many people have h hits once k numbers are out. */
  tallies: number[][];
  /** Lotto: best first, announced together at the end. Draw: in the order they are announced. */
  winners: Winner[];
  /** Draw: up to 30 names from the hat, for the stage to roll through. Says nothing about who won. */
  pool?: string[];
};

/** What may be sent to screens once `index` steps have been shown. */
export type Stage = {
  drawn: number[];
  tally: number[];
  winners: { nickname: string; hits: number }[];
  /** Host screens only: guests get an empty list. */
  pool: string[];
  /** Server time of the latest step, so every screen lands it at the same moment. 0 before the first. */
  at: number;
  /** How many winners there will be. */
  total: number;
  done: boolean;
};

function shuffled<T>(items: T[], pick: Pick) {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = pick(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Six distinct integers in 1..45, and nothing else. */
export const validPicks = (v: unknown): v is number[] =>
  Array.isArray(v) && v.length === LOTTO_PICKS && new Set(v).size === LOTTO_PICKS &&
  v.every((n) => Number.isInteger(n) && n >= 1 && n <= LOTTO_MAX);

// Six numbers in one integer column: bit n-1 is set when n was picked. 45 bits, so plain arithmetic, not `|`.
export const encodePicks = (numbers: number[]) => numbers.reduce((sum, n) => sum + 2 ** (n - 1), 0);
export const decodePicks = (value: number) =>
  Array.from({ length: LOTTO_MAX }, (_, i) => i + 1).filter((n) => Math.floor(value / 2 ** (n - 1)) % 2 === 1);

/** Most hits wins. People level at the cut are separated by lot. */
export function judgeLotto(entries: { pid: string; nickname: string; value: number }[], count: number, pick: Pick): StageResult {
  if (entries.length === 0) return { kind: "lotto", drawn: [], tallies: [], winners: [] };
  const drawn = shuffled(Array.from({ length: LOTTO_MAX }, (_, i) => i + 1), pick).slice(0, LOTTO_PICKS);
  const picks = entries.map((e) => new Set(decodePicks(e.value)));
  const hitsAfter = (k: number) => picks.map((p) => drawn.slice(0, k).filter((n) => p.has(n)).length);
  const tallies = Array.from({ length: LOTTO_PICKS + 1 }, (_, k) => {
    const tally = Array<number>(LOTTO_PICKS + 1).fill(0);
    for (const h of hitsAfter(k)) tally[h]++;
    return tally;
  });
  const final = hitsAfter(LOTTO_PICKS);
  // Shuffle first, then a stable sort: ties end up in random order.
  const winners = shuffled(entries.map((e, i) => ({ pid: e.pid, nickname: e.nickname, hits: final[i] })), pick)
    .sort((a, b) => b.hits - a.hits)
    .slice(0, count);
  return { kind: "lotto", drawn, tallies, winners };
}

/** `count` different people, every one equally likely. */
export function judgeDraw(people: { pid: string; nickname: string }[], count: number, pick: Pick): StageResult {
  return {
    kind: "draw", drawn: [], tallies: [],
    winners: shuffled(people, pick).slice(0, count).map((p) => ({ ...p, hits: 0 })),
    pool: shuffled(people, pick).slice(0, 30).map((p) => p.nickname), // a separate shuffle: unrelated to the winners
  };
}

/** Lotto: one step per number. Draw: one step per winner. */
export const stageTotal = (r: StageResult) => (r.kind === "lotto" ? r.drawn.length : r.winners.length);

/** Never includes a number or a winner before its turn. Lotto winners come out together with the last number. */
export function publicStage(r: StageResult, index: number): Omit<Stage, "at"> {
  const done = index >= stageTotal(r);
  const shown = r.kind === "draw" ? r.winners.slice(0, index) : done ? r.winners : [];
  return {
    drawn: r.drawn.slice(0, index),
    tally: r.tallies[Math.min(index, r.tallies.length - 1)] ?? [],
    winners: shown.map((w) => ({ nickname: w.nickname, hits: w.hits })),
    pool: r.pool ?? [],
    total: r.winners.length,
    done,
  };
}

/** Pids whose win is already on stage. */
export const shownWinners = (r: StageResult, index: number) =>
  (r.kind === "draw" ? r.winners.slice(0, index) : index >= stageTotal(r) ? r.winners : []).map((w) => w.pid);
