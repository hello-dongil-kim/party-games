import { useEffect, useState } from "react";
import confetti from "canvas-confetti";
import { STOPWATCH_TARGET_MS } from "../../../../src/games/ranked";
import type { Sync } from "../../lib/socket";
import type { StageProps } from "../screens";

const VISIBLE_MS = 3000; // the clock is shown this long, then hidden: the rest is counted in your head

const seconds = (ms: number) => `${(ms / 1000).toFixed(3)}초`;
const diff = (ms: number) => `${ms >= STOPWATCH_TARGET_MS ? "+" : "−"}${(Math.abs(ms - STOPWATCH_TARGET_MS) / 1000).toFixed(3)}`;

/** Running clock on the server's time. Hidden after three seconds. */
function Clock({ sync, className }: { sync: Sync; className: string }) {
  const [, frame] = useState(0);
  useEffect(() => {
    let id = requestAnimationFrame(function loop() {
      frame((n) => n + 1);
      id = requestAnimationFrame(loop);
    });
    return () => cancelAnimationFrame(id);
  }, []);
  const elapsed = Date.now() + sync.offset - sync.startAt;
  const text = elapsed < 0 ? "0.00" : elapsed < VISIBLE_MS ? (elapsed / 1000).toFixed(2) : "??.??";
  // Screen readers get the instruction, not a number changing sixty times a second.
  return <p aria-hidden className={`font-bold tabular-nums ${className}`}>{text}</p>;
}

/** Phone screen for "딱 10초": one big button, pressed once. */
export function StopwatchGuest({ sync, send, up, error }: StageProps) {
  // Set when a stop has been sent; cleared when the server answers.
  const [sent, setSent] = useState(false);
  useEffect(() => setSent(false), [error, up, sync.round]);
  // No answer in two seconds (message lost on a dying connection): let them press again. The server keeps only the first.
  useEffect(() => {
    if (!sent) return;
    const id = setTimeout(() => setSent(false), 2000);
    return () => clearTimeout(id);
  }, [sent]);
  const stop = () => {
    send({ t: "stop", round: sync.round });
    setSent(true);
  };
  const me = sync.me;
  const mine = me?.entry ?? null;

  if (sync.status === "COUNTDOWN" || (sync.status === "PLAYING" && mine === null)) {
    const live = sync.status === "PLAYING";
    return (
      <div className="mt-6 w-full short:mt-3">
        <Clock sync={sync} className="text-7xl short:text-5xl" />
        <p className="mt-2 text-ink/70">{STOPWATCH_TARGET_MS / 1000}초라고 생각될 때 누르세요</p>
        {/* pointerdown, not click: a click waits for the finger to lift. */}
        <button
          onPointerDown={(e) => e.button === 0 && stop()}
          onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && !e.repeat && stop()}
          disabled={!live || !up || sent}
          className="tap mt-6 aspect-square w-[min(calc(100%-8px),32dvh)] short:mt-3 short:w-[min(calc(100%-8px),38dvh)] text-6xl short:text-5xl"
        >
          {!up ? "연결 중…" : sent ? "…" : "STOP"}
        </button>
        {error === "bad_state" && live ? <p role="alert" className="mt-3 text-sm font-semibold">접수되지 않았습니다. 다시 눌러 주세요.</p> : null}
      </div>
    );
  }

  if (sync.status === "PLAYING") {
    return <p className="mt-6 text-2xl font-semibold text-red" aria-live="polite">기록 접수됨 · 결과를 기다려 주세요</p>;
  }
  if (sync.status !== "RESULT" || !sync.board) return null;

  const first = sync.board.winners[0];
  return (
    <div className="mt-6 text-center" aria-live="polite">
      {mine === null ? (
        <p className="text-ink/60">이번 판은 누르지 않았어요</p>
      ) : (
        <>
          <p className="text-ink/60">내 기록</p>
          <p className="text-6xl font-bold tabular-nums text-red">{seconds(mine)}</p>
          <p className="mt-1 text-xl tabular-nums text-ink/70">{diff(mine)}초</p>
          <p className={`mt-3 text-xl font-semibold ${me?.won ? "text-red" : ""}`}>
            {me?.won ? "🎈당첨🎈" : `${me?.rank}등 / ${sync.board.total}명`}
          </p>
        </>
      )}
      {first ? (
        <p className="mt-6 text-ink/70">
          1등: <strong>{first.nickname}</strong> {seconds(first.value)}
        </p>
      ) : (
        <p className="mt-6 text-ink/70">기록을 남긴 사람이 없습니다</p>
      )}
    </div>
  );
}

/** Big-screen side: the same hidden clock, then the top five. */
export function StopwatchHost({ sync }: StageProps) {
  const b = sync.status === "RESULT" ? sync.board : null;
  const first = b?.winners[0];

  useEffect(() => {
    if (first) confetti({ disableForReducedMotion: true, particleCount: 220, spread: 100, origin: { y: 0.6 }, colors: ["#d8261c", "#1f4ea3", "#f2b90c", "#111111"] });
  }, [first?.nickname, first?.value, sync.round]);

  if (sync.status === "COUNTDOWN" || sync.status === "PLAYING") {
    return (
      <div className="text-center">
        <Clock sync={sync} className="text-[10rem] leading-none" />
        <p className="mt-6 text-3xl">
          <strong className="tabular-nums">{sync.submitted}</strong> / {sync.playerCount}명 완료
        </p>
      </div>
    );
  }
  if (!b) return null;
  if (!first) return <p className="text-6xl font-bold">기록을 남긴 사람이 없습니다</p>;

  return (
    <div className="w-full text-center" aria-live="polite">
      <p className={`font-bold leading-tight [overflow-wrap:anywhere] ${first.nickname.length > 8 ? "text-6xl" : "text-8xl"}`}>{first.nickname}</p>
      <p className="mt-4 text-4xl tabular-nums">
        {seconds(first.value)} <span className="text-ink/60">({diff(first.value)})</span>
      </p>
      <ol className="mx-auto mt-10 max-w-2xl text-left text-2xl tabular-nums">
        {b.top.map((r) => (
          <li key={r.rank} className={`-mt-0.5 flex gap-4 border-2 border-ink px-4 py-2 ${r.rank === 1 ? "bg-yellow font-bold" : "bg-white"}`}>
            <span className="w-12">{r.rank}등</span>
            <span className="flex-1 truncate">{r.nickname}</span>
            <span>{seconds(r.value)}</span>
            <span className="w-28 text-right opacity-70">{diff(r.value)}</span>
          </li>
        ))}
      </ol>
      <p className="mt-4 text-xl text-ink/60">참가 {b.total}명</p>
    </div>
  );
}
