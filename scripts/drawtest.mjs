// "제비뽑기" end to end against a running server: only connected people, N winners, one at a time.
//   node scripts/drawtest.mjs [baseUrl] [_] [hostPin]
import assert from "node:assert/strict";
import { client, guardWipe, hostCookie, session, sleep } from "./lib.mjs";

guardWipe();
const SLUG = "draw";
const isSync = (status) => (m) => m.t === "sync" && m.status === status;
const isErr = (code) => (m) => m.t === "error" && m.code === code;

const hc = await hostCookie();
let host = await client(`/ws/${SLUG}?role=host`, hc, { t: "join" });
const cmd = (m) => host.send({ round: host.last().round, ...m });
const closed = new Promise((r) => host.ws.once("close", r));
host.send({ t: "resetAll", confirm: "RESET" });
await closed;
host = await client(`/ws/${SLUG}?role=host`, hc, { t: "join" });

let p = host.next(isSync("READY"));
cmd({ t: "configure", config: { count: 3 } });
assert.deepEqual((await p).config, { count: 3 });
p = host.next(isErr("bad_state"));
cmd({ t: "start" });
await p; // nobody in the room: nothing to draw from

const names = ["가", "나", "다", "라", "마"];
const cookies = await Promise.all(names.map(() => session()));
const players = await Promise.all(names.map((n, i) => client(`/ws/${SLUG}`, cookies[i], { t: "join", nickname: n })));
players[4].ws.close(); // "마" joined, then left: not in the hat
await sleep(300);

p = players[0].next(isErr("forbidden"));
players[0].send({ t: "start", round: players[0].last().round }); // guests cannot draw
await p;

p = players[0].next(isSync("REVEAL"));
const hp = host.next(isSync("REVEAL"));
cmd({ t: "start" });
let s = await p;
assert.deepEqual(s.stage, { drawn: [], tally: [], winners: [], pool: [], at: 0, total: 3, done: false }, "phones do not get the names");
assert.deepEqual([...(await hp).stage.pool].sort(), ["가", "나", "다", "라"], "the names to roll through are the people in the hat");
await sleep(200);
assert.equal(players.slice(0, 4).filter((x) => x.last().me.won).length, 0, "nobody is told before the name is on stage");

const shown = [];
for (let i = 0; i < 3; i++) {
  p = players[0].next((m) => m.t === "sync");
  cmd({ t: "revealNext", index: i });
  s = await p;
  assert.equal(s.stage.winners.length, i + 1);
  shown.push(s.stage.winners[i].nickname);
  await sleep(200);
  const won = players.slice(0, 4).filter((x) => x.last().me.won).map((x) => x.last().me.nickname).sort();
  assert.deepEqual(won, [...shown].sort(), "a phone learns it won exactly when its name is shown");
}
assert.deepEqual([s.status, s.stage.done], ["RESULT", true]);
assert.equal(new Set(shown).size, 3, "three different people");
assert.ok(!shown.includes("마"), "someone who left is never drawn");

// Draw again: everyone is eligible again, and more winners than people just means everyone.
p = host.next(isSync("READY"));
const before = host.last().round;
cmd({ t: "replay" });
assert.equal((await p).round, before + 1);
p = host.next((m) => m.t === "sync" && m.config.count === 50);
cmd({ t: "configure", config: { count: 50 } });
await p;
p = host.next(isSync("REVEAL"));
cmd({ t: "start" });
assert.equal((await p).stage.total, 4);

for (const c of [host, ...players.slice(0, 4)]) c.ws.close();
console.log("draw checks passed");
