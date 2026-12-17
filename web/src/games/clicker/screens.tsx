import { useEffect, useRef, useState } from "react";
import confetti from "canvas-confetti";
import { useServerNow } from "../../lib/socket";
import type { StageProps } from "../screens";

// 300 phones at 500ms = 600 messages/s into one Durable Object (its soft limit is about 1,000/s).
const SEND_MS = 500;
const ranksText = (ranks: number[] = [1]) => ranks.map((r) => `${r}등`).join(", ");

/** Phone screen for "10초 광클": tap as fast as you can; the running total goes up every 500ms. */
export function ClickerGuest({ sync, send, up }: StageProps) {
  const [count, setCount] = useState(0);
  const total = useRef(0); // what the next batch sends; the state above only draws it
  const sentTotal = useRef(0);
  const counting = useRef(-1); // the round `total` belongs to
  const now = useServerNow(sync.offset);
  const { status, round, startAt, endAt, offset } = sync;
  const credited = sync.me?.entry ?? 0;

  // New round: start from zero. Reconnect mid-round: carry on from whichever is higher, mine or the server's.
  useEffect(() => {
    // A phone that was offline from one round into the next arrives here still holding the old round's taps.
    if (status !== "PLAYING" || counting.current !== round) total.current = sentTotal.current = 0;
    counting.current = round;
    if (status === "PLAYING") total.current = Math.max(total.current, credited);
    setCount(total.current);
  }, [round, status, credited]);

  useEffect(() => {
    if (status !== "PLAYING" || !up) return;
    sentTotal.current = 0; // a fresh connection may have missed the last batch: say the total again
    const flush = () => {
      if (total.current === sentTotal.current) return;
      sentTotal.current = total.current;
      send({ t: "clicks", round, total: total.current });
    };
    const every = setInterval(flush, SEND_MS);
    // One last batch right at the bell, well inside the server's grace period.
    const last = setTimeout(flush, Math.max(0, endAt - (Date.now() + offset)));
    return () => (clearInterval(every), clearTimeout(last));
  }, [status, round, up, endAt, offset]);

  const tap = () => {
    const t = Date.now() + offset;
    if (status !== "PLAYING" || t < startAt || t >= endAt) return;
    setCount(++total.current);
    navigator.vibrate?.(10);
  };

  const lucky = <p className="mt-4 text-lg text-ink/70 short:mt-2">이번 판 당첨: <strong className="text-red">{ranksText(sync.config.ranks)}</strong></p>;

  if (status === "READY") return lucky;

  if (status === "COUNTDOWN" || status === "PLAYING") {
    const live = status === "PLAYING" && now < endAt;
    return (
      <div className="mt-4 w-full short:mt-0">
        {lucky}
        <p className="mt-4 text-7xl font-bold tabular-nums text-red short:mt-2 short:text-5xl" aria-live="off">{count}</p>
        {/* pointerdown, not click: every finger that lands counts, without waiting for it to lift. */}
        <button
          onPointerDown={(e) => e.button === 0 && tap()}
          onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && !e.repeat && tap()}
          disabled={!live}
          className="tap mt-4 aspect-square w-[min(calc(100%-8px),32dvh)] short:mt-3 short:w-[min(calc(100%-8px),38dvh)] text-5xl"
        >
          {status === "COUNTDOWN" ? "준비" : live ? "연타!" : "끝!"}
        </button>
        {!up && live ? <p className="mt-3 text-sm text-ink/60">연결이 돌아오면 지금까지 누른 횟수를 보냅니다. 계속 누르세요.</p> : null}
      </div>
    );
  }
  if (status !== "RESULT" || !sync.board) return null;

  const me = sync.me;
  return (
    <div className="mt-6 text-center" aria-live="polite">
      {me?.rank ? (
        <>
          <p className="text-ink/60">내 기록</p>
          <p className="text-7xl font-bold tabular-nums text-red">{me.entry}회</p>
          <p className={`mt-3 text-xl font-semibold ${me.won ? "text-red" : ""}`}>
            {me.won ? "🎈당첨🎈" : `${me.rank}등 / ${sync.board.total}명`}
          </p>
        </>
      ) : (
        <p className="text-ink/60">이번 판에는 참가하지 않았어요</p>
      )}
      <Winners sync={sync} className="mt-6 text-ink/70" />
    </div>
  );
}

/** One line per lucky rank: who took it, or that nobody did. */
function Winners({ sync, className, oneLine }: { sync: StageProps["sync"]; className: string; oneLine?: boolean }) {
  return (
    <ul className={className}>
      {(sync.config.ranks ?? [1]).map((rank) => {
        const w = sync.board?.winners.find((x) => x.rank === rank);
        return (
          // Big screen: one line each, and a wide name gives way before the count does.
          <li key={rank} className={oneLine ? "flex justify-center gap-[0.25em] whitespace-nowrap" : undefined}>
            {rank}등: {w ? <><strong className={oneLine ? "min-w-0 truncate" : undefined}>{w.nickname}</strong> {w.value}회</> : "해당 없음"}
          </li>
        );
      })}
    </ul>
  );
}

/** Big-screen side: live top ten while it runs, then the lucky ranks. */
export function ClickerHost({ sync, live }: StageProps) {
  const b = sync.status === "RESULT" ? sync.board : null;
  const anyWinner = !!b?.winners.length;

  useEffect(() => {
    if (anyWinner) confetti({ disableForReducedMotion: true, particleCount: 220, spread: 100, origin: { y: 0.6 }, colors: ["#d8261c", "#1f4ea3", "#f2b90c", "#111111"] });
  }, [anyWinner, sync.round]);

  const rows = b ? b.top : (live?.top ?? []).map((r, i) => ({ ...r, rank: i + 1 }));
  const most = Math.max(1, ...rows.map((r) => r.value));
  const chart = (
    <ol className="mx-auto mt-8 w-full max-w-2xl text-xl tabular-nums">
      {rows.map((r) => {
        const won = !!b && sync.config.ranks?.includes(r.rank);
        return (
          <li key={r.rank} className="relative -mt-0.5 overflow-hidden border-2 border-ink bg-ink">
            <div className={`absolute inset-y-0 left-0 ${won ? "bg-red" : "bg-blue"}`} style={{ width: `${(r.value / most) * 100}%` }} />
            <div className={`relative flex gap-4 px-4 py-1.5 text-paper ${won ? "font-bold" : ""}`}>
              <span className="w-12">{r.rank}등</span>
              <span className="flex-1 truncate text-left">{r.nickname}</span>
              <span>{r.value}</span>
            </div>
          </li>
        );
      })}
    </ol>
  );

  if (sync.status === "COUNTDOWN" || sync.status === "PLAYING") {
    return (
      <div className="w-full text-center">
        <p className="text-3xl text-ink/60">전체 클릭</p>
        <p className="text-[8rem] font-bold leading-none tabular-nums">{live?.totalClicks ?? 0}</p>
        {chart}
      </div>
    );
  }
  if (!b) return null;

  return (
    <div className="w-full text-center" aria-live="polite">
      <Winners sync={sync} oneLine className="space-y-2 text-5xl font-bold leading-tight" />
      {chart}
      <p className="mt-4 text-xl text-ink/60">참가 {b.total}명</p>
    </div>
  );
}
