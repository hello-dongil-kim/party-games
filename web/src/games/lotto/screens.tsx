import { longName } from "../../lib/status";
import { useEffect, useState } from "react";
import confetti from "canvas-confetti";
import { decodePicks, LOTTO_MAX, LOTTO_PICKS } from "../../../../src/games/stage";
import { useFlicker, useRoll } from "../../lib/roll";
import type { StageProps } from "../screens";

const all = Array.from({ length: LOTTO_MAX }, (_, i) => i + 1);

/** One lotto ball. `hit` = drawn and mine, `out` = drawn. */
function Ball({ n, tone, big }: { n: number | string; tone: "plain" | "hit" | "out"; big?: boolean }) {
  const color = tone === "hit" ? "bg-red text-white" : tone === "out" ? "bg-ink text-paper" : "bg-white";
  return (
    <span className={`inline-flex items-center justify-center rounded-full border-2 border-ink font-bold tabular-nums ${big ? "aspect-square w-full text-5xl" : "size-11 text-lg"} ${color}`}>
      {n}
    </span>
  );
}

/** Phone screen for "실시간 로또": pick six once, then watch the numbers come out. */
export function LottoGuest({ sync, send, up, error }: StageProps) {
  const [selected, setSelected] = useState<number[]>([]);
  // Set when a ticket has been sent; cleared when the server answers, or after two seconds.
  const [sent, setSent] = useState(false);
  useEffect(() => setSent(false), [error, up, sync.round]);
  useEffect(() => {
    if (!sent) return;
    const id = setTimeout(() => setSent(false), 2000);
    return () => clearTimeout(id);
  }, [sent]);
  // In-page confirm step: some in-app browsers swallow window.confirm.
  const [confirming, setConfirming] = useState(false);
  useEffect(() => (setSelected([]), setConfirming(false)), [sync.round]);
  const rejected = error === "bad_state" || error === "bad_pick";
  const entry = sync.me?.entry ?? null;
  // The phone waits while the stage rolls, so it never shows a number before the big screen does.
  const { settled, rolling } = useRoll(sync.stage?.drawn.length ?? 0, sync.stage?.at ?? 0, sync.offset);
  const full = selected.length === LOTTO_PICKS;

  if (sync.status === "PLAYING" && entry === null) {
    const toggle = (n: number) => {
      setConfirming(false);
      setSelected((s) => (s.includes(n) ? s.filter((x) => x !== n) : s.length < LOTTO_PICKS ? [...s, n].sort((a, b) => a - b) : s));
    };
    const auto = () => {
      setConfirming(false);
      // Not for judging, only a convenience: Math.random is enough.
      const pool = [...all];
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
      setSelected(pool.slice(0, LOTTO_PICKS).sort((a, b) => a - b));
    };
    const submit = () => {
      send({ t: "picks", round: sync.round, numbers: selected });
      setSent(true);
      setConfirming(false);
    };
    return (
      <div className="mt-6 w-full pb-36 short:mt-3">
        <p className="text-center text-ink/70">숫자 {LOTTO_PICKS}개를 고르세요 ({selected.length}/{LOTTO_PICKS})</p>
        <div role="group" aria-label="숫자 선택" className="mt-4 grid grid-cols-7 gap-1.5">
          {all.map((n) => (
            <button
              key={n}
              aria-pressed={selected.includes(n)}
              onClick={() => toggle(n)}
              className={`aspect-square rounded-full border-2 border-ink font-semibold tabular-nums ${
                selected.includes(n) ? "bg-blue text-paper" : full ? "bg-white text-ink/40" : "bg-white"
              }`}
            >
              {n}
            </button>
          ))}
        </div>
        <div className="fixed inset-x-0 bottom-0 border-t-2 border-ink bg-paper p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          {confirming && up && !sent ? (
            <div className="mx-auto max-w-md" role="alertdialog" aria-label="제출 확인">
              <p className="text-center font-semibold">{selected.join(", ")} 으로 확정할까요? 제출하면 바꿀 수 없습니다.</p>
              <div className="mt-3 flex gap-3">
                <button onClick={() => setConfirming(false)} className="btn flex-1">취소</button>
                <button onClick={submit} className="btn btn-main flex-1">확정</button>
              </div>
            </div>
          ) : (
            <div className="mx-auto flex max-w-md gap-3">
              <button onClick={auto} disabled={sent} className="btn">자동 선택</button>
              <button onClick={() => setConfirming(true)} disabled={!full || !up || sent} className="btn btn-main flex-1">
                {!up ? "연결 확인 중…" : sent ? "제출하는 중…" : full ? "제출" : `${LOTTO_PICKS - selected.length}개 더 고르세요`}
              </button>
            </div>
          )}
          {rejected ? <p role="alert" className="mt-2 text-center text-sm font-semibold">제출이 접수되지 않았습니다. 다시 눌러 주세요.</p> : null}
        </div>
      </div>
    );
  }

  if (sync.status !== "PLAYING" && sync.status !== "REVEAL" && sync.status !== "RESULT") return null;

  const st = sync.stage;
  const mine = entry === null ? [] : decodePicks(entry);
  const drawn = (st?.drawn ?? []).slice(0, settled);
  const over = !!st?.done && !rolling;
  const hits = mine.filter((n) => drawn.includes(n)).length;
  let badge = "제출 완료";
  if (sync.me?.won && over) badge = "🎈당첨🎈";
  else if (over) badge = `${hits}개 맞혔어요 · 아쉽지만 다음 기회에`;
  else if (st) badge = `${drawn.length}개 공개 · ${hits}개 맞혔어요`;

  return (
    <div className="mt-6 w-full text-center" aria-live="polite">
      {entry === null ? (
        <p className="text-ink/60">이번 판은 제출하지 않았어요</p>
      ) : (
        <>
          <p className="text-ink/60">내 번호</p>
          <p className="mt-3 flex flex-wrap justify-center gap-1.5">
            {mine.map((n) => <Ball key={n} n={n} tone={drawn.includes(n) ? "hit" : "plain"} />)}
          </p>
          <p className={`mt-4 text-xl font-semibold ${sync.me?.won && over ? "text-red" : ""}`}>{badge}</p>
        </>
      )}
      {drawn.length ? (
        <>
          <p className="mt-6 text-ink/60">당첨 번호</p>
          <p className="mt-2 flex flex-wrap justify-center gap-1.5">{drawn.map((n) => <Ball key={n} n={n} tone="out" />)}</p>
        </>
      ) : null}
      {st?.done && st.total === 0 ? <p className="mt-6 text-ink/70">제출한 사람이 없습니다</p> : null}
    </div>
  );
}

/** Big-screen side of "실시간 로또": ticket counter, then six balls and the winners. */
export function LottoHost({ sync }: StageProps) {
  const st = sync.stage;
  // Each press sends a light hopping over the numbers still in the drum, then it lands.
  const { settled, rolling } = useRoll(st?.drawn.length ?? 0, st?.at ?? 0, sync.offset);
  const left = all.filter((n) => !st?.drawn.slice(0, settled).includes(n));
  const lit = useFlicker(left, rolling);
  const over = !!st?.done && !rolling;
  const names = over ? st!.winners.map((w) => w.nickname).join() : "";
  useEffect(() => {
    if (names) confetti({ disableForReducedMotion: true, particleCount: 220, spread: 100, origin: { y: 0.6 }, colors: ["#d8261c", "#1f4ea3", "#f2b90c", "#111111"] });
  }, [names, sync.round]);

  if (sync.status === "COUNTDOWN" || sync.status === "PLAYING") {
    return (
      <div className="text-center">
        <p className="text-3xl text-ink/60">1 ~ {LOTTO_MAX} 중 {LOTTO_PICKS}개</p>
        <p className="mt-6 text-[10rem] font-bold leading-none tabular-nums text-red">{sync.submitted}</p>
        <p className="mt-2 text-3xl">명 제출 / 접속 {sync.playerCount}명</p>
      </div>
    );
  }
  if (!st) return null;
  if (st.done && st.total === 0) return <p className="text-7xl font-bold">제출한 사람이 없습니다</p>;

  const drawn = st.drawn.slice(0, settled);
  // The tally on screen belongs to the numbers on screen: it is not known for the step still rolling, so hide it.
  const tally = rolling ? [] : st.tally;
  // Highest hit count anyone has so far, and how many people share it.
  const best = tally.reduce((b, n, h) => (n > 0 ? h : b), 0);
  return (
    <div className="w-full text-center" aria-live="polite">
      <p className="mx-auto grid max-w-xl grid-cols-6 gap-3">
        {Array.from({ length: LOTTO_PICKS }, (_, i) => <Ball key={i} n={drawn[i] ?? "?"} tone={drawn[i] ? "out" : "plain"} big />)}
      </p>
      {over ? (
        // Few winners: big names. Many (up to 50): a grid that still fits one screen.
        <ol className={`mx-auto mt-8 max-w-3xl font-bold leading-tight text-red ${
          st.winners.length > 24 ? "grid grid-cols-4 gap-x-3 gap-y-1 text-lg" : st.winners.length > 8 ? "grid grid-cols-3 gap-x-4 gap-y-1 text-2xl" : st.winners.length > 3 ? "grid grid-cols-2 gap-x-6 gap-y-2 text-4xl" : "space-y-2"
        }`}>
          {st.winners.map((w, i) => (
            <li key={i} className={st.winners.length > 3 ? "truncate" : `[overflow-wrap:anywhere] ${longName(w.nickname) ? "text-4xl" : "text-7xl"}`}>
              {w.nickname} <span className="text-[0.5em] text-ink/70">{w.hits}개</span>
            </li>
          ))}
        </ol>
      ) : (
        <>
          <ol className="mx-auto mt-8 grid max-w-xl grid-cols-9 gap-1.5 text-xl font-semibold tabular-nums" aria-hidden>
            {all.map((n) => (
              <li key={n} className={`border-2 border-ink py-1 ${drawn.includes(n) ? "bg-ink text-paper" : rolling && lit === n ? "bg-blue text-paper" : "bg-white"}`}>{n}</li>
            ))}
          </ol>
          <p className="mt-6 min-h-12 text-4xl font-semibold">
            {rolling ? "두구두구…" : drawn.length === 0 ? "첫 번호부터 공개합니다" : best > 0 ? `최다 ${best}개 적중 · ${tally[best]}명` : "아직 아무도 못 맞혔어요"}
          </p>
        </>
      )}
      <p className="mt-6 text-2xl text-ink/60 tabular-nums">
        {tally.map((n, h) => (h > 0 && n > 0 ? `${h}개 ${n}명` : "")).filter(Boolean).reverse().join(" · ")}
      </p>
    </div>
  );
}
