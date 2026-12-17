// Virtual participants against a running server.
//   node scripts/loadtest.mjs [baseUrl] [bots] [hostPin]
// Checks so far: sessions, auth gates, everyone gets `sync`, host head count matches.
import assert from "node:assert/strict";
import { args, base, PIN, cookieOf, open, session } from "./lib.mjs";

const BOTS = Number(args[1] ?? 300);
const SLUG = "clicker";

const status = (path, cookie) =>
  open(path, cookie).then(
    (ws) => (ws.close(), 101),
    (e) => Number(e.message.replace("HTTP ", "")),
  );

// --- auth gates ---
const guestCookie = await session();
assert.match(guestCookie, /^pid=/, "session issues a pid cookie");
assert.equal(await status(`/ws/${SLUG}`, ""), 401, "no cookie → 401");
assert.equal(await status(`/ws/${SLUG}`, "pid=forged.AAAA"), 401, "forged cookie → 401");
assert.equal(await status(`/ws/${SLUG}?role=host`, guestCookie), 403, "guest cannot take host role");
assert.equal(await status(`/ws/nope`, guestCookie), 404, "unknown game → 404");
const bad = await fetch(`${base}/api/host/login`, { method: "POST", body: JSON.stringify({ pin: "wrong" }) });
assert.equal(bad.status, 401, "wrong PIN → 401");
// Malformed and cross-site logins are refused without counting as PIN failures (5 would lock us out).
for (let i = 0; i < 6; i++) {
  const junk = await fetch(`${base}/api/host/login`, { method: "POST", body: "not json" });
  assert.equal(junk.status, 400, "malformed login → 400");
  const xs = await fetch(`${base}/api/host/login`, { method: "POST", headers: { origin: "https://evil.example" }, body: JSON.stringify({ pin: "wrong" }) });
  assert.equal(xs.status, 403, "cross-site login → 403");
}
const login = await fetch(`${base}/api/host/login`, { method: "POST", body: JSON.stringify({ pin: PIN }) });
assert.equal(login.status, 200, "right PIN → 200");
const hostCookie = `${guestCookie}; ${cookieOf(login)}`;

// --- host + bots ---
let hostCount = -1;
const host = await open(`/ws/${SLUG}?role=host`, hostCookie, (_, m) => {
  if (m.t === "sync" || m.t === "count") hostCount = m.playerCount;
});
host.send(JSON.stringify({ t: "join" }));

const t0 = Date.now();
let synced = 0;
// Open in waves of 50: a local dev server drops connections past the OS listen backlog (macOS: 128).
const bots = [];
for (let i = 0; i < BOTS; i += 50) {
  bots.push(
    ...(await Promise.all(
      Array.from({ length: Math.min(50, BOTS - i) }, async (_, j) => {
        const ws = await open(`/ws/${SLUG}`, await session(), (_, m) => m.t === "sync" && synced++);
        ws.send(JSON.stringify({ t: "join", nickname: `봇${i + j}` }));
        return ws;
      }),
    )),
  );
}
await new Promise((r) => setTimeout(r, 2500)); // count broadcast is throttled to 1/s
assert.equal(synced, BOTS, "every bot received sync");
assert.equal(hostCount, BOTS, "host sees every bot");
console.log(`joined ${BOTS} bots in ${Date.now() - t0 - 2500}ms, host count ${hostCount}`);

// --- same browser twice counts once; leaving lowers the count ---
const dupCookie = await session();
const dup = await Promise.all([0, 1].map(() => open(`/ws/${SLUG}`, dupCookie, () => {})));
dup.forEach((ws) => ws.send(JSON.stringify({ t: "join", nickname: "두탭" })));
await new Promise((r) => setTimeout(r, 2500));
assert.equal(hostCount, BOTS + 1, "two tabs of one browser count once");

bots.slice(0, 10).forEach((ws) => ws.close());
await new Promise((r) => setTimeout(r, 2500));
assert.equal(hostCount, BOTS + 1 - 10, "count drops when people leave");

// --- nickname validation ---
const errs = [];
const v = await open(`/ws/${SLUG}`, await session(), (_, m) => errs.push(m));
v.send(JSON.stringify({ t: "join", nickname: "   " }));
v.send(JSON.stringify({ t: "join", nickname: "가".repeat(6) }));
v.send("not json");
v.send("null");
await new Promise((r) => setTimeout(r, 500));
assert.deepEqual(errs.map((m) => m.code), ["nickname", "nickname", "bad_message", "bad_message"]);

for (const ws of [host, v, ...dup, ...bots]) ws.close();
console.log("all checks passed");
