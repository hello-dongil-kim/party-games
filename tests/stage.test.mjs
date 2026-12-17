import test from "node:test";
import assert from "node:assert/strict";
import { decodePicks, encodePicks, judgeDraw, judgeLotto, publicStage, shownWinners, stageTotal, validPicks } from "../src/games/stage.ts";

// Deterministic "random": always the last index, so a shuffle leaves the order as it was.
const last = (n) => n - 1;
const e = (pid, numbers) => ({ pid, nickname: `n-${pid}`, value: encodePicks(numbers) });

test("picks survive the round trip through one integer", () => {
  for (const p of [[1, 2, 3, 4, 5, 6], [40, 41, 42, 43, 44, 45], [1, 9, 17, 33, 44, 45]]) assert.deepEqual(decodePicks(encodePicks(p)), p);
});

test("only six distinct integers in 1..45 are a ticket", () => {
  assert.ok(validPicks([1, 2, 3, 4, 5, 45]));
  for (const bad of [[1, 2, 3, 4, 5], [1, 2, 3, 4, 5, 6, 7], [1, 1, 2, 3, 4, 5], [0, 1, 2, 3, 4, 5], [1, 2, 3, 4, 5, 46], [1, 2, 3, 4, 5, 6.5], [1, 2, 3, 4, 5, "6"], "123456", null]) {
    assert.ok(!validPicks(bad), JSON.stringify(bad));
  }
});

test("lotto: six distinct numbers, most hits first, cut at the winner count", () => {
  // With `last`, the drawn numbers are 1..45 untouched → 1,2,3,4,5,6.
  const r = judgeLotto([e("none", [40, 41, 42, 43, 44, 45]), e("two", [1, 2, 30, 31, 32, 33]), e("four", [1, 2, 3, 4, 20, 21])], 2, last);
  assert.deepEqual(r.drawn, [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(r.winners.map((w) => [w.pid, w.hits]), [["four", 4], ["two", 2]]);
  assert.deepEqual(r.tallies[0], [3, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(r.tallies[2], [1, 0, 2, 0, 0, 0, 0]);
  assert.deepEqual(r.tallies[6], [1, 0, 1, 0, 1, 0, 0]);
  assert.equal(stageTotal(r), 6);
});

test("lotto: real randomness still draws six distinct numbers in range", () => {
  const r = judgeLotto([e("a", [1, 2, 3, 4, 5, 6])], 1, (n) => Math.floor(Math.random() * n));
  assert.ok(validPicks(r.drawn));
});

test("lotto: a tie at the cut is settled by lot, not by who submitted first", () => {
  // Identical tickets always tie, whatever is drawn: only the lot can separate them.
  const entries = [e("a", [1, 2, 3, 10, 11, 12]), e("b", [1, 2, 3, 10, 11, 12])];
  assert.equal(judgeLotto(entries, 1, last).winners[0].pid, "a", "shuffle left as is → first stays first");
  assert.equal(judgeLotto(entries, 1, () => 0).winners[0].pid, "b", "shuffle swaps them → the later submitter wins");
});

test("lotto: nobody submitted", () => {
  const r = judgeLotto([], 3, last);
  assert.equal(stageTotal(r), 0);
  assert.deepEqual(publicStage(r, 0), { drawn: [], tally: [], winners: [], pool: [], total: 0, done: true });
});

test("lotto: nothing about the winners or later numbers leaves before the last number", () => {
  const r = judgeLotto([e("w", [1, 2, 3, 4, 5, 6]), e("x", [40, 41, 42, 43, 44, 45])], 1, last);
  for (let i = 0; i < 6; i++) {
    const v = publicStage(r, i);
    assert.deepEqual([v.drawn.length, v.done, v.winners], [i, false, []]);
    assert.deepEqual(shownWinners(r, i), []);
    assert.ok(!JSON.stringify(v).includes("pid"));
  }
  assert.deepEqual(publicStage(r, 6).winners, [{ nickname: "n-w", hits: 6 }]);
  assert.deepEqual(shownWinners(r, 6), ["w"]);
});

test("draw: N different people, never more than there are, shown one at a time", () => {
  const people = ["a", "b", "c", "d"].map((pid) => ({ pid, nickname: `n-${pid}` }));
  const r = judgeDraw(people, 3, (n) => Math.floor(Math.random() * n));
  assert.equal(new Set(r.winners.map((w) => w.pid)).size, 3);
  assert.equal(judgeDraw(people, 10, last).winners.length, 4);
  assert.deepEqual(publicStage(r, 0).winners, []);
  assert.equal(publicStage(r, 0).total, 3);
  assert.deepEqual(shownWinners(r, 1), [r.winners[0].pid]);
  assert.deepEqual([publicStage(r, 2).winners.length, publicStage(r, 2).done], [2, false]);
  assert.equal(publicStage(r, 3).done, true);
});

test("draw: everyone is equally likely", () => {
  const people = ["a", "b", "c"].map((pid) => ({ pid, nickname: pid }));
  const wins = { a: 0, b: 0, c: 0 };
  for (let i = 0; i < 3000; i++) wins[judgeDraw(people, 1, (n) => Math.floor(Math.random() * n)).winners[0].pid]++;
  for (const n of Object.values(wins)) assert.ok(n > 850 && n < 1150, JSON.stringify(wins));
});
