// "숫자 찾기" end to end against a running server: picks, secrecy, judging, reveal, replay.
//   node scripts/numbertest.mjs [baseUrl] [_] [hostPin]
import assert from "node:assert/strict";
import { client, guardWipe, hostCookie, session, sleep } from "./lib.mjs";

guardWipe();
const SLUG = "number";
const isSync = (status) => (m) => m.t === "sync" && m.status === status;
const isErr = (code) => (m) => m.t === "error" && m.code === code;

const hc = await hostCookie();
let host = await client(`/ws/${SLUG}?role=host`, hc, { t: "join" });
const cmd = (m) => host.send({ round: host.last().round, ...m });
const closed = new Promise((r) => host.ws.once("close", r));
host.send({ t: "resetAll", confirm: "RESET" });
await closed;
host = await client(`/ws/${SLUG}?role=host`, hc, { t: "join" });

// 12 players. A "spy" joins but never picks: it must learn nothing until numbers are revealed on stage.
const names = ["가", "나", "다", "라", "마", "바", "사", "아", "자", "차", "카", "타"];
const cookies = await Promise.all(names.map(() => session()));
const players = await Promise.all(names.map((n, i) => client(`/ws/${SLUG}`, cookies[i], { t: "join", nickname: n })));
const spy = await client(`/ws/${SLUG}`, await session(), { t: "join", nickname: "스파이" });
const pick = async (p, number) => {
  // The answer to a pick is an error or a sync that carries my entry; other syncs (state changes) may arrive in between.
  const done = p.next((m) => m.t === "error" || (m.t === "sync" && m.me?.entry != null));
  p.send({ t: "pick", round: p.last().round, number });
  return done;
};
/** Runs a round to PLAYING with the given picks (index → number), then the host closes it. */
async function playRound(picks) {
  let p = host.next(isSync("READY"));
  cmd({ t: "configure", config: { max: 10, seconds: 60 } });
  assert.deepEqual((await p).config, { max: 10, seconds: 60 });
  p = spy.next(isSync("PLAYING"), 6000);
  cmd({ t: "start" });
  await p;
  for (const [i, n] of picks) assert.equal((await pick(players[i], n)).me.entry, n);
}
const end = async () => {
  const p = spy.next((m) => m.t === "sync" && (m.status === "REVEAL" || m.status === "RESULT"));
  cmd({ t: "end" });
  return p;
};
const revealNext = async () => {
  const p = spy.next((m) => m.t === "sync");
  cmd({ t: "revealNext", index: spy.last().reveal.shown.length });
  return p;
};

// ── Round 1: 1×3, 2×2, 3×0, 4×1 (winner), 5×1, 9×2 ─────────────────────────
assert.equal((await pick(players[0], 1)).code, "bad_state", "no picks before the round starts");
await playRound([[0, 1], [1, 1], [2, 1], [3, 2], [4, 2], [5, 4], [6, 5], [7, 9], [8, 9]]);
assert.equal((await pick(players[0], 7)).code, "already", "second pick is refused");
assert.equal(players[0].last().me.entry, 1, "and the first pick stands");
for (const bad of [0, 11, 2.5, "3", null]) assert.equal((await pick(players[9], bad)).code, "bad_pick", `pick ${bad} refused`);
let p = players[9].next(isErr("bad_state"));
players[9].send({ t: "pick", round: 99, number: 3 }); // wrong round
await p;
p = host.next(isErr("forbidden"));
host.send({ t: "pick", round: host.last().round, number: 3 }); // hosts do not play
await p;
await sleep(1200); // let the throttled count go out
assert.equal(host.log.findLast((m) => m.t === "count").submitted, 9, "host sees how many submitted");
const leak = spy.log.filter((m) => m.reveal || (m.me && m.me.entry !== null));
assert.equal(leak.length, 0, "nothing about other people's picks leaves the server before the deadline");
assert.ok(!JSON.stringify(spy.log).includes('"names"'), "no names either");

let s = await end();
assert.deepEqual([s.status, s.reveal.shown.length, s.reveal.winner], ["REVEAL", 0, null]);
assert.deepEqual(s.reveal, { max: 10, shown: [], done: false, how: null, winner: null }, "nothing hints at where the count-up will stop");
assert.equal((await pick(players[9], 3)).code, "bad_state", "late pick after the deadline is refused");
p = players[0].next(isErr("forbidden"));
players[0].send({ t: "revealNext", round: s.round }); // guests cannot drive the reveal
await p;

// Two presses on the same step (auto-play + button, or two host tabs) advance once.
p = host.next(isErr("bad_state"));
const first = spy.next((m) => m.t === "sync");
cmd({ t: "revealNext", index: 0 });
cmd({ t: "revealNext", index: 0 });
s = await first;
await p;
await sleep(200);
assert.equal(spy.last().reveal.shown.length, 1, "double press shows one number, not two");
assert.deepEqual(s.reveal.shown.at(-1), { number: 1, count: 3, names: ["가", "나", "다"] });
s = await revealNext();
s = await revealNext();
assert.deepEqual(s.reveal.shown.at(-1), { number: 3, count: 0, names: [] });
assert.deepEqual([s.status, s.reveal.done, s.reveal.winner], ["REVEAL", false, null], "winner hidden until the last step");
assert.ok(!JSON.stringify(spy.log).includes("바"), "winner's name has not been sent to anyone yet");

// A phone that reconnects mid-reveal sees exactly what is on stage.
const again = await client(`/ws/${SLUG}`, cookies[5], { t: "join", nickname: "바" });
assert.deepEqual([again.last().reveal.shown.length, again.last().me.entry, again.last().me.won], [3, 4, false]);

s = await revealNext();
assert.deepEqual([s.status, s.reveal.done, s.reveal.how, s.reveal.winner], ["RESULT", true, "unique", { nickname: "바", number: 4 }]);
await sleep(300);
assert.equal(players[5].last().me.won, true, "the winner's own phone says so");
assert.equal(players.filter((x) => x.last().me.won).length, 1, "and nobody else's does");
p = host.next(isErr("bad_state"));
cmd({ t: "revealNext", index: 4 });
await p;
again.ws.close();

// ── Round 2 (replay): everyone collides → full count-up, then a draw ───────
let before = host.last().round;
p = spy.next(isSync("READY"));
cmd({ t: "replay" });
assert.deepEqual([(await p).round - before, spy.last().reveal], [1, null], "replay opens a clean round 2");
await sleep(300); // the spy's sync arrived; give the others' a moment
assert.equal(players[5].last().me.won, false, "old win is gone");
await playRound([[0, 3], [1, 3], [2, 8], [3, 8]]);
s = await end();
for (let i = 0; i < 10; i++) s = await revealNext();
assert.deepEqual([s.status, s.reveal.shown.length, s.reveal.winner], ["REVEAL", 10, null]);
s = await revealNext();
assert.deepEqual([s.status, s.reveal.how], ["RESULT", "draw"]);
assert.ok(["가", "나", "다", "라"].includes(s.reveal.winner.nickname), "drawn winner is one of the submitters");
const frozen = JSON.stringify(s.reveal);
host.ws.close();
host = await client(`/ws/${SLUG}?role=host`, hc, { t: "join" });
assert.equal(JSON.stringify(host.last().reveal), frozen, "re-opening the host screen shows the same winner");

// ── Round 3: nobody submits ───────────────────────────────────────────────
p = spy.next(isSync("READY"));
cmd({ t: "replay" });
await p;
await playRound([]);
s = await end();
assert.deepEqual([s.status, s.reveal.done, s.reveal.how, s.reveal.winner], ["RESULT", true, "none", null]);

for (const c of [host, spy, ...players]) c.ws.close();
console.log("number game checks passed");
