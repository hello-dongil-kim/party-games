import { longName } from "../../lib/status";
import { useEffect } from "react";
import confetti from "canvas-confetti";
import { beats, handAt } from "../../../../src/games/rps";
import { useFlicker, useRoll } from "../../lib/roll";
import type { StageProps } from "../screens";

const HANDS = [
  { n: 1, face: "✌️", name: "가위" },
  { n: 2, face: "✊", name: "바위" },
  { n: 3, face: "🖐️", name: "보" },
];
const face = (n: number) => HANDS[n - 1]?.face ?? "…";

/** Phone screen for "가위 바위 보": one of three hands per bout, changeable until the bout closes. */
export function RpsGuest({ sync, send, up }: StageProps) {
  const r = sync.rps;
  // The phone waits while the stage rolls, so it never says "out" before the big screen shows the hand.
  const { settled, rolling } = useRoll(r?.hands.length ?? 0, r?.at ?? 0, sync.offset);
  if (sync.status === "LOBBY" || sync.status === "READY") return null;

  const mine = sync.me?.entry ?? 0;
  const bout = r?.hands.length ?? 0; // the bout being played, or the one just judged while rolling
  // A bout nobody won knocks nobody out.
  const wonAll = (upTo: number) => (r?.hands ?? []).slice(0, upTo).every((h, i) => r!.redo.includes(i) || beats(handAt(mine, i), h));
  const playing = sync.status === "COUNTDOWN" || sync.status === "PLAYING";

  if (playing && wonAll(bout) && (bout === 0 || mine !== 0)) {
    const picked = handAt(mine, bout);
    return (
      <div className="mt-6 w-full" aria-live="polite">
        {r?.redo.includes(bout - 1) ? <p className="text-xl font-extrabold text-red">아무도 못 이겼어요 · 다시!</p> : null}
        <p className="text-ink/70">{bout + 1}번째 판 · {sync.status === "PLAYING" ? "마감 전까지 바꿀 수 있어요" : "준비하세요"}</p>
        <div role="radiogroup" aria-label="가위 바위 보" className="mt-4 grid grid-cols-3 gap-3">
          {HANDS.map((h) => (
            <button
              key={h.n}
              role="radio"
              aria-checked={picked === h.n}
              disabled={sync.status !== "PLAYING" || !up}
              onClick={() => send({ t: "pick", round: sync.round, number: h.n, bout })}
              className={`border-2 border-ink py-5 disabled:opacity-40 ${picked === h.n ? "bg-yellow shadow-[4px_4px_0_#111]" : "bg-white"}`}
            >
              <span className="block text-6xl leading-none">{h.face}</span>
              <span className="mt-2 block text-lg font-semibold">{h.name}</span>
            </button>
          ))}
        </div>
        {sync.status === "PLAYING" && !picked ? <p className="mt-4 font-semibold">안 내면 탈락!</p> : null}
      </div>
    );
  }
  if (playing) {
    return (
      <div className="mt-6" aria-live="polite">
        <p className="text-xl font-semibold">{mine ? "탈락 · 무대를 지켜봐 주세요" : "이번 게임은 구경만 할 수 있어요"}</p>
        {r ? <p className="mt-2 text-ink/70 tabular-nums">남은 사람 {r.counts.at(-1)}명</p> : null}
      </div>
    );
  }

  // REVEAL or RESULT.
  if (!r?.hands.length || (r.done && !r.winner)) return <p className="mt-6 text-ink/70">아무도 내지 않아 끝났어요</p>;
  if (r.counts.length > r.hands.length + 1) {
    // Too many bouts: the server settled it by lot.
    return <p className={`mt-6 font-extrabold ${sync.me?.won ? "text-4xl text-red" : "text-xl"}`}>{sync.me?.won ? "🎈당첨🎈" : `추첨으로 끝났어요 · 당첨: ${r.winner}`}</p>;
  }
  const last = r.hands.length - 1;
  const myHand = handAt(mine, last);
  const inThisBout = mine !== 0 && wonAll(last);
  const again = r.redo.includes(last);
  if (rolling) {
    return (
      <div className="mt-6" aria-live="polite">
        {inThisBout ? <p className="text-7xl">{face(myHand)}</p> : null}
        <p className="mt-4 text-xl font-semibold">가위… 바위…</p>
      </div>
    );
  }
  const stage = r.hands[last];
  const verdict = sync.me?.won ? "🎈당첨🎈"
    : !inThisBout ? (r.done ? "게임이 끝났어요" : "탈락 · 무대를 지켜봐 주세요")
    : again ? "아무도 못 이겼어요 · 다시!"
    : beats(myHand, stage) ? "이겼어요! 생존"
    : !myHand ? "안 냈어요 · 탈락"
    : myHand === stage ? "비겼어요 · 탈락"
    : "졌어요 · 탈락";
  return (
    <div className="mt-6" aria-live="polite">
      {inThisBout && myHand ? (
        <p className="text-6xl">
          {face(myHand)} <span className="align-middle text-2xl text-ink/50">vs</span> {face(stage)}
        </p>
      ) : (
        <p className="text-6xl">{face(stage)}</p>
      )}
      <p className={`mt-4 font-extrabold ${sync.me?.won ? "text-4xl text-red" : "text-2xl"}`}>{verdict}</p>
      <p className="mt-2 text-ink/70 tabular-nums">남은 사람 {r.counts[settled]}명</p>
      {r.done ? <p className="mt-4 text-ink/70 [overflow-wrap:anywhere]">당첨: <strong>{r.winner}</strong></p> : null}
    </div>
  );
}

/** Big-screen side of "가위 바위 보": the stage's hand, and how many are still standing. */
export function RpsHost({ sync }: StageProps) {
  const r = sync.rps;
  const { settled, rolling } = useRoll(r?.hands.length ?? 0, r?.at ?? 0, sync.offset);
  const passing = useFlicker([1, 2, 3], rolling);
  const over = !!r?.done && !rolling;
  useEffect(() => {
    if (over && r?.winner) confetti({ disableForReducedMotion: true, particleCount: 160, spread: 100, origin: { y: 0.6 }, colors: ["#d8261c", "#1f4ea3", "#f2b90c", "#111111"] });
  }, [over, sync.round]);
  const playing = sync.status === "COUNTDOWN" || sync.status === "PLAYING";
  const standing = r?.counts[settled] ?? sync.playerCount;
  // Who is left after each bout shown so far: 300 → 100 → 33.
  const trail = r && settled ? r.counts.slice(0, settled + 1).join(" → ") : "";

  const nobody = !!r?.done && !r.winner;
  const again = !!r && r.redo.includes(settled - 1);
  if (playing || !r?.hands.length || nobody) {
    return (
      <div className="w-full text-center" aria-live="polite">
        <p className="text-4xl font-semibold tabular-nums">{(r?.hands.length ?? 0) + 1}번째 판</p>
        <p className="mt-8 text-[9rem] leading-none">✌️✊🖐️</p>
        {sync.status === "PLAYING" ? (
          <p className="mt-8 text-4xl tabular-nums">낸 사람 <strong className="text-6xl font-extrabold">{sync.submitted}</strong>{r ? ` / ${standing}` : ""}명</p>
        ) : sync.status === "COUNTDOWN" ? (
          <p className="mt-8 text-4xl">{again ? "아무도 못 이겼어요 · 다시!" : r ? `남은 사람 ${standing}명` : "손을 고르세요"}</p>
        ) : (
          <p className="mt-8 text-4xl">아무도 내지 않아 끝났어요</p>
        )}
        {trail ? <p className="mt-6 text-2xl text-ink/60 tabular-nums">{trail}</p> : null}
      </div>
    );
  }
  return (
    <div className="w-full text-center" aria-live="polite">
      <p className="text-4xl font-semibold tabular-nums">{r.hands.length}번째 판</p>
      <p className={`mt-6 text-[13rem] leading-none ${rolling ? "opacity-60" : ""}`}>{face(rolling ? (passing ?? 0) : r.hands[r.hands.length - 1])}</p>
      {rolling ? (
        <p className="mt-6 text-4xl font-semibold">가위… 바위…</p>
      ) : over ? (
        <>
          <p className="mt-6 text-3xl text-ink/60">당첨</p>
          <p className={`mt-2 font-extrabold text-red [overflow-wrap:anywhere] ${longName(r.winner ?? "") ? "text-5xl" : "text-8xl"}`}>{r.winner}</p>
        </>
      ) : again ? (
        <p className="mt-6 text-5xl font-extrabold text-red">아무도 못 이겼어요 · 다시!</p>
      ) : (
        <p className="mt-6 text-4xl tabular-nums">남은 사람 <strong className="text-7xl font-extrabold text-red">{standing}</strong>명</p>
      )}
      {trail ? <p className="mt-6 text-2xl text-ink/60 tabular-nums">{trail}</p> : null}
    </div>
  );
}
