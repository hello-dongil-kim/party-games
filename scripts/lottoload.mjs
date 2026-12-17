// A full lotto round and a draw with a crowd: every ticket is counted, every phone gets each step.
//   node scripts/lottoload.mjs [baseUrl] [bots] [hostPin]
import assert from "node:assert/strict";
import { args, client, guardWipe, hostCookie, session, sleep } from "./lib.mjs";

guardWipe();
const BOTS = Number(args[1] ?? 300);
const isSync = (status) => (m) => m.t === "sync" && m.status === status;
const hc = await hostCookie();

async function room(slug) {
  let host = await client(`/ws/${slug}?role=host`, hc, { t: "join" });
  const closed = new Promise((r) => host.ws.once("close", r));
  host.send({ t: "resetAll", confirm: "RESET" });
  await closed;
  host = await client(`/ws/${slug}?role=host`, hc, { t: "join" });
  const bots = [];
  // Waves of 50: a local dev server drops connections past the OS listen backlog.
  for (let i = 0; i < BOTS; i += 50) {
    bots.push(...(await Promise.all(Array.from({ length: Math.min(50, BOTS - i) }, async (_, j) =>
      client(`/ws/${slug}`, await session(), { t: "join", nickname: `봇${i + j}` })))));
  }
  const cmd = (m) => host.send({ round: host.last().round, ...m });
  /** Sends a host command and waits until the host and every bot have the resulting state. */
  const step = async (m, test, ms = 8000) => {
    const all = [host, ...bots].map((c) => c.next(test, ms));
    const t0 = Date.now();
    cmd(m);
    const got = await Promise.all(all);
    return [got[0], Date.now() - t0];
  };
  return { host, bots, step };
}

// ── lotto ──
{
  const { host, bots, step } = await room("lotto");
  await step({ t: "configure", config: { count: 3, seconds: 60 } }, isSync("READY"));
  await step({ t: "start" }, isSync("PLAYING"));
  const ticket = () => [...Array.from({ length: 45 }, (_, i) => i + 1)].sort(() => Math.random() - 0.5).slice(0, 6);
  const t0 = Date.now();
  await Promise.all(bots.map((b) => {
    const done = b.next((m) => m.t === "sync" && m.me?.entry != null, 8000);
    b.send({ t: "picks", round: b.last().round, numbers: ticket() });
    return done;
  }));
  console.log(`${BOTS} tickets accepted in ${Date.now() - t0}ms`);
  let [s, ms] = await step({ t: "end" }, isSync("REVEAL"));
  assert.equal(s.stage.tally[0], BOTS, "every ticket is in the tally");
  const slow = [ms];
  for (let i = 0; i < 6; i++) {
    [s, ms] = await step({ t: "revealNext", index: i }, (m) => m.t === "sync" && m.stage?.drawn.length === i + 1);
    assert.equal(s.stage.tally.reduce((a, b) => a + b), BOTS);
    slow.push(ms);
  }
  assert.deepEqual([s.status, s.stage.winners.length], ["RESULT", 3]);
  await sleep(300);
  assert.equal(bots.filter((b) => b.last().me.won).length, 3, "exactly three phones won");
  console.log(`lotto: slowest step reached all ${BOTS} phones in ${Math.max(...slow)}ms; hits ${s.stage.tally.join("/")}`);
  for (const c of [host, ...bots]) c.ws.close();
}

// ── draw ──
{
  const { host, bots, step } = await room("draw");
  await step({ t: "configure", config: { count: 5 } }, isSync("READY"));
  let [s, ms] = await step({ t: "start" }, isSync("REVEAL"));
  const slow = [ms];
  for (let i = 0; i < 5; i++) {
    [s, ms] = await step({ t: "revealNext", index: i }, (m) => m.t === "sync" && m.stage?.winners.length === i + 1);
    slow.push(ms);
  }
  await sleep(300);
  assert.equal(new Set(s.stage.winners.map((w) => w.nickname)).size, 5);
  assert.equal(bots.filter((b) => b.last().me.won).length, 5, "exactly five phones won");
  console.log(`draw: slowest step reached all ${BOTS} phones in ${Math.max(...slow)}ms`);
  for (const c of [host, ...bots]) c.ws.close();
}
console.log("lotto and draw load checks passed");
