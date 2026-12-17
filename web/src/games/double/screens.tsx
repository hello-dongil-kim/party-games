import { longName } from "../../lib/status";
import { useEffect, useRef, useState } from "react";
import confetti from "canvas-confetti";
import { score, stopsOf } from "../../../../src/games/double";
import { useFlicker, useRoll } from "../../lib/roll";
import { useServerNow, type Sync } from "../../lib/socket";
import type { StageProps } from "../screens";

const two = (n: number) => String(n).padStart(2, "0");
/** Hundredths of a second as MM:SS:CC. */
const clock = (cs: number) => `${two(Math.floor(cs / 6000))}:${two(Math.floor(cs / 100) % 60)}:${two(cs % 100)}`;
const SCORES = [...new Set(Array.from({ length: 100 }, (_, i) => (i % 10) * Math.floor(i / 10)))];

/** A record with the digit that counts (the last one) picked out. */
function Record({ cs, className = "" }: { cs?: number; className?: string }) {
  if (cs === undefined) return <span className={`tabular-nums text-ink/30 ${className}`}>--:--:--</span>;
  const text = clock(cs);
  return (
    <span className={`tabular-nums ${className}`}>
      {text.slice(0, -1)}
      <strong className="text-red">{text.slice(-1)}</strong>
    </span>
  );
}

/** Running clock on the server's time, stopped at the bell. */
function Clock({ sync, className }: { sync: Sync; className: string }) {
  const [, frame] = useState(0);
  useEffect(() => {
    let id = requestAnimationFrame(function loop() {
      frame((n) => n + 1);
      id = requestAnimationFrame(loop);
    });
    return () => cancelAnimationFrame(id);
  }, []);
  const elapsed = Math.min(Date.now() + sync.offset, sync.endAt) - sync.startAt;
  // Screen readers get the instruction, not a number changing sixty times a second.
  return <p aria-hidden className={`font-bold tabular-nums ${className}`}>{clock(Math.max(0, Math.floor(elapsed / 10)))}</p>;
}

const sum = (stops: number[]) => `${stops[0] % 10} × ${stops[1] % 10}`;

/** Phone screen for DOUBLE STOP: one button, pressed twice. */
export function DoubleGuest({ sync, send, up, error }: StageProps) {
  const d = sync.double;
  // The phone waits while the stage rolls, so it never names the best score before the big screen does.
  const { rolling } = useRoll(d?.bouts.length ?? 0, d?.at ?? 0, sync.offset);
  // Set when a stop has been sent; cleared when the server answers, but never sooner than a double tap takes.
  const [sent, setSent] = useState(false);
  const pressedAt = useRef(0);
  const now = useServerNow(sync.offset);
  const entry = sync.me?.entry ?? null;
  useEffect(() => {
    const id = setTimeout(() => setSent(false), Math.max(0, pressedAt.current + 400 - Date.now()));
    return () => clearTimeout(id);
  }, [entry, error, up, sync.round]);
  // No answer in two seconds (message lost on a dying connection): let them press again. The server takes two stops at most.
  useEffect(() => {
    if (!sent) return;
    const id = setTimeout(() => setSent(false), 2000);
    return () => clearTimeout(id);
  }, [sent]);
  if (sync.status === "LOBBY" || sync.status === "READY") return null;

  const playing = sync.status === "COUNTDOWN" || sync.status === "PLAYING";
  const bout = d?.bouts.length ?? 0; // the bout being played, or the number of bouts judged
  const before = d?.bouts[bout - 1];

  if (playing && (bout === 0 || sync.me?.rank === 1)) {
    const stops = stopsOf(entry, bout);
    // Past the bell the server refuses a stop; the result is a moment away.
    const live = sync.status === "PLAYING" && now < sync.endAt;
    const stop = () => {
      if (!live || Date.now() - pressedAt.current < 400) return; // also swallows the click that follows a pointerdown
      pressedAt.current = Date.now();
      send({ t: "stop", round: sync.round, bout, n: stops.length });
      setSent(true);
    };
    return (
      <div className="mt-4 w-full short:mt-2">
        {before ? <p className="text-xl font-extrabold text-red">{before.top}점 동점 {before.tied}명 · 재대결!</p> : null}
        {stops.length < 2 ? <Clock sync={sync} className="mt-2 text-6xl short:text-5xl" /> : <p className="mt-2 text-6xl font-extrabold tabular-nums text-red short:text-5xl">{sum(stops)} = {score(stops)}점</p>}
        <p className="mt-3 flex justify-center gap-5 text-2xl font-semibold">
          <Record cs={stops[0]} />
          <Record cs={stops[1]} />
        </p>
        {stops.length < 2 ? (
          <>
            {/* pointerdown, not click: a click waits for the finger to lift. */}
            <button
              onPointerDown={(e) => e.button === 0 && stop()}
              onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && !e.repeat && stop()}
              onClick={stop /* assistive tech that only clicks */}
              disabled={!live || !up || sent}
              className="tap mt-5 aspect-square w-[min(calc(100%-8px),30dvh)] text-5xl short:mt-3 short:w-[min(calc(100%-8px),34dvh)]"
            >
              {!up ? "연결 중…" : "STOP"}
            </button>
            <p className="mt-4 text-ink/70">{live ? `${2 - stops.length}번 남았어요 · 끝자리끼리 곱해요` : sync.status === "PLAYING" ? "마감! 결과를 기다려 주세요" : "두 번 멈추세요 · 끝자리끼리 곱해요"}</p>
            {error === "bad_state" && live ? <p role="alert" className="mt-2 text-sm font-semibold">접수되지 않았습니다. 다시 눌러 주세요.</p> : null}
          </>
        ) : (
          <p className="mt-6 text-xl font-semibold" aria-live="polite">결과를 기다려 주세요</p>
        )}
      </div>
    );
  }
  if (playing) {
    return (
      <div className="mt-6" aria-live="polite">
        <p className="text-xl font-semibold">{before ? `${before.top}점 동점 ${before.tied}명이 재대결 중` : "진행 중"}</p>
        <p className="mt-2 text-ink/70">무대를 지켜봐 주세요</p>
      </div>
    );
  }

  // REVEAL or RESULT.
  const last = d?.bouts.at(-1);
  if (!d || !last || (d.done && !d.winner)) return <p className="mt-6 text-ink/70">두 번 다 누른 사람이 없어 끝났어요</p>;
  const mine = stopsOf(entry, d.bouts.length - 1);
  const myScore = mine.length ? (
    <p className="text-ink/70">
      내 점수 <strong className="text-3xl tabular-nums text-ink">{score(mine)}점</strong>
      {mine.length === 2 ? <span className="tabular-nums"> ({sum(mine)})</span> : " (한 번만 눌러 기록이 없어요)"}
    </p>
  ) : null;
  if (rolling) {
    return (
      <div className="mt-6" aria-live="polite">
        {myScore}
        <p className="mt-4 text-xl font-semibold">두구두구…</p>
      </div>
    );
  }
  const won = !!sync.me?.won;
  const verdict = won ? "🎈당첨🎈" : !d.done && sync.me?.rank === 1 ? "공동 1등! 재대결 준비" : d.done ? "게임이 끝났어요" : `${last.tied}명이 재대결해요`;
  return (
    <div className="mt-6" aria-live="polite">
      {myScore}
      <p className={`mt-3 font-extrabold ${won ? "text-4xl text-red" : "text-2xl"}`}>{verdict}</p>
      <p className="mt-3 text-ink/70 tabular-nums">최고 {last.top}점 · {last.tied}명</p>
      {d.lot ? <p className="mt-1 text-ink/70">동점이 이어져 추첨으로 정했어요</p> : null}
      {d.done ? <p className="mt-3 text-ink/70 [overflow-wrap:anywhere]">당첨: <strong>{d.winner}</strong></p> : null}
    </div>
  );
}

/** Big-screen side of DOUBLE STOP: the running clock, then the best score and who shares it. */
export function DoubleHost({ sync }: StageProps) {
  const d = sync.double;
  const { settled, rolling } = useRoll(d?.bouts.length ?? 0, d?.at ?? 0, sync.offset);
  const passing = useFlicker(SCORES, rolling);
  const over = !!d?.done && !rolling;
  useEffect(() => {
    if (over && d?.winner) confetti({ disableForReducedMotion: true, particleCount: 160, spread: 100, origin: { y: 0.6 }, colors: ["#d8261c", "#1f4ea3", "#f2b90c", "#111111"] });
  }, [over, sync.round]);
  const playing = sync.status === "COUNTDOWN" || sync.status === "PLAYING";
  const bout = d?.bouts.length ?? 0;
  const before = d?.bouts[bout - 1];
  // Best score and how many shared it, bout after bout: 81점 3명 → 42점 1명.
  const trail = d && settled > 1 ? d.bouts.slice(0, settled).map((b) => `${b.top}점 ${b.tied}명`).join(" → ") : "";

  if (playing || !d?.bouts.length || (d.done && !d.winner)) {
    return (
      <div className="w-full text-center" aria-live="polite">
        <p className="text-4xl font-semibold">{before ? `${before.top}점 동점 ${before.tied}명 · 재대결` : "두 번 멈춰 끝자리끼리 곱하기"}</p>
        {playing ? <Clock sync={sync} className="mt-8 text-[8vw] leading-none" /> : <p className="mt-10 text-5xl font-bold">두 번 다 누른 사람이 없어 끝났어요</p>}
        {sync.status === "PLAYING" ? (
          <p className="mt-8 text-4xl tabular-nums">완료 <strong className="text-6xl font-extrabold">{sync.submitted}</strong> / {before?.tied ?? Math.max(sync.playerCount, sync.submitted)}명</p>
        ) : null}
        {trail ? <p className="mt-6 text-2xl text-ink/60 tabular-nums">{trail}</p> : null}
      </div>
    );
  }
  const b = d.bouts[d.bouts.length - 1];
  return (
    <div className="w-full text-center" aria-live="polite">
      <p className="text-4xl font-semibold">{d.bouts.length > 1 ? `재대결 ${d.bouts.length - 1}회차 · ` : ""}최고 점수</p>
      <p className={`mt-2 text-[11rem] font-extrabold leading-none tabular-nums ${rolling ? "opacity-60" : "text-red"}`}>{rolling ? (passing ?? "…") : b.top}</p>
      {rolling ? (
        <p className="mt-4 text-4xl font-semibold">두구두구…</p>
      ) : (
        <>
          {over ? (
            <>
              <p className="mt-2 text-3xl text-ink/60">{d.lot ? "동점이 이어져 추첨 · 당첨" : "당첨"}</p>
              <p className={`mt-2 font-extrabold text-red [overflow-wrap:anywhere] ${longName(d.winner ?? "") ? "text-5xl" : "text-8xl"}`}>{d.winner}</p>
            </>
          ) : (
            <p className="mt-2 text-5xl font-extrabold text-red">{b.tied}명 동점 · 재대결!</p>
          )}
          {/* The winner's name is already up there: only the two digits are news. */}
          {over && !d.lot ? (
            <p className="mt-4 text-4xl tabular-nums text-ink/60">{b.names[0]?.stops.length === 2 ? sum(b.names[0].stops) : ""}</p>
          ) : (
            <ul className={`mx-auto mt-6 flex max-w-3xl flex-wrap justify-center gap-x-6 gap-y-2 ${b.names.length > 6 ? "text-xl" : "text-2xl"}`}>
              {b.names.map((n, i) => (
                <li key={i} className="max-w-full truncate">
                  <span className="inline-block max-w-[5.5em] truncate align-bottom">{n.nickname}</span> <span className="tabular-nums text-ink/60">{n.stops.length === 2 ? sum(n.stops) : "—"}</span>
                </li>
              ))}
              {b.tied > b.names.length ? <li className="text-ink/60">외 {b.tied - b.names.length}명</li> : null}
            </ul>
          )}
        </>
      )}
      {trail ? <p className="mt-6 text-2xl text-ink/60 tabular-nums">{trail}</p> : null}
    </div>
  );
}
