import { cleanNick, NICK_CELLS, nickOk } from "../../../src/games/rules";
import { useState, type FormEvent } from "react";
import { planes, type Game } from "../games/registry";
import { screens } from "../games/screens";
import { useRoom, useSession } from "../lib/socket";
import { StatusLine } from "../lib/status";

const NICK_KEY = "nickname";

export function Guest({ game }: { game: Game }) {
  const [session] = useSession();
  const [nickname, setNickname] = useState(() => {
    // Storage can be blocked (private mode, some in-app browsers): the name then lives for this tab only.
    try {
      return localStorage.getItem(NICK_KEY) ?? "";
    } catch {
      return "";
    }
  });
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState(false);
  const { up, sync, error, send } = useRoom(game.slug, "guest", nickname, !!session && nickOk(nickname));
  const Stage = screens[game.slug]?.Guest;

  const clean = cleanNick(draft);
  const tooLong = !!clean && !nickOk(clean); // too wide, or something the big screen cannot show
  const save = (e: FormEvent) => {
    e.preventDefault();
    const name = clean;
    if (!nickOk(name)) return;
    try {
      localStorage.setItem(NICK_KEY, name);
    } catch {}
    setNickname(name);
    setEditing(false);
  };

  const name = sync?.me?.nickname ?? nickname;
  // The server rejected the stored nickname: ask again instead of looping on the error.
  // A name kept from before the width rule is asked for again without a round trip.
  const needsName = !nickOk(nickname) || error === "nickname" || editing;

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col px-5 pb-8 short:pb-4">
      <header className={`-mx-5 border-b-2 border-ink px-5 pb-5 pt-6 short:flex short:items-center short:gap-4 short:py-3 ${planes[game.color]}`}>
        <a href="/" className="k underline underline-offset-4">← PLAY</a>
        <h1 className="mt-3 text-3xl font-extrabold short:mt-0 short:text-xl">{game.title}</h1>
      </header>

      {needsName ? (
        <form onSubmit={save} className="mt-8">
          <label htmlFor="nick" className="block text-sm text-ink/70">이름 또는 닉네임</label>
          <input
            id="nick"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={NICK_CELLS * 2}
            aria-describedby="nick-rule"
            autoComplete="nickname"
            autoFocus
            className="field mt-2 w-full"
          />
          <p id="nick-rule" className={`mt-2 text-sm ${tooLong ? "font-semibold text-red" : "text-ink/60"}`}>한글 5자, 영문·숫자 10자까지. 당첨되면 무대 화면에 이 이름이 표시됩니다.</p>
          <button
            disabled={!nickOk(clean)}
            className="btn btn-main mt-6 w-full"
          >
            {editing ? "이름 바꾸기" : "입장하기"}
          </button>
          {editing ? <button type="button" onClick={() => setEditing(false)} className="btn mt-3 w-full">취소</button> : null}
        </form>
      ) : (
        <section className="mt-8 flex flex-1 short:mt-4 flex-col items-center justify-center text-center" aria-live="polite">
          {sync ? (
            <>
              {/* The welcome is for the lobby only; after that the name lives in the bottom bar. */}
              {sync.status === "LOBBY" ? (
                <p className="text-lg">
                  <strong className="underline decoration-yellow decoration-4 underline-offset-4">{name}</strong>님, 입장했어요
                </p>
              ) : null}
              <p className={`font-semibold ${sync.status === "COUNTDOWN" ? "text-9xl font-extrabold leading-none short:text-7xl" : "mt-6 text-3xl short:mt-3 short:text-2xl"}`}>
                <StatusLine sync={sync} slug={game.slug} />
              </p>
              {Stage ? <Stage sync={sync} send={send} up={up} error={error} /> : null}
            </>
          ) : (
            <p className="text-ink/60">입장하는 중…</p>
          )}
        </section>
      )}

      <footer className="mt-auto pt-8 text-center text-sm text-ink/50 short:pt-3">
        {sync && !needsName ? (
          <p className="-mx-5 mb-3 flex items-center justify-between gap-3 border-t-2 border-ink px-5 pt-3 text-ink/70">
            {/* A long name is cut short; the button next to it never is. */}
            <span className="flex min-w-0 items-center gap-2">
              <strong className="truncate text-ink">{name}</strong>
              {/* Only between rounds; the server refuses a rename at any other time too. */}
              {sync.status === "LOBBY" || sync.status === "READY" ? (
                <button onClick={() => (setDraft(name), setEditing(true))} className="shrink-0 underline underline-offset-4">
                  이름 바꾸기
                </button>
              ) : null}
            </span>
            <span className="shrink-0 tabular-nums">현재 {sync.playerCount}명 접속</span>
          </p>
        ) : null}
        {!up && nickname && session ? <p className="text-ink/70">연결 확인 중…</p> : null}
        <p className="short:hidden">화면이 멈추면 새로고침해 주세요</p>
      </footer>
    </main>
  );
}
