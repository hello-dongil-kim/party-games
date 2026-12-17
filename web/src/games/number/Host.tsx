import { longName } from "../../lib/status";
import { useEffect } from "react";
import confetti from "canvas-confetti";
import type { StageProps } from "../screens";

/** Big-screen side of "숫자 찾기": submission counter, then the count-up board. */
export function NumberHost({ sync }: StageProps) {
  const r = sync.reveal;
  const winner = r?.done ? r.winner : null;

  useEffect(() => {
    if (winner) confetti({ disableForReducedMotion: true, particleCount: 220, spread: 100, origin: { y: 0.6 }, colors: ["#d8261c", "#1f4ea3", "#f2b90c", "#111111"] });
  }, [winner?.number, winner?.nickname, sync.round]);

  if (sync.status === "COUNTDOWN" || sync.status === "PLAYING") {
    return (
      <div className="text-center">
        <p className="text-3xl text-ink/60">1 ~ {sync.config.max} 중 하나</p>
        <p className="mt-6 text-[10rem] font-bold leading-none tabular-nums text-red">{sync.submitted}</p>
        <p className="mt-2 text-3xl">명 제출 / 접속 {sync.playerCount}명</p>
      </div>
    );
  }
  if (!r) return null;

  const last = r.shown.at(-1);
  const byNumber = new Map(r.shown.map((s) => [s.number, s]));
  let headline = "1번부터 공개합니다";
  let detail = "";
  if (winner) {
    headline = `${winner.number}번 ${winner.nickname}`;
    detail = r.how === "draw" ? "단독 숫자 없음 → 전체 추첨 당첨" : "단독 당첨";
  } else if (r.done) {
    headline = "제출한 사람이 없습니다";
  } else if (last) {
    headline = `${last.number}번`;
    detail = last.count === 0 ? "아무도 없음" : `${last.count}명 중복 · ${last.names.join(", ")}${last.count > last.names.length ? " 외" : ""}`;
    // Reached the last number and still not done: nothing was unique, the next press draws among everyone.
    if (last.number === r.max) detail += " — 단독 숫자 없음, 다음은 전체 추첨";
  }

  return (
    <div className="w-full text-center" aria-live="polite">
      <p className={`font-bold leading-tight [overflow-wrap:anywhere] ${!winner ? "text-7xl" : longName(winner.nickname) ? "text-5xl text-red" : "text-8xl text-red"}`}>{headline}</p>
      <p className="mt-4 min-h-10 text-3xl text-ink/70">{detail}</p>
      {/* More columns for wider ranges, so 300 people (1~150) still fit a 720p projector. */}
      <ol
        className={`mx-auto mt-8 grid max-w-3xl gap-1.5 tabular-nums ${r.max > 100 ? "text-base" : "text-lg"}`}
        style={{ gridTemplateColumns: `repeat(${r.max > 225 ? 20 : r.max > 100 ? 15 : 10}, minmax(0, 1fr))` }}
      >
        {Array.from({ length: r.max }, (_, i) => i + 1).map((n) => {
          const s = byNumber.get(n);
          const isWin = winner?.number === n && r.how === "unique";
          const tone = isWin ? "bg-red text-white font-bold" : !s ? "bg-white text-ink/50" : s.count > 1 ? "bg-ink text-paper line-through" : "bg-white/40 text-ink/60";
          return <li key={n} className={`border-2 border-ink ${r.max > 100 ? "py-0.5" : "py-1.5"} ${tone}`}>{n}</li>;
        })}
      </ol>
    </div>
  );
}
