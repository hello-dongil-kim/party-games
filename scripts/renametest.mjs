// A name can change in the lobby or before a round, never while one runs.
//   node scripts/renametest.mjs [baseUrl] [bots] [hostPin]
import assert from "node:assert/strict";
import { hostCookie, client, session, sleep, guardWipe } from "./lib.mjs";
guardWipe();
const hc = await hostCookie(); const SLUG = "stopwatch";
let host = await client(`/ws/${SLUG}?role=host`, hc, { t: "join" });
const closed = new Promise((r) => host.ws.once("close", r)); host.send({ t: "resetAll", confirm: "RESET" }); await closed;
host = await client(`/ws/${SLUG}?role=host`, hc, { t: "join" });
const c = await session();
const join = async (n) => { const g = await client(`/ws/${SLUG}`, c, { t: "join", nickname: n }); const me = g.last().me.nickname; g.ws.close(); await sleep(100); return me; };
assert.equal(await join("처음"), "처음");
assert.equal(await join("바꿈"), "바꿈", "renamed in the lobby");
host.send({ t: "configure", round: host.last().round, config: {} }); await sleep(300);
assert.equal(await join("준비중"), "준비중", "renamed while READY");
const g = await client(`/ws/${SLUG}`, c, { t: "join", nickname: "준비중" });
host.send({ t: "start", round: host.last().round }); await sleep(3600);
assert.equal(await join("게임중"), "준비중", "no rename while a round runs");
const late = await client(`/ws/${SLUG}`, await session(), { t: "join", nickname: "늦은사람" });
assert.equal(late.last().me.nickname, "늦은사람", "a new player can still join mid-round");
console.log("rename checks passed"); process.exit(0);
