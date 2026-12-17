import { useEffect, useRef, useState } from "react";

/** Server time, re-rendered every 100ms. `offset` = serverNow - Date.now() at the last sync. */
export function useServerNow(offset: number) {
  const [, force] = useState(0);
  useEffect(() => {
    const id = setInterval(() => force((n) => n + 1), 100);
    return () => clearInterval(id);
  }, []);
  return Date.now() + offset;
}
import type { ClientMsg, Role, ServerMsg } from "../../../src/protocol";

export type Sync = Extract<ServerMsg, { t: "sync" }> & { offset: number };
export type Live = Extract<ServerMsg, { t: "live" }>;

/** WebSocket that reconnects with backoff (0.5s → 5s) and when the screen wakes up. */
function connect(slug: string, role: Role, onOpen: () => void, onMsg: (m: ServerMsg) => void, onUp: (up: boolean) => void) {
  let ws: WebSocket | undefined;
  let delay = 500;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let probe: ReturnType<typeof setTimeout> | undefined;
  let closed = false;

  const open = () => {
    clearTimeout(timer);
    clearTimeout(probe);
    const sock = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws/${slug}?role=${role}`);
    ws = sock;
    // A handshake that hangs (dead Wi-Fi) never fires onclose by itself; give up after 8s so the retry loop runs.
    setTimeout(() => sock.readyState === WebSocket.CONNECTING && sock.close(), 8000);
    // Every handler ignores sockets that have been replaced, so an old socket closing late cannot trigger another reconnect.
    sock.onopen = () => {
      if (sock !== ws) return;
      delay = 500;
      onUp(true);
      onOpen();
    };
    sock.onmessage = (e) => {
      if (sock !== ws) return;
      clearTimeout(probe);
      if (e.data === "pong") return;
      onMsg(JSON.parse(e.data));
    };
    sock.onclose = () => {
      if (sock !== ws || closed) return;
      onUp(false);
      timer = setTimeout(open, delay);
      delay = Math.min(delay * 2, 5000);
    };
  };
  const onVisible = () => {
    if (document.visibilityState !== "visible" || closed) return;
    if (ws?.readyState === WebSocket.CONNECTING) return;
    if (ws?.readyState !== WebSocket.OPEN) return open();
    // After a screen lock or network switch the phone may still think a dead link is open.
    // Ask for a fresh sync; if nothing comes back, replace the socket.
    expectReply(onOpen);
  };
  const expectReply = (ask: () => void) => {
    ask();
    clearTimeout(probe);
    probe = setTimeout(() => {
      const stale = ws;
      onUp(false);
      open();
      stale?.close();
    }, 3000);
  };
  // Venue Wi-Fi can drop a link without telling the browser: check every 15s while the screen is on.
  const beat = setInterval(() => {
    if (document.visibilityState === "visible" && ws?.readyState === WebSocket.OPEN) expectReply(() => ws!.send("ping"));
  }, 15000);
  document.addEventListener("visibilitychange", onVisible);
  open();

  return {
    send: (m: ClientMsg) => {
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m));
    },
    close: () => {
      closed = true;
      clearTimeout(timer);
      clearTimeout(probe);
      clearInterval(beat);
      document.removeEventListener("visibilitychange", onVisible);
      ws?.close();
    },
  };
}

/** Asks the server for a participant cookie; tells us whether this browser is logged in as host. */
export function useSession() {
  const [session, setSession] = useState<{ host: boolean }>();
  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // A failed request (network blip, server error) is retried until it works.
    const load = () =>
      fetch("/api/session")
        .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
        .then((s) => !stop && setSession(s))
        .catch(() => {
          if (!stop) timer = setTimeout(load, 2000);
        });
    load();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, []);
  return [session, setSession] as const;
}

/** Live room state. Pass `enabled = false` until the session (and nickname) are ready. */
export function useRoom(slug: string, role: Role, nickname: string | undefined, enabled: boolean) {
  const [up, setUp] = useState(false);
  const [sync, setSync] = useState<Sync>();
  const [error, setError] = useState<string>();
  const [live, setLive] = useState<Live>();
  const conn = useRef<ReturnType<typeof connect>>(undefined);

  useEffect(() => {
    if (!enabled) return;
    const c = connect(
      slug,
      role,
      () => c.send({ t: "join", nickname }),
      (m) => {
        if (m.t === "sync") {
          setSync({ ...m, offset: m.serverNow - Date.now() });
          // A guest the server has not let in keeps its error: a broadcast must not open the game screen for them.
          if (m.me || role !== "guest") setError(undefined);
          if (m.status !== "PLAYING") setLive(undefined);
        }
        else if (m.t === "live") setLive(m);
        else if (m.t === "count") setSync((s) => s && { ...s, playerCount: m.playerCount, submitted: m.submitted });
        else if (m.t === "recorded") setSync((s) => (s && s.round === m.round && s.me ? { ...s, me: { ...s.me, entry: -1 } } : s));
        else if (m.t === "error") setError(m.code);
      },
      setUp,
    );
    conn.current = c;
    return c.close;
  }, [slug, role, nickname, enabled]);

  return { up, sync, error, live, send: (m: ClientMsg) => conn.current?.send(m) };
}
