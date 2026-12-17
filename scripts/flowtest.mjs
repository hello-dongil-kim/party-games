// Round flow against a running server: permissions, state transitions, timing, persistence.
//   node scripts/flowtest.mjs [baseUrl] [_] [hostPin]
// With --restart the script waits mid-round for you to stop and start the server
// (Ctrl-C `npm run dev`, run it again), then checks that the round survived.
import assert from "node:assert/strict";
import { client, guardWipe, hostCookie, session, sleep } from "./lib.mjs";

const SLUG = "number"; // the one game the host may close early
const restart = process.argv.includes("--restart");
const isSync = (status) => (m) => m.t === "sync" && m.status === status;
const isErr = (code) => (m) => m.t === "error" && m.code === code;

guardWipe();

const hc = await hostCookie();
const gc = await session();
const connectHost = () => client(`/ws/${SLUG}?role=host`, hc, { t: "join" });
const connectGuest = () => client(`/ws/${SLUG}`, gc, { t: "join", nickname: "흐름" });

// Start from a clean room. resetAll closes every socket, ours included.
let host = await connectHost();
/** Host command stamped with the round the host currently sees, like the real screen does. */
const cmd = (m) => host.send({ round: host.last().round, ...m });
const closed = new Promise((r) => host.ws.once("close", (code) => r(code)));
cmd({ t: "resetAll", confirm: "RESET" });
assert.equal(await closed, 4000, "resetAll closes sockets with code 4000");
host = await connectHost();
let guest = await connectGuest();
assert.deepEqual([host.last().status, host.last().roundNo], ["LOBBY", 1], "fresh room is LOBBY, and people see round 1 again");
assert.equal(guest.last().me.nickname, "흐름");

// Permissions and illegal transitions.
let p = guest.next(isErr("forbidden"));
guest.send({ t: "start" });
await p;
for (const t of ["start", "end", "replay"]) {
  p = host.next(isErr("bad_state"));
  cmd({ t });
  await p;
}
p = host.next(isErr("bad_state"));
cmd({ t: "resetAll", confirm: "nope" });
await p;
assert.equal(host.last().status, "LOBBY", "rejected commands change nothing");

// LOBBY → READY → LOBBY → READY
p = guest.next(isSync("READY"));
cmd({ t: "configure", config: { junk: true } });
assert.deepEqual((await p).config, { max: 20, seconds: 30 }, "junk config falls back to the defaults");
p = guest.next(isSync("LOBBY"));
cmd({ t: "toLobby" });
const R0 = host.last().round; // rounds keep counting across resets
assert.equal((await p).round, R0, "READY → LOBBY keeps the round");
p = host.next(isSync("READY"));
cmd({ t: "configure", config: { seconds: 10 } });
await p;

// READY → COUNTDOWN → PLAYING, timed by the server alarm (nobody sends anything meanwhile).
const t0 = Date.now();
p = guest.next(isSync("COUNTDOWN"));
const playing = guest.next(isSync("PLAYING"), 6000);
cmd({ t: "start" });
const cd = await p;
assert.ok(Math.abs(cd.startAt - cd.serverNow - 3000) < 50, "countdown is 3s on the server clock");
assert.equal(cd.endAt - cd.startAt, 10000, "round lasts the configured 10s");
p = host.next(isErr("bad_state"));
cmd({ t: "start" }); // double start must not move startAt
await p;
const pl = await playing;
const lag = pl.serverNow - cd.startAt;
assert.ok(lag >= 0 && lag < 500, `PLAYING begins at startAt (alarm lag ${lag}ms)`);
assert.equal(pl.startAt, cd.startAt, "startAt unchanged by the second start");
console.log(`countdown → playing after ${Date.now() - t0}ms, alarm lag ${lag}ms`);

if (restart) {
  const gone = new Promise((r) => guest.ws.once("close", r));
  console.log("RESTART THE SERVER NOW");
  await Promise.race([gone, sleep(9000).then(() => assert.fail("server was not restarted"))]);
  for (let i = 0; ; i++) {
    try {
      host = await connectHost();
      break;
    } catch (e) {
      if (i > 40) throw e;
      await sleep(250);
    }
  }
  guest = await connectGuest();
  const s = guest.last();
  assert.deepEqual([s.status, s.round, s.startAt, s.endAt], ["PLAYING", 1, cd.startAt, cd.endAt], "state survives a restart");
  console.log("state survived restart");
}

// PLAYING → RESULT at endAt, again by alarm.
const res = await guest.next(isSync("RESULT"), 17000);
const endLag = res.serverNow - cd.endAt;
assert.ok(endLag >= 0 && endLag < 500, `round ends at endAt (alarm lag ${endLag}ms)`);

// RESULT → replay → READY round 2 → start → host ends early → RESULT → LOBBY round 3
p = guest.next(isSync("READY"));
cmd({ t: "replay" });
assert.equal((await p).round, R0 + 1, "replay opens the next round");
p = host.next(isErr("bad_state"));
host.send({ t: "toLobby", round: R0 }); // a button pressed on a stale round-1 screen
await p;
assert.deepEqual([host.last().status, host.last().round], ["READY", R0 + 1], "stale-round command is refused");
cmd({ t: "start" });
await guest.next(isSync("PLAYING"), 6000);
p = guest.next(isSync("RESULT"));
cmd({ t: "end" });
assert.ok((await p).serverNow < host.last().endAt, "host can end a round early");
p = guest.next(isSync("LOBBY"));
cmd({ t: "toLobby" });
assert.equal((await p).round, R0 + 2, "leaving a finished round opens the next one");

host.ws.close();
guest.ws.close();
console.log("flow checks passed");
