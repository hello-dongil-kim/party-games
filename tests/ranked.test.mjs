import test from "node:test";
import assert from "node:assert/strict";
import { publicBoard, rankStopwatch } from "../src/games/ranked.ts";

const e = (pid, value) => ({ pid, nickname: `n-${pid}`, value });
const noShuffle = (n) => n - 1; // Fisher–Yates with j = i keeps the order

test("stopwatch: closest to 10.000s wins, early and late count the same", () => {
  const r = rankStopwatch([e("far", 12000), e("late", 10030), e("early", 9980), e("mid", 9500)], noShuffle);
  assert.deepEqual(r.map((x) => [x.pid, x.rank]), [["early", 1], ["late", 2], ["mid", 3], ["far", 4]]);
});

test("stopwatch: 9.990 and 10.010 are an exact tie, broken by the draw, not by arrival order", () => {
  const entries = [e("a", 9990), e("b", 10010)];
  assert.deepEqual(rankStopwatch(entries, noShuffle).map((x) => x.pid), ["a", "b"]);
  assert.deepEqual(rankStopwatch(entries, () => 0).map((x) => x.pid), ["b", "a"]);
  // a tie never outranks a strictly better time
  const r = rankStopwatch([e("a", 9990), e("best", 10001), e("b", 10010)], () => 0);
  assert.equal(r[0].pid, "best");
});

test("draw is asked for a uniform index over the shrinking range", () => {
  const asked = [];
  rankStopwatch([e("a", 1), e("b", 2), e("c", 3), e("d", 4)], (n) => (asked.push(n), 0));
  assert.deepEqual(asked, [4, 3, 2]);
});

test("empty round", () => {
  assert.deepEqual(rankStopwatch([], assert.fail), []);
  assert.deepEqual(publicBoard([], [1]), { total: 0, top: [], winners: [] });
});

test("public board: top 5, chosen ranks as winners, no pids", () => {
  const ranked = rankStopwatch(Array.from({ length: 8 }, (_, i) => e(`p${i}`, 10000 + i * 10)), noShuffle);
  const b = publicBoard(ranked, [1, 7, 99]);
  assert.equal(b.total, 8);
  assert.deepEqual(b.top.map((x) => x.rank), [1, 2, 3, 4, 5]);
  assert.deepEqual(b.winners, [{ rank: 1, nickname: "n-p0", value: 10000 }, { rank: 7, nickname: "n-p6", value: 10060 }]);
  assert.ok(!JSON.stringify(b).includes('"pid"'));
});

test("clicker: most clicks first, ties by the draw, zero still ranked", async () => {
  const { rankClicker, clickCap } = await import("../src/games/ranked.ts");
  const r = rankClicker([e("zero", 0), e("a", 40), e("top", 90), e("b", 40)], noShuffle);
  assert.deepEqual(r.map((x) => [x.pid, x.rank]), [["top", 1], ["a", 2], ["b", 3], ["zero", 4]]);
  assert.deepEqual(rankClicker([e("a", 40), e("b", 40)], () => 0).map((x) => x.pid), ["b", "a"]);
  const b = publicBoard(r, [1, 3, 99], 10);
  assert.deepEqual(b.winners.map((x) => x.rank), [1, 3], "a lucky rank nobody reached has no winner");
  assert.deepEqual([clickCap(-50), clickCap(0), clickCap(1000), clickCap(10_000), clickCap(1)], [0, 0, 20, 200, 1]);
});
