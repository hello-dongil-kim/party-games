import { useEffect, useState } from "react";

/** How long a reveal "rolls" before it lands. The wait is the same for everyone, so no screen is ahead of the stage. */
export const ROLL_MS = 2200;
const calm = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Holds back the newest reveal step until ROLL_MS after the server pressed it (`at`, server time; `offset` = server - local).
 * Driven by the server's clock, not by when this screen heard of it: a reload or a late join lands at the same moment.
 * `settled` = steps to draw as final.
 */
export function useRoll(count: number, at: number, offset: number) {
  const left = count ? Math.min(ROLL_MS, at + ROLL_MS - (Date.now() + offset)) : 0;
  const [landed, setLanded] = useState(0);
  useEffect(() => {
    const id = setTimeout(() => setLanded(at), Math.max(0, left));
    return () => clearTimeout(id);
  }, [at]);
  const rolling = left > 0 && landed !== at;
  return { settled: rolling ? count - 1 : count, rolling };
}

/** A random item of `pool`, changing fast and then slower and slower while `rolling`. Stands still for reduced motion. */
export function useFlicker<T>(pool: T[], rolling: boolean): T | undefined {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (!rolling || calm) return;
    let delay = 60;
    let id: ReturnType<typeof setTimeout>;
    const step = () => {
      setI(Math.floor(Math.random() * 1e6));
      delay *= 1.12; // about fifteen hops in 2.2s, the last ones a third of a second apart
      id = setTimeout(step, delay);
    };
    step();
    return () => clearTimeout(id);
  }, [rolling]);
  return pool.length && !calm ? pool[i % pool.length] : undefined;
}
