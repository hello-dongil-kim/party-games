import test from "node:test";
import assert from "node:assert/strict";
import { MAX_REMATCHES, addStop, judgeDouble, publicDouble, score, stopsOf } from "../src/games/double.ts";

/** A player whose stops in `bout` were at the given hundredths of a second. */
const e = (pid, bout, ...cs) => ({ pid, nickname: `n-${pid}`, value: cs.reduce((v, c) => addStop(v, bout, c * 10), null) ?? 0 });
const seq = (...v) => () => v.shift() ?? 0;

test("two stops, last digits multiplied", () => {
  let v = addStop(null, 0, 3184); // 3.18 s
  assert.deepEqual(stopsOf(v, 0), [318]);
  assert.equal(score(stopsOf(v, 0)), 0, "one stop scores nothing");
  v = addStop(v, 0, 7629);
  assert.deepEqual([stopsOf(v, 0), score(stopsOf(v, 0))], [[318, 762], 16]);
  assert.equal(addStop(v, 0, 9000), null, "a third stop is refused");
  assert.deepEqual(stopsOf(v, 1), [], "a value from another bout holds no stops");
  assert.deepEqual(stopsOf(addStop(v, 1, 0), 1), [0], "the next bout starts clean, and a stop at 0.00 still counts");
  assert.deepEqual(stopsOf(addStop(addStop(null, 5, 29999), 5, 30000), 5), [2999, 3000]);
});

test("nobody stopped twice", () => {
  const none = { bouts: [], alive: [], winner: null, lot: false, done: true };
  assert.deepEqual(judgeDouble(null, [], seq()), none);
  assert.deepEqual(judgeDouble(null, [e("a", 0, 109)], seq()), none, "one stop is no record, even alone");
});

test("a single best score wins at once", () => {
  // a: 9×9 = 81, b: 8×9 = 72, c pressed once and is not ranked.
  const r = judgeDouble(null, [e("a", 0, 109, 219), e("b", 0, 108, 219), e("c", 0, 109)], seq());
  assert.deepEqual(r, {
    bouts: [{ top: 81, players: 2, tied: 1, names: [{ nickname: "n-a", stops: [109, 219] }] }],
    alive: ["a"], winner: { pid: "a", nickname: "n-a" }, lot: false, done: true,
  });
  assert.deepEqual(publicDouble(r, 7), { bouts: r.bouts, winner: "n-a", lot: false, done: true, at: 7 });
});

test("those tied for first play again; the rest only watch", () => {
  const r = judgeDouble(null, [e("a", 0, 109, 219), e("b", 0, 209, 309), e("c", 0, 101, 201)], seq());
  assert.deepEqual([r.alive, r.done, r.bouts[0].top, r.bouts[0].tied], [["a", "b"], false, 81, 2]);
  // Rematch: c's presses do not count, b stopped once only. a wins with 2×0 = 0, as the only one with a record.
  const r2 = judgeDouble(r, [e("a", 1, 102, 200), e("b", 1, 209), e("c", 1, 109, 209)], seq());
  assert.deepEqual([r2.winner?.pid, r2.done, r2.bouts[1]], ["a", true, { top: 0, players: 1, tied: 1, names: [{ nickname: "n-a", stops: [102, 200] }] }]);
});

test("all zeros is a tie like any other: same people again", () => {
  const r = judgeDouble(null, [e("a", 0, 100, 205), e("b", 0, 107, 210)], seq());
  assert.deepEqual([r.alive, r.done, r.bouts[0].top], [["a", "b"], false, 0]);
  // If then nobody stops twice, the game ends without a winner.
  const r2 = judgeDouble(r, [e("a", 0, 100, 205), e("b", 1, 107)], seq());
  assert.deepEqual([r2.done, r2.winner, r2.bouts.length], [true, null, 1]);
});

test("a tie that will not break is settled by lot", () => {
  let r = null;
  for (let b = 0; b < MAX_REMATCHES; b++) r = judgeDouble(r, [e("a", b, 109, 209), e("b", b, 119, 229)], seq());
  assert.deepEqual([r.bouts.length, r.done], [MAX_REMATCHES, false]);
  const last = judgeDouble(r, [e("a", MAX_REMATCHES, 109, 209), e("b", MAX_REMATCHES, 119, 229)], seq(1));
  assert.deepEqual([last.done, last.lot, last.winner.pid, last.alive, last.bouts.at(-1).tied], [true, true, "b", ["b"], 2]);
  // Someone who did not play the last rematch is not in the hat.
  const solo = judgeDouble(r, [e("a", MAX_REMATCHES, 100, 200), e("b", 0, 119, 229)], seq(1));
  assert.deepEqual([solo.lot, solo.winner.pid], [false, "a"]);
});
