import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { planes, type Game } from "../games/registry";
import { screens } from "../games/screens";
import { useRoll } from "../lib/roll";
import { useRoom } from "../lib/socket";
import { StatusLine } from "../lib/status";
import type { Config, Status } from "../../../src/protocol";

type HostCmd = "configure" | "start" | "end" | "replay" | "toLobby" | "revealNext";
type Action = { label: string; t: HostCmd; confirm?: string };

/** Buttons the host may press in each status. The server checks the status again. */
const actions: Record<Status, Action[]> = {
  LOBBY: [{ label: "게임 준비", t: "configure" }],
  READY: [
    { label: "시작", t: "start" },
    { label: "설정 적용", t: "configure" },
    { label: "대기실로", t: "toLobby" },
  ],
  COUNTDOWN: [],
  PLAYING: [{ label: "지금 마감", t: "end", confirm: "진행 중인 게임을 지금 마감할까요?" }],
  REVEAL: [{ label: "다음 숫자", t: "revealNext" }],
  RESULT: [
    { label: "다시 진행", t: "replay", confirm: "이번 결과를 무효로 하고 같은 게임을 다시 할까요?" },
    { label: "대기실로", t: "toLobby", confirm: "대기실로 돌아갈까요?" },
  ],
};

/** Wording that differs per game. Keyed by slug, then by the default label. */
const labels: Record<string, Record<string, string> | undefined> = {
  lotto: { "다음 숫자": "다음 번호" },
  draw: { 시작: "뽑기", "다음 숫자": "다음 당첨자", "다시 진행": "다시 뽑기" },
  rps: { "다음 숫자": "다음 판" },
  double: { "다음 숫자": "재대결" },
};
const confirms: Record<string, Record<string, string> | undefined> = {
  draw: { "다시 진행": "새로 뽑을까요? 방금 결과는 화면에서 사라집니다." },
};

/** Settings the host can type before a round. Empty means "let the server choose". */
const settings: Record<string, { key: keyof Config; label: string; hint: string; min: number; max: number; list?: number }[] | undefined> = {
  // `list` = up to that many numbers, separated by commas or spaces.
  clicker: [{ key: "ranks", label: "당첨 순위", hint: "1 (예: 1, 50)", min: 1, max: 1000, list: 10 }],
  number: [
    { key: "max", label: "숫자 범위 1~", hint: "자동(인원÷2)", min: 2, max: 500 },
    { key: "seconds", label: "제한 시간(초)", hint: "30", min: 10, max: 300 },
  ],
  lotto: [
    { key: "count", label: "당첨 인원", hint: "1", min: 1, max: 50 },
    { key: "seconds", label: "접수 시간(초)", hint: "60", min: 10, max: 300 },
  ],
  draw: [{ key: "count", label: "뽑을 인원", hint: "1", min: 1, max: 50 }],
  rps: [{ key: "seconds", label: "선택 시간(초)", hint: "8", min: 5, max: 30 }],
  double: [{ key: "seconds", label: "제한 시간(초)", hint: "15", min: 5, max: 30 }],
};

const describeConfig = (slug: string, c: Config) =>
  slug === "number" && c.max ? `1 ~ ${c.max} · 제한 ${c.seconds}초`
  : slug === "clicker" && c.ranks ? `이번 판 당첨: ${c.ranks.map((r) => `${r}등`).join(", ")}`
  : slug === "lotto" && c.count ? `당첨 ${c.count}명 · 접수 ${c.seconds}초`
  : slug === "rps" && c.seconds ? `1명 남을 때까지 · 판마다 ${c.seconds}초`
  : slug === "double" && c.seconds ? `${c.seconds}초 안에 두 번 STOP · 1등 동점은 재대결`
  : slug === "draw" && c.count ? `${c.count}명 추첨`
  : "";

/** What the host typed, as numbers. One number for a plain field, several for a list. */
const parse = (text: string) => text.split(/[\s,]+/).filter(Boolean).map(Number);

export function Host({ game }: { game: Game }) {
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [auto, setAuto] = useState(false);
  const { up, sync, live, send } = useRoom(game.slug, "host", undefined, true);
  const joinUrl = `${location.origin}/${game.slug}`;
  const Stage = screens[game.slug]?.Host;
  const fields = settings[game.slug] ?? [];
  const revealing = sync?.status === "REVEAL";
  // Steps already on stage: numbers (number, lotto), winners (draw) or bouts (rps, double).
  const shown = sync?.reveal?.shown.length ?? sync?.rps?.hands.length ?? sync?.double?.bouts.length ?? (game.slug === "draw" ? sync?.stage?.winners.length : sync?.stage?.drawn.length) ?? 0;
  // While a lotto/draw/rps/double step is still rolling on stage, the next press would cut it short.
  const { rolling } = useRoll(sync?.stage || sync?.rps || sync?.double ? shown : 0, sync?.stage?.at ?? sync?.rps?.at ?? sync?.double?.at ?? 0, sync?.offset ?? 0);
  const emptyDraw = game.slug === "draw" && !sync?.playerCount;
  const pausesOnly = game.slug === "number"; // auto-play would spoil the other reveals

  // Auto-play the count-up: one number every half second until the result is on screen.
  useEffect(() => {
    if (!revealing) return setAuto(false);
    if (!auto || !up) return;
    // One press per step actually shown: wait for the new step to arrive, then half a second, then the next.
    const id = setTimeout(() => send({ t: "revealNext", round: sync.round, index: shown }), 500);
    return () => clearTimeout(id);
  }, [auto, revealing, up, sync?.round, shown]);

  const run = (a: Action, round: number) => {
    // `round` is captured when the button was drawn: if the round moved on while a confirm box was open, the server refuses.
    const confirm = a.confirm && (confirms[game.slug]?.[a.label] ?? a.confirm);
    if (confirm && !window.confirm(confirm)) return;
    if (a.t === "revealNext") return send({ t: a.t, round, index: shown });
    if (a.t !== "configure") return send({ t: a.t, round });
    // The server would silently replace an out-of-range value with its default, so stop here and say why.
    const bad = fields.find((f) => {
      const nums = parse(draft[f.key] ?? "");
      return nums.length > (f.list ?? 1) || new Set(nums).size < nums.length || nums.some((n) => !(Number.isInteger(n) && n >= f.min && n <= f.max));
    });
    if (bad) return window.alert(`${bad.label}: ${bad.min}~${bad.max} 사이의 정수${bad.list ? `를 겹치지 않게 ${bad.list}개까지` : ""} 입력하세요.`);
    const filled = fields.filter((f) => parse(draft[f.key] ?? "").length);
    const config = Object.fromEntries(filled.map((f) => [f.key, f.list ? parse(draft[f.key]) : parse(draft[f.key])[0]]));
    send({ t: "configure", round, config });
  };
  const resetAll = () => {
    const round = sync?.round; // the round on screen when the box opened: a reset typed after it moved on is refused
    const typed = window.prompt("참가자와 기록을 모두 지웁니다. 계속하려면 RESET 을 입력하세요.");
    if (typed === "RESET") send({ t: "resetAll", confirm: "RESET", round });
  };

  const inLobby = !sync || sync.status === "LOBBY" || sync.status === "READY";
  const canConfigure = sync?.status === "LOBBY" || sync?.status === "READY";

  return (
    <main className="grid min-h-dvh grid-cols-2">
      <section className="flex flex-col items-center justify-center px-12 pb-20">
        <p className="k fixed left-6 top-5"><a href="/host" className="underline underline-offset-4">← PLAY.HOST</a></p>
        {inLobby || !Stage ? (
          <>
            <div className="box p-8 shadow-[10px_10px_0_#111]">
              <QRCodeSVG value={joinUrl} size={420} marginSize={2} />
            </div>
            <p className="mt-6 text-3xl font-semibold">{joinUrl.replace(/^https?:\/\//, "")}</p>
          </>
        ) : (
          <Stage sync={sync} send={send} up={up} live={live} />
        )}
      </section>
      <section className={`flex flex-col justify-center border-l-2 border-ink px-14 pb-20 ${planes[game.color]}`}>
        <h1 className="text-6xl font-extrabold tracking-tight">{game.title}</h1>
        <p className="mt-4 text-2xl opacity-80">{game.blurb}</p>
        <p className="mt-12 text-3xl">
          접속 <strong className="text-7xl font-extrabold tabular-nums">{sync?.playerCount ?? 0}</strong>명
        </p>
        <p className="mt-6 text-4xl font-semibold" aria-live="polite">{sync ? <StatusLine sync={sync} slug={game.slug} /> : null}</p>
        {sync && sync.status !== "LOBBY" ? <p className="mt-3 text-2xl font-semibold">{describeConfig(game.slug, sync.config)}</p> : null}
        {sync?.status === "READY" && (sync.config.ranks?.at(-1) ?? 0) > sync.playerCount ? (
          <p role="alert" className="mt-3 inline-block bg-ink px-3 py-1 text-xl text-paper">당첨 순위가 접속 인원({sync.playerCount}명)보다 큽니다. 그 순위는 "해당 없음"이 됩니다.</p>
        ) : null}
        {!up ? <p className="mt-4 inline-block self-start bg-ink px-3 py-1 text-xl text-paper">연결 확인 중…</p> : null}
      </section>
      <nav className="fixed inset-x-0 bottom-0 flex flex-row-reverse items-center gap-4 border-t-2 border-ink bg-paper px-6 py-3">
        {/* Nobody in the room: the server would refuse the draw, so say why instead. */}
        {(sync ? actions[sync.status] : []).filter((a) => a.t !== "end" || game.slug === "number" || game.slug === "lotto").map((a) => (
          <button key={a.label} onClick={() => run(a, sync!.round)} disabled={!up || rolling || (emptyDraw && a.t === "start")} className={`btn ${a.t === "start" || a.t === "revealNext" ? "btn-main" : ""}`}>
            {labels[game.slug]?.[a.label] ?? a.label}
          </button>
        ))}
        {emptyDraw && sync?.status === "READY" ? <span className="text-sm font-semibold">접속한 사람이 없어 뽑을 수 없습니다</span> : null}
        {revealing && pausesOnly ? (
          <label className="flex items-center gap-2 text-lg">
            <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} className="size-5" />
            자동 재생
          </label>
        ) : null}
        {canConfigure
          ? fields.map((f) => (
              <label key={f.key} className="flex items-center gap-2 text-sm font-semibold">
                {f.label}
                <input
                  type={f.list ? "text" : "number"}
                  inputMode="numeric"
                  placeholder={f.hint}
                  min={f.min}
                  max={f.max}
                  value={draft[f.key] ?? ""}
                  onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))}
                  className="field w-36 !py-2"
                />
              </label>
            ))
          : null}
        <button onClick={resetAll} disabled={!up} className="mr-auto px-4 py-3 text-sm text-ink/60 underline disabled:opacity-40">
          전체 초기화
        </button>
      </nav>
    </main>
  );
}
