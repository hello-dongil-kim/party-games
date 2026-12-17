import { games } from "../web/src/games/registry";
import type { Env } from "./room";
export { GameRoom } from "./room";

const enc = new TextEncoder();
const HOUR = 3600;

const b64url = (buf: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64url = (s: string) =>
  Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

const hmacKey = (secret: string) =>
  crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);

async function sign(secret: string, value: string) {
  return `${value}.${b64url(await crypto.subtle.sign("HMAC", await hmacKey(secret), enc.encode(value)))}`;
}

/** Returns the signed value, or null when the cookie is missing or forged. */
async function verify(secret: string, cookie: string | undefined) {
  const i = cookie?.lastIndexOf(".") ?? -1;
  if (!cookie || i < 1) return null;
  const value = cookie.slice(0, i);
  try {
    const ok = await crypto.subtle.verify("HMAC", await hmacKey(secret), unb64url(cookie.slice(i + 1)), enc.encode(value));
    return ok ? value : null;
  } catch {
    return null; // not base64
  }
}

function cookies(req: Request): Record<string, string> {
  return Object.fromEntries(
    (req.headers.get("cookie") ?? "").split(/;\s*/).filter(Boolean).map((c) => {
      const i = c.indexOf("=");
      return [c.slice(0, i), c.slice(i + 1)];
    }),
  );
}

const setCookie = (name: string, value: string, maxAge: number) =>
  `${name}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;

const json = (body: unknown, init: ResponseInit = {}) => {
  const headers = new Headers(init.headers);
  headers.set("content-type", "application/json");
  headers.set("cache-control", "no-store");
  return new Response(JSON.stringify(body), { ...init, headers });
};

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    // No default PIN: refuse to run half-configured.
    if (!env.COOKIE_SECRET || !env.HOST_PIN || env.HOST_PIN.length < 6) {
      return new Response("server not configured", { status: 500 });
    }
    const url = new URL(req.url);
    const c = cookies(req);
    const pid = await verify(env.COOKIE_SECRET, c.pid);
    const hostExp = await verify(env.COOKIE_SECRET, c.host);
    const isHost = hostExp !== null && Number(hostExp) > Date.now();
    // Browsers send Origin on WebSocket handshakes and cross-site POSTs. Scripts without one are not a CSRF risk.
    const origin = req.headers.get("origin");
    const crossSite = origin !== null && origin !== url.origin;

    if (url.pathname === "/api/session") {
      const headers = new Headers();
      if (!pid) headers.set("set-cookie", setCookie("pid", await sign(env.COOKIE_SECRET, crypto.randomUUID()), 7 * 24 * HOUR));
      return json({ host: isHost }, { headers });
    }

    if (url.pathname === "/api/host/login" && req.method === "POST") {
      // Refuse before counting a failure, so another site cannot lock the host out.
      if (crossSite) return json({ error: "bad_origin" }, { status: 403 });
      const body = (await req.json().catch(() => null)) as { pin?: unknown } | null;
      if (typeof body?.pin !== "string") return json({ error: "bad_request" }, { status: 400 });
      const ip = req.headers.get("cf-connecting-ip") ?? "local";
      const auth = env.ROOM.get(env.ROOM.idFromName("_auth"));
      const outcome = await auth.loginAttempt(ip, body.pin === env.HOST_PIN);
      if (outcome === "locked") return json({ error: "locked" }, { status: 429 });
      if (outcome === "bad") return json({ error: "bad_pin" }, { status: 401 });
      const exp = String(Date.now() + 12 * HOUR * 1000);
      return json({ host: true }, { headers: { "set-cookie": setCookie("host", await sign(env.COOKIE_SECRET, exp), 12 * HOUR) } });
    }

    const ws = url.pathname.match(/^\/ws\/([a-z0-9-]+)$/);
    if (ws) {
      if (!games.some((g) => g.slug === ws[1] && g.realtime)) return new Response("unknown game", { status: 404 });
      if (req.headers.get("upgrade") !== "websocket") return new Response("expected websocket", { status: 426 });
      if (crossSite) return new Response("bad origin", { status: 403 });
      if (!pid) return new Response("no session", { status: 401 });
      const wantsHost = url.searchParams.get("role") === "host";
      if (wantsHost && !isHost) return new Response("host login required", { status: 403 });
      const headers = new Headers(req.headers);
      headers.set("x-pid", pid); // overwrites anything the client sent
      headers.set("x-role", wantsHost ? "host" : "guest");
      headers.set("x-slug", ws[1]);
      return env.ROOM.get(env.ROOM.idFromName(ws[1])).fetch(new Request(req, { headers }));
    }

    return new Response("not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
