// Shared by loadtest.mjs and flowtest.mjs.
import WebSocket from "ws";

// Positional args: baseUrl, bots, hostPin. Flags (--x) are skipped.
export const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
export const base = args[0] ?? "http://localhost:8787";
export const PIN = args[2] ?? "dev-pin-123";
const wsBase = base.replace(/^http/, "ws");

/** Call before any script that sends resetAll. Never wipe a live event by accident. */
export function guardWipe() {
  if (/\/\/(localhost|127\.0\.0\.1)[:/]/.test(base + "/") || process.argv.includes("--wipe-remote-room")) return;
  console.error(`Refusing to reset ${base}. Add --wipe-remote-room if that is really what you want.`);
  process.exit(2);
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const cookieOf = (res) => res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
export const session = async () => cookieOf(await fetch(`${base}/api/session`));

export async function hostCookie() {
  const res = await fetch(`${base}/api/host/login`, { method: "POST", body: JSON.stringify({ pin: PIN }) });
  if (!res.ok) throw new Error(`host login failed: ${res.status}`);
  return `${await session()}; ${cookieOf(res)}`;
}

/** Resolves with the socket once it is open. Rejects with "HTTP <status>" when the handshake is refused. */
export function open(path, cookie, onMsg = () => {}) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${wsBase}${path}`, { headers: { cookie, origin: base } });
    ws.on("message", (d) => onMsg(ws, JSON.parse(d)));
    ws.on("open", () => resolve(ws));
    ws.on("unexpected-response", (_, res) => reject(new Error(`HTTP ${res.statusCode}`)));
    ws.on("error", reject);
  });
}

/** A connected client that remembers every message and can wait for one. */
export async function client(path, cookie, joinMsg) {
  const log = [];
  const waiters = [];
  const ws = await open(path, cookie, (_, m) => {
    log.push(m);
    for (const w of [...waiters]) if (w.test(m)) (waiters.splice(waiters.indexOf(w), 1), w.resolve(m));
  });
  // A dropped connection (e.g. the dev server reloading) fails whoever is waiting, instead of hanging the script.
  ws.on("close", (code) => waiters.splice(0).forEach((w) => w.reject(new Error(`socket closed (${code}) while waiting for ${w.test}`))));
  const send = (m) => ws.send(JSON.stringify(m));
  /** Next message matching `test` (already-received ones do not count). */
  const next = (test, ms = 5000) =>
    new Promise((resolve, reject) => {
      const w = { test, resolve, reject };
      waiters.push(w);
      setTimeout(() => reject(new Error(`timeout waiting for ${test}`)), ms).unref();
    });
  if (joinMsg) {
    const synced = next((m) => m.t === "sync");
    send(joinMsg);
    await synced;
  }
  return { ws, log, send, next, last: () => log.findLast((m) => m.t === "sync") };
}
