// DOUBLE STOP end to end against a running server: two stops, the score, rematches among those tied, the winner, replay.
//   node scripts/doubletest.mjs [baseUrl] [_] [hostPin]
import assert from "node:assert/strict";
import { base, client, guardWipe, hostCookie, session, sleep } from "./lib.mjs";

guardWipe();
const SLUG = "double";
const local = /localhost|127\.0\.0\.1/.test(base);
const SECS = local ? 5 : 10; // over the internet every check below is a slower round trip
const GAP = 350; // the server refuses a second stop sooner than 300ms after the first
const isSync = (status) => (m) => m.t === "sync" && m.status === status;
const isErr = (code) => (m) => m.t === "error" && m.code === code;
const judged = (m) => m.t === "sync" && (m.status === "REVEAL" || m.status === "RESULT");
// Same layout as src/games/double.ts.
const stopsOf = (v, bout) => (v == null || Math.floor(v / 1e10) !== bout ? [] : [Math.floor(v / 1e5) % 1e5, v % 1e5].filter(Boolean).map((s) => s - 1));
const score = (st) => (st.length === 2 ? (st[0] % 10) * (st[1] % 10) : 0);

const hc = await hostCookie();
let host = await client(`/ws/${SLUG}?role=host`, hc, { t: "join" });
const cmd = (m) => host.send({ round: host.last().round, ...m });
const closed = new Promise((r) => host.ws.once("close", r));
host.send({ t: "resetAll", confirm: "RESET" });
await closed;
host = await client(`/ws/${SLUG}?role=host`, hc, { t: "join" });

const N = 40; // enough for the best score to be shared in about half the games
const cookies = await Promise.all(Array.from({ length: N }, () => session()));
const players = await Promise.all(cookies.map((c, i) => client(`/ws/${SLUG}`, c, { t: "join", nickname: `p${i}` })));
const spy = await client(`/ws/${SLUG}`, await session(), { t: "join", nickname: "스파이" }); // never plays
const lazy = players[N - 1]; // stops once in every bout: never has a record
/** Presses stop and waits for the server's answer: an error, or a sync that holds `n + 1` stops. */
const stop = async (p, bout = 0, n = stopsOf(p.last().me?.entry, bout).length) => {
  const done = p.next((m) => m.t === "error" || (m.t === "sync" && stopsOf(m.me?.entry, bout).length === n + 1));
  p.send({ t: "stop", round: p.last().round, bout, n });
  return done;
};
const submitted = () => host.log.findLast((m) => m.t === "count").submitted;

assert.equal((await stop(players[0])).code, "bad_state", "no stop before the game starts");
let p = host.next(isSync("READY"));
cmd({ t: "configure", config: { seconds: SECS } });
assert.deepEqual((await p).config, { seconds: SECS });

/** Plays one bout with `alive` (and `lazy`), checks what the server refuses, and returns the judged sync. */
async function playBout(alive, bout, round) {
  const end = spy.next((m) => judged(m) && m.round === round, SECS * 1000 + 9000); // asked for before anything can close the bout
  // alive[0] sends both stops back to back: however slow the network, they reach the server together.
  const tooSoon = alive[0].next(isErr("bad_state"));
  const first = alive[0].next((m) => m.t === "sync" && stopsOf(m.me?.entry, bout).length === 1);
  for (const n of [0, 1]) alive[0].send({ t: "stop", round, bout, n });
  await Promise.all([first, tooSoon]); // a second stop right on top of the first is refused
  for (const x of await Promise.all(alive.slice(1).map((x) => stop(x, bout, 0)))) assert.equal(stopsOf(x.me.entry, bout).length, 1);
  const again = await stop(alive[0], bout, 0);
  assert.equal(stopsOf(again.me.entry, bout).length, 1, "a stop sent again after a lost answer is not taken for the second one");
  assert.equal((await stop(alive[0], bout + 1, 0)).code, "bad_state", "a stop for a bout that is not running is refused");
  if (bout > 0) {
    assert.equal((await stop(alive[0], bout - 1, 0)).code, "bad_state", "a late stop for the bout before does not land in this one");
    assert.equal((await stop(players.find((x) => !alive.includes(x) && x !== lazy), bout, 0)).code, "bad_state", "someone who is out cannot play");
    assert.equal((await stop(spy, bout, 0)).code, "bad_state", "nor can someone who never played");
  }
  await sleep(GAP);
  const full = alive.filter((x) => x !== lazy);
  const mine = new Map();
  for (const [i, m] of (await Promise.all(full.map((x) => stop(x, bout, 1)))).entries()) {
    const st = stopsOf(m.me.entry, bout);
    assert.equal(st.length, 2);
    assert.ok(st[1] - st[0] >= 30 && st[1] <= SECS * 100, "records are times on the bout's clock, apart");
    mine.set(full[i], score(st));
  }
  assert.equal((await stop(full[0], bout)).code, "already", "a third stop is refused");
  await sleep(1200);
  assert.equal(submitted(), full.length, "host sees how many have stopped twice");
  assert.ok(!spy.log.some((m) => m.round === round && m.double && m.double.bouts.length > bout), "nothing about the result before the bout closes");
  const s = await end;
  const top = Math.max(...mine.values());
  const stay = full.filter((x) => mine.get(x) === top);
  const b = s.double.bouts[bout];
  assert.deepEqual([s.double.bouts.length, b.top, b.tied, b.players], [bout + 1, top, stay.length, full.length], "best score and who shares it; one stop is no record");
  assert.ok(b.names.length === Math.min(12, stay.length) && b.names.every((n) => score(n.stops) === top), "the names shown hold the best score");
  assert.equal(s.status, stay.length === 1 || s.double.lot ? "RESULT" : "REVEAL", "over exactly when one is left");
  await sleep(300); // let every phone's own sync land
  return { s, stay: s.double.lot ? stay.filter((x) => `p${players.indexOf(x)}` === s.double.winner) : stay };
}

// Whole games, until one of them needed a rematch.
let rematches = 0;
let s;
for (let game = 1; !rematches; game++) {
  assert.ok(game <= 10, "ten games without a single tie for first");
  p = spy.next(isSync("PLAYING"), 6000);
  cmd({ t: "start" });
  const round = (await p).round;
  p = host.next(isErr("forbidden"));
  host.send({ t: "stop", round, bout: 0, n: 0 });
  await p;
  p = host.next(isErr("bad_state"));
  cmd({ t: "end" }); // closing early would cut people off between their two stops
  await p;
  let alive = players;
  for (let bout = 0; ; bout++) {
    assert.ok(bout < 8, "the game ends");
    ({ s, stay: alive } = await playBout(alive, bout, round));
    if (s.status === "RESULT") break;
    rematches++;
    assert.ok(players.every((x) => (x.last().me.rank === 1) === alive.includes(x)) && spy.last().me.rank === null, "exactly those tied are told so");
    assert.equal((await stop(alive[0], bout, 0)).code, "bad_state", "no stop between bouts");
    p = players[0].next(isErr("forbidden"));
    players[0].send({ t: "revealNext", round, index: bout + 1 });
    await p;
    const err = host.next(isErr("bad_state"));
    p = spy.next(isSync("PLAYING"), 6000);
    cmd({ t: "revealNext", index: bout + 1 });
    cmd({ t: "revealNext", index: bout + 1 }); // a double press opens one bout, not two
    await p;
    await err;
  }
  assert.deepEqual([s.double.done, alive.length], [true, 1]);
  assert.deepEqual(players.filter((x) => x.last().me.won), alive, "the one left wins, and only that phone says so");
  assert.equal(s.double.winner, `p${players.indexOf(alive[0])}`);
  assert.equal(spy.last().me.won, false);
  console.log(`  game ${game}: ${s.double.bouts.map((b) => `${b.top}점 ${b.tied}명`).join(" → ")}${s.double.lot ? " (by lot)" : ""}`);

  // A screen that reconnects sees the same result.
  const frozen = JSON.stringify(s.double);
  host.ws.close();
  host = await client(`/ws/${SLUG}?role=host`, hc, { t: "join" });
  assert.equal(JSON.stringify(host.last().double), frozen, "re-opening the host screen shows the same game");
  p = spy.next(isSync("READY"));
  const hostReady = host.next(isSync("READY")); // `cmd` reads the round off the host's last sync: it must be the new one
  cmd({ t: "replay" });
  assert.equal((await p).double, null, "replay opens a clean game");
  await hostReady;
}

// Nobody stops twice: the game ends with no winner.
p = spy.next(isSync("PLAYING"), 6000);
cmd({ t: "start" });
await p;
assert.equal(stopsOf((await stop(lazy, 0, 0)).me.entry, 0).length, 1);
s = await spy.next(judged, SECS * 1000 + 5000);
assert.deepEqual([s.status, s.double.bouts, s.double.winner, s.double.done], ["RESULT", [], null, true]);

for (const c of [host, spy, ...players]) c.ws.close();
console.log("double checks passed");
