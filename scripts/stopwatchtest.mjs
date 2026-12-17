// "딱 10초" end to end against a running server: server-side timing, secrecy, ranking, replay. Takes ~25s.
//   node scripts/stopwatchtest.mjs [baseUrl] [_] [hostPin]
import assert from "node:assert/strict";
import { client, guardWipe, hostCookie, session, sleep } from "./lib.mjs";

guardWipe();
const SLUG = "stopwatch";
const isSync = (status) => (m) => m.t === "sync" && m.status === status;
const isErr = (code) => (m) => m.t === "error" && m.code === code;

const hc = await hostCookie();
let host = await client(`/ws/${SLUG}?role=host`, hc, { t: "join" });
const cmd = (m) => host.send({ round: host.last().round, ...m });
const closed = new Promise((r) => host.ws.once("close", r));
host.send({ t: "resetAll", confirm: "RESET" });
await closed;
host = await client(`/ws/${SLUG}?role=host`, hc, { t: "join" });

// Each player stops this many ms after the start. "안누름" never stops. Expected order: 근접, 조금일찍, 일찍, 늦게.
const plan = { 일찍: 9000, 조금일찍: 9880, 근접: 10040, 늦게: 11300, 안누름: null };
const names = Object.keys(plan);
const cookies = await Promise.all(names.map(() => session()));
const players = await Promise.all(names.map((n, i) => client(`/ws/${SLUG}`, cookies[i], { t: "join", nickname: n })));
const by = Object.fromEntries(names.map((n, i) => [n, players[i]]));
const stop = async (p) => {
  const done = p.next((m) => m.t === "error" || m.t === "recorded");
  p.send({ t: "stop", round: p.last().round });
  return done;
};

// ── Round 1: let the 15s run out on its own ───────────────────────────────
let p = host.next(isSync("READY"));
cmd({ t: "configure" });
await p;
assert.equal((await stop(by.일찍)).code, "bad_state", "no stop before the round starts");
const playing = Promise.all(players.map((x) => x.next(isSync("PLAYING"), 6000)));
const result = by.안누름.next(isSync("RESULT"), 25000);
cmd({ t: "start" });
assert.equal((await stop(by.일찍)).code, "bad_state", "nor during the countdown");
const started = (await playing)[0];
// Aim at the server's start time, using the clock offset each phone would measure.
const offset = started.serverNow - Date.now();
const answers = names.filter((n) => plan[n]).map(async (n) => {
  await sleep(started.startAt + plan[n] - (Date.now() + offset));
  return [n, await stop(by[n])];
});
for (const [n, a] of await Promise.all(answers)) assert.deepEqual(a, { t: "recorded", round: started.round }, `${n}: acknowledged with nothing that reveals the time, not even a clock`);
const peek = await client(`/ws/${SLUG}`, cookies[0], { t: "join", nickname: "일찍" });
assert.equal(peek.last().me.entry, -1, "reconnecting mid-round shows 'recorded', not the time");
peek.ws.close();
p = host.next(isErr("bad_state"));
cmd({ t: "end" }); // the stopwatch cannot be closed early
await p;
assert.equal((await stop(by.일찍)).code, "already", "second stop is refused");
p = host.next(isErr("forbidden"));
host.send({ t: "stop", round: host.last().round }); // hosts do not play
await p;
await sleep(1200);
assert.equal(host.log.findLast((m) => m.t === "count").submitted, 4, "host sees how many have stopped");
for (const c of [host, ...players]) {
  assert.ok(c.log.every((m) => m.t !== "sync" || (m.board === null && (m.me?.entry ?? -1) === -1 && (m.me?.rank ?? null) === null)), "no times or ranks leave the server while the round runs");
}

let r = await result; // closed by the alarm at 15s
assert.deepEqual(r.board.top.map((x) => x.nickname), ["근접", "조금일찍", "일찍", "늦게"], "closest to 10s first, early or late alike");
assert.deepEqual(r.board.top.map((x) => x.rank), [1, 2, 3, 4]);
assert.deepEqual([r.board.total, r.board.winners.length, r.board.winners[0].nickname], [4, 1, "근접"]);
for (const x of r.board.top) assert.ok(Math.abs(x.value - plan[x.nickname]) < 60, `${x.nickname}: ${x.value}ms, aimed at ${plan[x.nickname]}`);
assert.deepEqual([r.me.entry, r.me.rank, r.me.won], [null, null, false], "someone who never stopped has no rank");
assert.ok(!JSON.stringify(r).includes(cookies[0].slice(4, 20)) && !JSON.stringify(r.board).includes("pid"), "no player ids on the board");
await sleep(300);
for (const [n, rank] of [["근접", 1], ["조금일찍", 2], ["일찍", 3], ["늦게", 4]]) {
  const me = by[n].last().me;
  assert.deepEqual([me.rank, me.won, me.entry], [rank, rank === 1, r.board.top[rank - 1].value], `${n} sees own rank and time`);
}
assert.equal((await stop(by.안누름)).code, "bad_state", "late stop after the deadline is refused");

// Re-opening a screen shows the same stored result.
const frozen = JSON.stringify(r.board);
const again = await client(`/ws/${SLUG}`, cookies[0], { t: "join", nickname: "일찍" });
assert.equal(JSON.stringify(again.last().board), frozen);
again.ws.close();

// ── Round 2 (replay): nobody stops ────────────────────────────────────────
p = by.안누름.next(isSync("READY"));
const before = host.last().round;
cmd({ t: "replay" });
r = await p;
assert.deepEqual([r.round - before, r.board], [1, null], "replay opens a clean round 2");
await sleep(300);
assert.deepEqual([by.근접.last().me.won, by.근접.last().me.rank, by.근접.last().me.entry], [false, null, null], "old win is gone");
p = host.next(isSync("PLAYING"), 6000);
cmd({ t: "start" });
await p;
r = await by.안누름.next(isSync("RESULT"), 20000);
assert.deepEqual(r.board, { total: 0, top: [], winners: [] }, "a round with no records ends cleanly, with no winner");

for (const c of [host, ...players]) c.ws.close();
console.log("stopwatch game checks passed");
