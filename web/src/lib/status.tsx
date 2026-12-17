import { useServerNow, type Sync } from "./socket";

/** The one-line "what is happening now" shown on both guest and host screens. */
export function StatusLine({ sync, slug }: { sync: Sync; slug: string }) {
  const now = useServerNow(sync.offset);
  const secs = (ms: number) => Math.max(0, Math.ceil(ms / 1000));
  switch (sync.status) {
    case "LOBBY":
      return <>입장을 기다리는 중</>;
    case "READY":
      return <>곧 시작합니다 · {sync.roundNo}라운드</>;
    case "COUNTDOWN":
      return <span className="tabular-nums">{secs(sync.startAt - now) || "시작!"}</span>;
    case "PLAYING":
      // The stopwatch game is about counting in your head: never show a clock.
      if (slug === "stopwatch") return <>진행 중</>;
      return <span className="tabular-nums">진행 중 · {secs(sync.endAt - now)}초 남음</span>;
    case "REVEAL":
      return <>결과 공개 중</>;
    case "RESULT":
      return <>결과 발표</>;
  }
}

/**
 * Too wide for the largest type on the big screen's stage half, so it is set one size down and stays on one line.
 * Width, not length: 한글 5자 fits, ten Latin letters do not. Hangul and emoji count 1em, Latin letters and digits about 0.8em.
 */
export const longName = (name: string) => [...name].reduce((w, ch) => w + (/[\u0020-\u024F]/.test(ch) ? 0.8 : 1), 0) > 5.5;
