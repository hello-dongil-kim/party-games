// "실시간 로또" end to end against a running server: tickets, secrecy, the six-step reveal, winners.
//   node scripts/lottotest.mjs [baseUrl] [_] [hostPin]
import assert from "node:assert/strict";
import { client, guardWipe, hostCookie, session, sleep } from "./lib.mjs";

guardWipe();
const SLUG = "lotto";
const isSync = (status) => (m) => m.t === "sync" && m.status === status;
const isErr = (code) => (m) => m.t === "error" && m.code === code;

const hc = await hostCookie();
let host = await client(`/ws/${SLUG}?role=host`, hc, { t: "join" });
const cmd = (m) => host.send({ round: host.last().round, ...m });
const closed = new Promise((r) => host.ws.once("close", r));
host.send({ t: "resetAll", confirm: "RESET" });
await closed;
host = await client(`/ws/${SLUG}?role=host`, hc, { t: "join" });

// 9 players whose tickets together cover 1..45 except nothing: tickets i → 5i+1 .. 5i+5 plus one shared number.
const cookies = await Promise.all(Array.from({ length: 9 }, () => session()));
const players = await Promise.all(cookies.map((c, i) => client(`/ws/${SLUG}`, c, { t: "join", nickname: `p${i}` })));
const spy = await client(`/ws/${SLUG}`, await session(), { t: "join", nickname: "스파이" });
const ticket = (i) => [...Array.from({ length: 5 }, (_, k) => 5 * i + k + 1), i === 8 ? 1 : 45].sort((a, b) => a - b);
const submit = async (p, numbers) => {
  const done = p.next((m) => m.t === "error" || (m.t === "sync" && m.me?.entry != null));
  p.send({ t: "picks", round: p.last().round, numbers });
  return done;
};

assert.equal((await submit(players[0], ticket(0))).code, "bad_state", "no tickets before the round starts");
let p = host.next(isSync("READY"));
cmd({ t: "configure", config: { count: 2, seconds: 60 } });
assert.deepEqual((await p).config, { count: 2, seconds: 60 });
p = spy.next(isSync("PLAYING"), 6000);
cmd({ t: "start" });
await p;

for (const bad of [[1, 2, 3, 4, 5], [1, 1, 2, 3, 4, 5], [0, 1, 2, 3, 4, 5], [1, 2, 3, 4, 5, 46], "x", null]) {
  assert.equal((await submit(players[0], bad)).code, "bad_pick", `ticket ${JSON.stringify(bad)} refused`);
}
for (let i = 0; i < 9; i++) assert.ok((await submit(players[i], ticket(i))).me.entry > 0);
assert.equal((await submit(players[0], ticket(3))).code, "already", "second ticket is refused");
p = host.next(isErr("forbidden"));
host.send({ t: "picks", round: host.last().round, numbers: ticket(0) }); // hosts do not play
await p;
await sleep(1200);
assert.equal(host.log.findLast((m) => m.t === "count").submitted, 9);
assert.equal(spy.log.filter((m) => m.stage || (m.me && m.me.entry !== null)).length, 0, "nothing leaves the server before the deadline");

p = spy.next(isSync("REVEAL"));
cmd({ t: "end" });
let s = await p;
assert.deepEqual(s.stage, { drawn: [], tally: [9, 0, 0, 0, 0, 0, 0], winners: [], pool: [], at: 0, total: 2, done: false });
assert.equal((await submit(spy, ticket(0))).code, "bad_state", "late ticket is refused");

// Two presses on the same step advance once.
p = host.next(isErr("bad_state"));
const first = spy.next((m) => m.t === "sync");
cmd({ t: "revealNext", index: 0 });
cmd({ t: "revealNext", index: 0 });
s = await first;
await p;
await sleep(200);
assert.equal(spy.last().stage.drawn.length, 1, "double press shows one number");
for (let i = 1; i < 6; i++) {
  assert.deepEqual([s.status, s.stage.done, s.stage.winners], ["REVEAL", false, []], "winners hidden until the last number");
  assert.equal(s.stage.tally.reduce((a, b) => a + b), 9, "everyone is in the tally");
  p = spy.next((m) => m.t === "sync");
  cmd({ t: "revealNext", index: i });
  s = await p;
}
assert.deepEqual([s.status, s.stage.done, s.stage.drawn.length, s.stage.winners.length], ["RESULT", true, 6, 2]);
assert.equal(new Set(s.stage.drawn).size, 6);
await sleep(300);

// The published hits must match what each ticket really scored, and the two winners must be the best two.
const hitsOf = (i) => ticket(i).filter((n) => s.stage.drawn.includes(n)).length;
const allHits = players.map((_, i) => hitsOf(i)).sort((a, b) => b - a);
assert.deepEqual(s.stage.winners.map((w) => w.hits), allHits.slice(0, 2));
for (const w of s.stage.winners) assert.equal(hitsOf(Number(w.nickname.slice(1))), w.hits);
const won = players.filter((x) => x.last().me.won).map((x) => x.last().me.nickname).sort();
assert.deepEqual(won, s.stage.winners.map((w) => w.nickname).sort(), "exactly the winners' phones say so");

const frozen = JSON.stringify(s.stage);
host.ws.close();
host = await client(`/ws/${SLUG}?role=host`, hc, { t: "join" });
assert.equal(JSON.stringify(host.last().stage), frozen, "re-opening the host screen shows the same result");

// Replay, nobody submits → straight to an empty result.
p = spy.next(isSync("READY"));
const hostReady = host.next(isSync("READY")); // the next command must carry round 2, so the host has to have seen it
const before = host.last().round;
cmd({ t: "replay" });
assert.deepEqual([(await p).round - before, spy.last().stage], [1, null]);
await hostReady;
p = spy.next(isSync("PLAYING"), 6000);
cmd({ t: "start" });
await p;
p = spy.next(isSync("RESULT"));
cmd({ t: "end" });
s = await p;
assert.deepEqual(s.stage, { drawn: [], tally: [], winners: [], pool: [], at: 0, total: 0, done: true });

for (const c of [host, spy, ...players]) c.ws.close();
console.log("lotto checks passed");
