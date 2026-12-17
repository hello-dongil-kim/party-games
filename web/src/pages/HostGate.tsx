import { useState, type FormEvent, type ReactNode } from "react";
import { useSession } from "../lib/socket";

/** Everything under /host sits behind this: one PIN login, kept in a cookie for all games. */
export function HostGate({ children }: { children: ReactNode }) {
  const [session, setSession] = useSession();
  const [pin, setPin] = useState("");
  const [loginError, setLoginError] = useState("");

  const login = async (e: FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/host/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ pin }),
    }).catch(() => null);
    if (res?.ok) return setSession({ host: true });
    setLoginError(res?.status === 429 ? "여러 번 틀렸습니다. 1분 뒤 다시 시도하세요." : res?.status === 401 ? "PIN이 맞지 않습니다." : "연결에 문제가 있습니다. 잠시 뒤 다시 시도하세요.");
  };

  if (!session) return <p className="p-16 text-xl text-ink/60">연결 중…</p>;
  if (session.host) return children;
  return (
    <main className="mx-auto max-w-sm px-5 py-16">
      <h1 className="text-2xl font-bold">진행자 로그인</h1>
      <form onSubmit={login} className="mt-6">
        <label htmlFor="pin" className="block text-sm text-ink/70">PIN</label>
        <input id="pin" type="password" value={pin} onChange={(e) => setPin(e.target.value)} autoFocus className="field mt-2 w-full" />
        {loginError ? <p role="alert" className="mt-2 text-sm font-semibold">{loginError}</p> : null}
        <button className="btn btn-main mt-6 w-full">확인</button>
      </form>
    </main>
  );
}
