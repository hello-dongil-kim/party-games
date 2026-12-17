import { useEffect, useState } from "react";
import type { StageProps } from "../screens";

/** Phone screen for "숫자 찾기": pick once, then watch the count-up. */
export function NumberGuest({ sync, send, up, error }: StageProps) {
  const [selected, setSelected] = useState<number>();
  // Set when a pick has been sent; cleared when the server answers (entry appears, or an error comes back).
  const [sent, setSent] = useState(false);
  useEffect(() => setSent(false), [error, up, sync.round]);
  // The same rejection twice, or a lost answer, never changes `error`: unlock by time as well.
  useEffect(() => {
    if (!sent) return;
    const id = setTimeout(() => setSent(false), 2000);
    return () => clearTimeout(id);
  }, [sent]);
  // In-page confirm step: some in-app browsers swallow window.confirm.
  const [confirming, setConfirming] = useState(false);
  // New round: last round's pick may not even be in range any more.
  useEffect(() => (setSelected(undefined), setConfirming(false)), [sync.round]);
  const rejected = error === "bad_state" || error === "bad_pick";
  const mine = sync.me?.entry ?? null;
  const max = sync.config.max ?? 0;

  if (sync.status === "PLAYING" && mine === null) {
    const submit = () => {
      if (selected === undefined) return;
      send({ t: "pick", round: sync.round, number: selected });
      setSent(true);
      setConfirming(false);
    };
    return (
      <div className="mt-6 w-full pb-28">
        <p className="text-center text-ink/70">나만 고를 것 같은 숫자 하나를 고르세요</p>
        <div role="radiogroup" aria-label="숫자 선택" className="mt-4 grid grid-cols-5 gap-2">
          {Array.from({ length: max }, (_, i) => i + 1).map((n) => (
            <button
              key={n}
              role="radio"
              aria-checked={selected === n}
              onClick={() => (setSelected(n), setConfirming(false))}
              className={`min-h-12 border-2 border-ink text-lg font-semibold tabular-nums ${
                selected === n ? "bg-yellow shadow-[3px_3px_0_#111]" : "bg-white"
              }`}
            >
              {selected === n ? `✓ ${n}` : n}
            </button>
          ))}
        </div>
        <div className="fixed inset-x-0 bottom-0 border-t-2 border-ink bg-paper p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          {confirming && up && !sent ? (
            <div className="mx-auto max-w-md" role="alertdialog" aria-label="제출 확인">
              <p className="text-center font-semibold">{selected}번으로 확정할까요? 제출하면 바꿀 수 없습니다.</p>
              <div className="mt-3 flex gap-3">
                <button onClick={() => setConfirming(false)} className="btn flex-1">취소</button>
                <button onClick={submit} className="btn btn-main flex-1">확정</button>
              </div>
            </div>
          ) : (
            <button
              onClick={() => setConfirming(true)}
              disabled={selected === undefined || !up || sent}
              className="btn btn-main mx-auto block w-full max-w-md"
            >
              {!up ? "연결 확인 중…" : sent ? "제출하는 중…" : selected === undefined ? "숫자를 고르세요" : `${selected}번으로 제출`}
            </button>
          )}
          {rejected ? <p role="alert" className="mt-2 text-center text-sm font-semibold">제출이 접수되지 않았습니다. 다시 눌러 주세요.</p> : null}
        </div>
      </div>
    );
  }

  if (sync.status !== "PLAYING" && sync.status !== "REVEAL" && sync.status !== "RESULT") return null;

  const r = sync.reveal;
  const myStep = r?.shown.find((s) => s.number === mine);
  let badge = "발표를 기다려 주세요";
  if (sync.status === "PLAYING") badge = "제출 완료";
  else if (sync.me?.won) badge = "🎈당첨🎈";
  else if (r?.done) badge = "아쉽지만 다음 기회에";
  // Not "탈락": if no number turns out unique, everyone is still in the draw.
  else if (myStep && myStep.count > 1) badge = `${myStep.count}명이 골랐어요`;
  else if (myStep) badge = "나만 골랐어요";

  return (
    <div className="mt-6 text-center" aria-live="polite">
      {mine === null ? (
        <p className="text-ink/60">이번 판은 제출하지 않았어요</p>
      ) : (
        <>
          <p className="text-ink/60">내 숫자</p>
          <p className="text-7xl font-bold tabular-nums text-red">{mine}</p>
          <p className={`mt-3 text-xl font-semibold ${sync.me?.won ? "text-red" : ""}`}>{badge}</p>
        </>
      )}
      {r?.done && r.winner ? (
        <p className="mt-6 text-ink/70">
          당첨: <strong>{r.winner.number}번 {r.winner.nickname}</strong>
          {r.how === "draw" ? " (단독 숫자가 없어 전체 추첨)" : ""}
        </p>
      ) : null}
      {r?.done && r.how === "none" ? <p className="mt-6 text-ink/70">제출한 사람이 없습니다</p> : null}
    </div>
  );
}
