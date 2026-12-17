// "10초 광클" end to end against a running server: cap, monotonic totals, grace, lucky ranks, ties, then 300 bots.
//   node scripts/clickertest.mjs [baseUrl] [bots] [hostPin]      (~35s)
import assert from "node:assert/strict";
import { args, client, guardWipe, hostCookie, session, sleep } from "./lib.mjs";

guardWipe();
const SLUG = "clicker";
const BOTS = Number(args[1] ?? 300);
const isSync = (status) => (m) => m.t === "sync" && m.status === status;
const isErr = (code) => (m) => m.t === "error" && m.code === code;

const hc = await hostCookie();
let host = await client(`/ws/${SLUG}?role=host`, hc, { t: "join" });
const cmd = (m) => host.send({ round: host.last().round, ...m });
const closed = new Promise((r) => host.ws.once("close", r));
host.send({ t: "resetAll", confirm: "RESET" });
await closed;
host = await client(`/ws/${SLUG}?role=host`, hc, { t: "join" });

const names = ["정직", "치터", "되감기", "동점1", "동점2", "구경"];
const cookies = await Promise.all(names.map(() => session()));
const players = await Promise.all(names.map((n, i) => client(`/ws/${SLUG}`, cookies[i], { t: "join", nickname: n })));
const by = Object.fromEntries(names.map((n, i) => [n, players[i]]));
const clicks = (p, total, round = p.last().round) => p.send({ t: "clicks", round, total });
const refused = async (p, total, code) => {
  const e = p.next((m) => m.t === "error");
  clicks(p, total);
  assert.equal((await e).code, code);
};
/** What the server has credited so far, as a phone that reconnects would be told. */
const creditedTo = async (name) => {
  const c = await client(`/ws/${SLUG}`, cookies[names.indexOf(name)], { t: "join", nickname: name });
  c.ws.close();
  return c.last().me.entry;
};

// ── Round 1: lucky ranks 1, 3 and 99 ──────────────────────────────────────
let p = by.구경.next(isSync("READY"));
cmd({ t: "configure", config: { ranks: [3, 99, 1, 3, 0, "x"] } });
assert.deepEqual((await p).config, { ranks: [1, 3, 99] }, "lucky ranks are cleaned, sorted and shown to everyone before the start");
await refused(by.정직, 5, "bad_state"); // not started
const playing = by.구경.next(isSync("PLAYING"), 6000);
const result = by.구경.next(isSync("RESULT"), 20000);
cmd({ t: "start" });
p = host.next(isErr("bad_state"));
cmd({ t: "configure", config: { ranks: [2] } }); // locked once started
await p;
const started = await playing;
const offset = started.serverNow - Date.now();
const at = (ms) => sleep(started.startAt + ms - (Date.now() + offset));

await at(1000);
clicks(by.치터, 5000);
for (const bad of [-1, 1.5, "9", null]) await refused(by.정직, bad, "bad_pick");
p = host.next(isErr("forbidden"));
host.send({ t: "clicks", round: host.last().round, total: 9 }); // hosts do not play
await p;
p = by.정직.next(isErr("bad_state"));
clicks(by.정직, 9, 99); // wrong round
await p;
const cheat = await creditedTo("치터");
assert.ok(cheat >= 20 && cheat <= 26, `5000 clicks in the first second are cut to 20/s (credited ${cheat})`);
await at(3000);
clicks(by.정직, 30);
await at(4000);
clicks(by.되감기, 50);
await at(5000);
clicks(by.동점1, 40);
clicks(by.동점2, 40);
clicks(by.되감기, 30); // a total never goes down
await at(6000);
clicks(by.정직, 60);
assert.equal(await creditedTo("되감기"), 50);
// Mid-round, not near the bell: over a real network the handshake alone can take most of a second.
const host2 = await client(`/ws/${SLUG}?role=host`, hc, { t: "join" });
assert.equal((await host2.next((m) => m.t === "live", 2000)).top[0].nickname, "정직", "a host screen opened mid-round gets the board without waiting for a tap");
host2.ws.close();
await at(9500);
clicks(by.정직, 90);
const lives = host.log.filter((m) => m.t === "live");
assert.ok(lives.length >= 5 && lives.length <= 20, `host gets the live board about twice a second (${lives.length} so far)`);
assert.deepEqual(lives.at(-1).top.slice(0, 2).map((x) => x.nickname), ["정직", "되감기"]);
assert.ok(players.every((c) => c.log.every((m) => m.t !== "live" && !(m.t === "sync" && m.board))), "guests get no scores while the round runs");
p = host.next(isErr("bad_state"));
cmd({ t: "end" }); // the clicker cannot be closed early
await p;
await at(10100);
clicks(by.정직, 100); // the last batch, a moment after the bell: still counted
const late = await client(`/ws/${SLUG}`, await session(), { t: "join", nickname: "지각" }); // walked in after the bell
await refused(late, 80, "bad_state"); // and their taps do not count, even inside the grace period
let r = await result;
assert.ok(r.serverNow - started.endAt >= 500 && r.serverNow - started.endAt < 1000, "round closes 500ms after the bell");
await refused(by.정직, 150, "bad_state"); // too late

assert.deepEqual(r.board.top.map((x) => [x.rank, x.value]), [[1, 100], [2, 50], [3, 40], [4, 40], [5, cheat], [6, 0]], "most clicks first; the idle guest is ranked with 0");
assert.deepEqual([r.board.top[0].nickname, r.board.top[1].nickname, r.board.top[5].nickname], ["정직", "되감기", "구경"]);
assert.deepEqual(r.board.winners.map((x) => x.rank), [1, 3], "ranks 1 and 3 win; nobody is 99th");
const third = r.board.winners[1].nickname;
assert.ok(["동점1", "동점2"].includes(third), "the tie for 3rd goes to one of the two, by the server's draw");
assert.deepEqual([late.last().me.rank, r.board.total], [null, 6], "someone who joins after the bell is not ranked");
late.ws.close();
await sleep(300);
for (const n of names) assert.equal(by[n].last().me.won, n === "정직" || n === third, `${n} won?`);
assert.deepEqual([by.구경.last().me.rank, by.구경.last().me.entry], [6, 0]);
const frozen = JSON.stringify(r.board);
host.ws.close();
host = await client(`/ws/${SLUG}?role=host`, hc, { t: "join" });
assert.equal(JSON.stringify(host.last().board), frozen, "re-opening the host screen shows the same order: the tie is drawn once");
for (const c of players) c.ws.close();

if (process.argv.includes("--restart")) {
  // Restart the server mid-round: the totals in memory are gone, so the round must be thrown away, not judged.
  p = host.next(isSync("READY"));
  cmd({ t: "replay" });
  const cfg = (await p).config;
  const g = await client(`/ws/${SLUG}`, cookies[0], { t: "join", nickname: "정직" });
  p = g.next(isSync("PLAYING"), 6000);
  cmd({ t: "start" });
  const round = (await p).round;
  clicks(g, 10);
  const gone = new Promise((res) => g.ws.once("close", res));
  console.log("RESTART THE SERVER NOW");
  await Promise.race([gone, sleep(8000).then(() => assert.fail("server was not restarted"))]);
  let back;
  for (let i = 0; !back; i++) {
    back = await client(`/ws/${SLUG}`, cookies[0], { t: "join", nickname: "정직" }).catch((e) => (i > 60 ? Promise.reject(e) : sleep(250)));
  }
  const s = back.last();
  assert.deepEqual([s.status, s.round, s.config, s.me.entry], ["READY", round + 1, cfg, null], "interrupted clicker round is void; the next one is ready with the same lucky ranks");
  console.log("clicker restart check passed");
  process.exit(0);
}

// ── Round 2: BOTS phones tapping 12 times a second for the whole round ────
p = host.next(isSync("LOBBY"));
cmd({ t: "toLobby" });
await p;
const botCookies = [];
const bots = [];
for (let i = 0; i < BOTS; i += 50) {
  const n = Math.min(50, BOTS - i);
  const cs = await Promise.all(Array.from({ length: n }, () => session()));
  botCookies.push(...cs);
  bots.push(...(await Promise.all(cs.map((c, j) => client(`/ws/${SLUG}`, c, { t: "join", nickname: `봇${i + j}` })))));
}
p = host.next(isSync("READY"));
cmd({ t: "configure", config: { ranks: [1, 150] } });
await p;
const go = bots[0].next(isSync("PLAYING"), 6000);
const done = bots[0].next(isSync("RESULT"), 20000);
cmd({ t: "start" });
const s2 = await go;
const off2 = s2.serverNow - Date.now();
// Bot i taps a little faster than bot i-1, so the final order is known: 3 per batch plus i/BOTS extra per second.
const finalOf = (i) => 120 + Math.floor((i * 60) / BOTS);
let sent = 0;
const timer = setInterval(() => {
  const frac = Math.min(1, (Date.now() + off2 - s2.startAt) / 10000);
  for (let i = 0; i < bots.length; i++) (clicks(bots[i], Math.floor(finalOf(i) * frac), s2.round), sent++);
  if (frac === 1) clearInterval(timer);
}, 250);
r = await done;
clearInterval(timer);
const closeLag = r.serverNow - s2.endAt;
assert.equal(r.board.total, BOTS, "every bot is ranked");
assert.equal(r.board.top[0].value, finalOf(BOTS - 1), "the fastest bot's last batch was counted in full");
assert.deepEqual(r.board.winners.map((x) => x.rank), [1, 150].filter((k) => k <= BOTS));
await sleep(500);
const wrong = bots.filter((b, i) => b.last().me.entry !== finalOf(i)).length;
assert.equal(wrong, 0, "every bot's final total arrived and was credited exactly");
assert.equal(bots.filter((b) => b.last().me.won).length, r.board.winners.length);
console.log(`${BOTS} bots, ${sent} click messages, round closed ${closeLag}ms after the bell`);
assert.ok(closeLag < 1500, "and the result was out within 1.5s");

for (const c of [host, ...bots]) c.ws.close();
console.log("clicker game checks passed");
