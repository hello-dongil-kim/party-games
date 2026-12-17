// "가위 바위 보" end to end against a running server: hands, bouts, who stays in, the winner, replay.
//   node scripts/rpstest.mjs [baseUrl] [_] [hostPin]
import assert from "node:assert/strict";
import { base, client, guardWipe, hostCookie, session, sleep } from "./lib.mjs";

guardWipe();
const SLUG = "rps";
// Each hand is a round trip: over the internet a short bout closes before a dozen of them are through.
const SECS = /localhost|127\.0\.0\.1/.test(base) ? 5 : 20;
const isSync = (status) => (m) => m.t === "sync" && m.status === status;
const isErr = (code) => (m) => m.t === "error" && m.code === code;
const judged = (m) => m.t === "sync" && (m.status === "REVEAL" || m.status === "RESULT");
const beats = (mine, theirs) => (mine - theirs + 3) % 3 === 1;

const hc = await hostCookie();
let host = await client(`/ws/${SLUG}?role=host`, hc, { t: "join" });
const cmd = (m) => host.send({ round: host.last().round, ...m });
const closed = new Promise((r) => host.ws.once("close", r));
host.send({ t: "resetAll", confirm: "RESET" });
await closed;
host = await client(`/ws/${SLUG}?role=host`, hc, { t: "join" });

const N = 12;
const cookies = await Promise.all(Array.from({ length: N }, () => session()));
const players = await Promise.all(cookies.map((c, i) => client(`/ws/${SLUG}`, c, { t: "join", nickname: `p${i}` })));
const spy = await client(`/ws/${SLUG}`, await session(), { t: "join", nickname: "스파이" }); // never plays
const digit = (entry, bout) => Math.floor((entry ?? 0) / 4 ** bout) % 4;
/** Plays a hand and waits for the server's answer: an error, or a sync that carries that hand. */
const pick = async (p, number, bout = 0) => {
  const done = p.next((m) => m.t === "error" || (m.t === "sync" && digit(m.me?.entry, bout) === number));
  p.send({ t: "pick", round: p.last().round, number, bout });
  return done;
};

assert.equal((await pick(players[0], 1)).code, "bad_state", "no hand before the game starts");
let p = host.next(isSync("READY"));
cmd({ t: "configure", config: { seconds: SECS } });
assert.deepEqual((await p).config, { seconds: SECS });
p = spy.next(isSync("PLAYING"), 6000);
cmd({ t: "start" });
await p;

// Bout 1: four of each hand. p0 changes its mind once.
const hands = players.map((_, i) => (i % 3) + 1);
assert.equal((await pick(players[0], 3)).me.entry, 3);
for (const [i, x] of players.entries()) assert.equal((await pick(x, hands[i])).me.entry, hands[i], "the latest hand stands");
for (const bad of [0, 4, 1.5, "2", null]) assert.equal((await pick(players[1], bad)).code, "bad_pick", `hand ${bad} refused`);
p = host.next(isErr("forbidden"));
host.send({ t: "pick", round: host.last().round, number: 1 });
await p;
await sleep(1200);
assert.equal(host.log.findLast((m) => m.t === "count").submitted, N, "host sees how many played");
assert.ok(!spy.log.some((m) => m.rps), "nothing about the stage's hand before the bout closes");

let s = await spy.next(judged, SECS * 1000 + 5000);
let alive = players.filter((_, i) => beats(hands[i], s.rps.hands[0]));
assert.deepEqual([s.status, s.rps.hands.length, s.rps.counts, s.rps.done, s.rps.redo], ["REVEAL", 1, [N, 4], false, []]);
assert.equal(alive.length, 4, "exactly the four who beat the stage stay in");
await sleep(300); // let this phone's own REVEAL sync land first: it would look like an answer
assert.equal((await pick(alive[0], 1)).code, "bad_state", "no hand between bouts");
p = players[0].next(isErr("forbidden"));
players[0].send({ t: "revealNext", round: s.round, index: 1 });
await p;

// Bouts go on until exactly one is left. Bout 2: all four play the same hand, so they all stay or the bout is played again.
let sawRedo = false;
for (let bout = 1; s.status === "REVEAL"; bout++) {
  assert.ok(bout < 60, "the game ends");
  const err = host.next(isErr("bad_state"));
  p = spy.next(isSync("PLAYING"), 6000);
  cmd({ t: "revealNext", index: bout });
  cmd({ t: "revealNext", index: bout }); // a double press opens one bout, not two
  await p;
  await err;
  // A hand for the bout before, arriving late, must not land in this one.
  let late = alive[0].next(isErr("bad_state"));
  alive[0].send({ t: "pick", round: s.round, number: 1, bout: bout - 1 });
  await late;
  const out = players.find((x) => !alive.includes(x));
  assert.equal((await pick(out, 1, bout)).code, "bad_state", "someone who fell cannot play");
  assert.equal((await pick(spy, 1, bout)).code, "bad_state", "nor can someone who never played");
  const mine = new Map();
  for (const [i, x] of alive.entries()) {
    const h = bout === 1 ? 2 : (i % 3) + 1;
    mine.set(x, h);
    assert.equal((await pick(x, h, bout)).t, "sync", "this bout's hand is recorded next to the earlier ones");
  }
  s = await spy.next(judged, SECS * 1000 + 5000);
  assert.equal(s.rps.hands.length, bout + 1);
  const stay = alive.filter((x) => beats(mine.get(x), s.rps.hands[bout]));
  if (stay.length === 0) {
    sawRedo = true;
    assert.deepEqual([s.status, s.rps.redo.at(-1), s.rps.counts[bout + 1]], ["REVEAL", bout, alive.length], "nobody won: same people, again");
  } else {
    assert.equal(s.rps.counts[bout + 1], stay.length);
    assert.equal(s.status, stay.length === 1 ? "RESULT" : "REVEAL", "over exactly when one is left");
    alive = stay;
  }
}
assert.deepEqual([s.rps.done, alive.length], [true, 1]);
await sleep(300);
const won = players.filter((x) => x.last().me.won);
assert.deepEqual(won, alive, "the last one standing wins, and only that phone says so");
assert.equal(s.rps.winner, `p${players.indexOf(alive[0])}`);
assert.equal(spy.last().me.won, false);
console.log(`  (${s.rps.hands.length} bouts, replayed bout seen: ${sawRedo})`);

// A phone that reconnects sees the same result.
const frozen = JSON.stringify(s.rps);
host.ws.close();
host = await client(`/ws/${SLUG}?role=host`, hc, { t: "join" });
assert.equal(JSON.stringify(host.last().rps), frozen, "re-opening the host screen shows the same game");

// Replay, and nobody plays: the game ends with no winner.
p = spy.next(isSync("READY"));
const hostReady = host.next(isSync("READY")); // `cmd` reads the host's round: wait until the host has the new one
cmd({ t: "replay" });
assert.equal((await p).rps, null, "replay opens a clean game");
await hostReady;
p = spy.next(isSync("PLAYING"), 6000);
cmd({ t: "start" });
await p;
s = await spy.next(judged, SECS * 1000 + 5000);
assert.deepEqual([s.status, s.rps.hands, s.rps.winner, s.rps.done], ["RESULT", [], null, true]);

for (const c of [host, spy, ...players]) c.ws.close();
console.log("rps checks passed");
