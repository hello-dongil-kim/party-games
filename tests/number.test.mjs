import test from "node:test";
import assert from "node:assert/strict";
import { judgeNumber, publicReveal, revealTotal } from "../src/games/number.ts";

const e = (pid, value) => ({ pid, nickname: `n-${pid}`, value });
const never = () => assert.fail("random pick must not be used when a unique number exists");

test("nobody submitted", () => {
  const r = judgeNumber([], 10, never);
  assert.deepEqual(r, { max: 10, how: "none", winner: null, steps: [] });
  assert.deepEqual(publicReveal(r, 0), { max: 10, shown: [], done: true, how: "none", winner: null });
});

test("one unique number", () => {
  const r = judgeNumber([e("a", 2), e("b", 2), e("c", 7)], 10, never);
  assert.equal(r.how, "unique");
  assert.deepEqual(r.winner, { pid: "c", nickname: "n-c", number: 7 });
  assert.equal(r.steps.length, 7, "count-up stops at the winning number");
  assert.deepEqual(r.steps[1], { number: 2, count: 2, names: ["n-a", "n-b"] });
  assert.deepEqual(r.steps[2], { number: 3, count: 0, names: [] });
});

test("several unique numbers: the smallest wins, not the first submitted", () => {
  const r = judgeNumber([e("late", 9), e("x", 1), e("y", 1), e("mid", 5), e("low", 3)], 10, never);
  assert.equal(r.winner.pid, "low");
  assert.equal(r.steps.length, 3);
});

test("no unique number: uniform draw among everyone, full count-up plus one draw step", () => {
  const entries = [e("a", 1), e("b", 1), e("c", 4), e("d", 4)];
  const r = judgeNumber(entries, 5, (n) => (assert.equal(n, 4), 2));
  assert.equal(r.how, "draw");
  assert.equal(r.winner.pid, "c");
  assert.equal(r.steps.length, 5);
  assert.equal(revealTotal(r), 6);
});

test("at most 5 names are shown for a crowded number", () => {
  const r = judgeNumber([...Array.from({ length: 8 }, (_, i) => e(`p${i}`, 1)), e("w", 2)], 10, never);
  assert.equal(r.steps[0].count, 8);
  assert.equal(r.steps[0].names.length, 5);
});

test("public view never leaks the winner before the last step", () => {
  const r = judgeNumber([e("a", 1), e("b", 1), e("w", 3)], 10, never);
  for (let i = 0; i < 3; i++) {
    const v = publicReveal(r, i);
    assert.equal(v.done, false);
    assert.equal(v.winner, null);
    assert.equal(v.how, null);
    assert.equal(v.shown.length, i);
    assert.deepEqual(Object.keys(v).sort(), ["done", "how", "max", "shown", "winner"], "no field that hints at where the count-up stops");
    assert.ok(!JSON.stringify(v).includes("n-w"), `step ${i} must not contain the winner's name`);
    assert.ok(!JSON.stringify(v).includes('"pid"'), "pids are never public");
  }
  const end = publicReveal(r, 3);
  assert.deepEqual([end.done, end.how, end.winner], [true, "unique", { nickname: "n-w", number: 3 }]);

  const draw = judgeNumber([e("a", 1), e("b", 1)], 2, () => 1);
  assert.equal(publicReveal(draw, 2).winner, null, "after the last number the drawn winner is still hidden");
  assert.equal(publicReveal(draw, 3).winner.nickname, "n-b");
});
