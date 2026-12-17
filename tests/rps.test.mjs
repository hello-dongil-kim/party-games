import test from "node:test";
import assert from "node:assert/strict";
import { MAX_BOUTS, beats, handAt, judgeBout, publicRps } from "../src/games/rps.ts";

const e = (pid, ...hands) => ({ pid, nickname: `n-${pid}`, value: hands.reduce((s, h, i) => s + h * 4 ** i, 0) });
/** A pick that returns the queued values in turn. */
const seq = (...v) => () => v.shift() ?? 0;

test("who beats whom", () => {
  assert.deepEqual([beats(2, 1), beats(3, 2), beats(1, 3)], [true, true, true]);
  assert.deepEqual([beats(1, 2), beats(1, 1), beats(0, 3), beats(4, 3)], [false, false, false, false]);
  assert.deepEqual([handAt(e("a", 3, 1, 2).value, 0), handAt(e("a", 3, 1, 2).value, 2), handAt(e("a", 3).value, 1)], [3, 2, 0]);
});

test("nobody played", () => {
  assert.deepEqual(judgeBout(null, [e("a")], seq()), { hands: [], redo: [], alive: [], counts: [0], winner: null, done: true });
});

test("only winners stay, until one is left", () => {
  // Stage shows 가위(1): 바위(2) wins. a, b stay; c ties, d loses, x never played.
  const r = judgeBout(null, [e("a", 2), e("b", 2), e("c", 1), e("d", 3), e("x")], seq(0));
  assert.deepEqual(r, { hands: [1], redo: [], alive: ["a", "b"], counts: [4, 2], winner: null, done: false });
  assert.deepEqual(publicRps(r, 5), { hands: [1], redo: [], counts: [4, 2], winner: null, done: false, at: 5 });
  // Bout 2, stage shows 보(3): a's 가위 wins. A stranger's hand does not count.
  const r2 = judgeBout(r, [e("a", 2, 1), e("b", 2, 2), e("z", 0, 1)], seq(2));
  assert.deepEqual(r2, { hands: [1, 3], redo: [], alive: ["a"], counts: [4, 2, 1], winner: { pid: "a", nickname: "n-a" }, done: true });
});

test("a bout nobody wins is played again by the same people", () => {
  // Stage shows 바위(2): a and b lose, c ties. Nobody is out.
  const r = judgeBout(null, [e("a", 1), e("b", 1), e("c", 2)], seq(1));
  assert.deepEqual(r, { hands: [2], redo: [0], alive: ["a", "b", "c"], counts: [3, 3], winner: null, done: false });
  // Again, stage shows 가위(1): only c's 바위 wins. b did not play this time and is out like any loser.
  const r2 = judgeBout(r, [e("a", 1, 3), e("b", 1), e("c", 2, 2)], seq(0));
  assert.deepEqual([r2.redo, r2.alive, r2.winner?.pid, r2.done], [[0], ["c"], "c", true]);
  // A single player still has to beat the stage.
  const solo = judgeBout(null, [e("a", 1)], seq(1));
  assert.deepEqual([solo.done, solo.alive, solo.redo], [false, ["a"], [0]]);
});

test("if everyone left has walked away, the game ends without a winner", () => {
  const r = judgeBout(null, [e("a", 2), e("b", 2), e("c", 1)], seq(0));
  const r2 = judgeBout(r, [e("a", 2), e("b", 2)], seq());
  assert.deepEqual([r2.done, r2.winner, r2.hands], [true, null, [1]]);
});

test("a game that will not end is settled by lot before the stored number runs out of room", () => {
  let r = judgeBout(null, [e("a", 1), e("b", 1)], seq(1)); // both lose: replay, for ever
  for (let i = 1; i < MAX_BOUTS; i++) r = judgeBout(r, [e("a", ...Array(i + 1).fill(1)), e("b", ...Array(i + 1).fill(1))], seq(1));
  assert.deepEqual([r.hands.length, r.done], [MAX_BOUTS, false]);
  assert.equal(handAt(e("a", ...Array(MAX_BOUTS).fill(3)).value, MAX_BOUTS - 1), 3, "every bout still reads back exactly");
  const all = (pid) => e(pid, ...Array(MAX_BOUTS + 1).fill(1));
  const before = r;
  r = judgeBout(r, [all("a"), all("b")], seq(1));
  assert.deepEqual([r.done, r.winner.pid, r.hands.length, r.counts.at(-1)], [true, "b", MAX_BOUTS, 1]);
  const gone = judgeBout(before, [all("a"), e("b", ...Array(MAX_BOUTS).fill(1))], () => 0);
  assert.equal(gone.winner.pid, "a", "whoever showed no hand in the last bout is not in the lot");
});
