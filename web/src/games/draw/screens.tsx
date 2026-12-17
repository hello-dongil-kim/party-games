import { longName } from "../../lib/status";
import { useEffect, useState } from "react";
import confetti from "canvas-confetti";
import { useFlicker, useRoll } from "../../lib/roll";
import type { StageProps } from "../screens";

/** Phone screen for "제비뽑기": nothing to do but wait. */
export function DrawGuest({ sync }: StageProps) {
  const st = sync.stage;
  // The phone waits while the stage rolls, so it never announces a win before the big screen does.
  const { settled, rolling } = useRoll(st?.winners.length ?? 0, st?.at ?? 0, sync.offset);
  // Once told, a winner stays told while the next names roll.
  const [told, setTold] = useState(0);
  const won = !!sync.me?.won && (!rolling || told === sync.round);
  useEffect(() => { if (won) setTold(sync.round); }, [won, sync.round]);
  if (sync.status === "LOBBY") return null;
  if (won) return <p className="mt-6 text-4xl font-extrabold text-red" aria-live="polite">🎈당첨🎈</p>;
  if (!st) return <p className="mt-6 text-ink/70">이 화면을 켜 두면 추첨 대상입니다</p>;
  return (
    <div className="mt-6 text-center" aria-live="polite">
      <p className="text-xl font-semibold">{st.done && !rolling ? "이번 추첨이 끝났어요" : "추첨 중…"}</p>
      {settled ? <p className="mt-4 text-ink/70 [overflow-wrap:anywhere]">당첨: <strong>{st.winners.slice(0, settled).map((w) => w.nickname).join(", ")}</strong></p> : null}
    </div>
  );
}

/** Big-screen side of "제비뽑기": the winners, one press at a time. */
export function DrawHost({ sync }: StageProps) {
  const st = sync.stage;
  // Each press rolls through names from the hat for a moment, then lands on the winner.
  const { settled: shown, rolling } = useRoll(st?.winners.length ?? 0, st?.at ?? 0, sync.offset);
  const passing = useFlicker(st?.pool ?? [], rolling);
  useEffect(() => {
    if (shown) confetti({ disableForReducedMotion: true, particleCount: 160, spread: 100, origin: { y: 0.6 }, colors: ["#d8261c", "#1f4ea3", "#f2b90c", "#111111"] });
  }, [shown, sync.round]);
  if (!st) return null;
  // The name just called stays big at the top; earlier ones shrink into a list that fits one screen even at 50.
  const latest = st.winners[shown - 1];
  const earlier = st.winners.slice(0, Math.max(0, shown - 1));
  const headline = rolling ? (passing ?? "…") : latest ? latest.nickname : "첫 당첨자는?";
  return (
    <div className="w-full text-center" aria-live="polite">
      <p className="text-3xl text-ink/60 tabular-nums">{st.total}명 추첨 · {shown}/{st.total}</p>
      {/* One line, always the same height: a passing name is cut rather than wrapped, the winner goes a size down if wide. */}
      <p className={`mt-6 flex min-h-[7.5rem] items-center justify-center font-bold leading-tight [overflow-wrap:anywhere] ${!rolling && latest && longName(headline) ? "text-5xl" : rolling || latest ? "text-8xl" : "text-7xl"} ${rolling ? "text-ink/50" : latest ? "text-red" : ""}`}>
        {rolling ? <span className="min-w-0 truncate">{headline}</span> : headline}
      </p>
      {/* While rolling, the name already called moves down into the list. */}
      <ol className={`mx-auto mt-6 grid max-w-3xl gap-x-4 gap-y-1 font-semibold ${earlier.length > 24 ? "grid-cols-4 text-lg" : earlier.length > 8 ? "grid-cols-3 text-2xl" : "grid-cols-2 text-3xl"}`}>
        {(rolling && latest ? [...earlier, latest] : earlier).map((w, i) => <li key={i} className="truncate">{w.nickname}</li>)}
      </ol>
    </div>
  );
}
