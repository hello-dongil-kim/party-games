// "숫자 찾기": the owner of the smallest number that only one person picked wins.
export type Entry = { pid: string; nickname: string; value: number };

/** What the big screen shows for one number during the count-up. */
export type Step = { number: number; count: number; names: string[] };

export type NumberResult = {
  max: number;
  /** unique = smallest unique number; draw = no unique number, random pick among everyone; none = nobody submitted */
  how: "unique" | "draw" | "none";
  winner: { pid: string; nickname: string; number: number } | null;
  /** Numbers 1..winner (unique) or 1..max (draw), in the order they are revealed. */
  steps: Step[];
};

/** What may be sent to screens once `revealIndex` steps have been shown. */
export type Reveal = {
  max: number;
  // No step count here: with a unique winner the count equals the winning number, which would give it away early.
  shown: Step[];
  done: boolean;
  how: NumberResult["how"] | null;
  winner: { nickname: string; number: number } | null;
};

const NAMES_SHOWN = 5;

/** Decides the round. `pickIndex(n)` must return a uniform integer in [0, n); it is only used for the draw fallback. */
export function judgeNumber(entries: Entry[], max: number, pickIndex: (n: number) => number): NumberResult {
  if (entries.length === 0) return { max, how: "none", winner: null, steps: [] };
  const byNumber = new Map<number, Entry[]>();
  for (const e of entries) byNumber.set(e.value, [...(byNumber.get(e.value) ?? []), e]);

  let unique: Entry | undefined;
  for (let n = 1; n <= max && !unique; n++) if (byNumber.get(n)?.length === 1) unique = byNumber.get(n)![0];
  const chosen = unique ?? entries[pickIndex(entries.length)];

  const last = unique ? unique.value : max;
  const steps: Step[] = [];
  for (let n = 1; n <= last; n++) {
    const who = byNumber.get(n) ?? [];
    steps.push({ number: n, count: who.length, names: who.slice(0, NAMES_SHOWN).map((e) => e.nickname) });
  }
  return {
    max,
    how: unique ? "unique" : "draw",
    winner: { pid: chosen.pid, nickname: chosen.nickname, number: chosen.value },
    steps,
  };
}

/** The draw fallback gets one extra step after the last number: announcing the drawn winner. */
export const revealTotal = (r: NumberResult) => r.steps.length + (r.how === "draw" ? 1 : 0);

/** Never includes the winner (or any step) before its turn. */
export function publicReveal(r: NumberResult, revealIndex: number): Reveal {
  const done = revealIndex >= revealTotal(r);
  return {
    max: r.max,
    shown: r.steps.slice(0, revealIndex),
    done,
    how: done ? r.how : null,
    winner: done && r.winner ? { nickname: r.winner.nickname, number: r.winner.number } : null,
  };
}
