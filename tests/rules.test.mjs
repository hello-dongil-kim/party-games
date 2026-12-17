import test from "node:test";
import assert from "node:assert/strict";
import { cleanConfig, durationMs, nickCells, nickOk, cleanNick, NICK_CELLS } from "../src/games/rules.ts";

test("clicker ranks: default, dedupe, sort, drop junk", () => {
  assert.deepEqual(cleanConfig("clicker", undefined, 0), { ranks: [1] });
  assert.deepEqual(cleanConfig("clicker", { ranks: [50, 1, 50, 0, -3, 2.5, "7", 1001] }, 0), { ranks: [1, 50] });
  assert.deepEqual(cleanConfig("clicker", { ranks: "1" }, 0), { ranks: [1] });
  assert.equal(cleanConfig("clicker", { ranks: Array.from({ length: 30 }, (_, i) => i + 1) }, 0).ranks.length, 10);
});

test("number: range defaults to half the players, clamped 20..200", () => {
  assert.deepEqual(cleanConfig("number", {}, 0), { max: 20, seconds: 30 });
  assert.deepEqual(cleanConfig("number", {}, 200), { max: 100, seconds: 30 });
  assert.deepEqual(cleanConfig("number", {}, 900), { max: 200, seconds: 30 });
  assert.deepEqual(cleanConfig("number", { max: 75, seconds: 45 }, 200), { max: 75, seconds: 45 });
  assert.deepEqual(cleanConfig("number", { max: 1, seconds: 9999 }, 200), { max: 100, seconds: 30 });
  assert.deepEqual(cleanConfig("number", null, 200), { max: 100, seconds: 30 });
});

test("durations", () => {
  assert.equal(durationMs("stopwatch", {}), 15_000);
  assert.equal(durationMs("clicker", { ranks: [1] }), 10_000);
  assert.equal(durationMs("number", { max: 50, seconds: 45 }), 45_000);
});

test("nickname width: Hangul and emoji take two cells, Latin and digits one", () => {
  assert.deepEqual(["홍길동님", "가나다라마", "Michael", "WWWWWWWWWW", "홍길동PM", "a b", "🎈"].map(nickCells), [8, 10, 7, 10, 8, 3, 2]);
  assert.ok(nickCells("가나다라마바") > NICK_CELLS && nickCells("WWWWWWWWWWW") > NICK_CELLS && nickCells("마케팅 홍길동") > NICK_CELLS);
  // Counted as people see it: loose jamo are syllables, an accent belongs to its letter, a joined emoji is one.
  assert.deepEqual(["홍길동".normalize("NFD"), "e\u0301e\u0301", "👨‍👩‍👧‍👦", "🏳️‍🌈"].map(nickCells), [6, 2, 2, 2]);
});

test("nickname check: readable, one straight line, within the width", () => {
  assert.equal(cleanNick("  " + "홍길동".normalize("NFD") + " "), "홍길동");
  for (const ok of ["홍길동님", "Michael123", "a b", "🎈", "é"]) assert.ok(nickOk(cleanNick(ok)), ok);
  for (const ok of ["👩🏽‍❤️‍💋‍👨🏿", "👁️‍🗨️🏳️‍🌈", "e\u0301e\u0301"]) assert.ok(nickOk(cleanNick(ok)), ok);
  for (const bad of [Array(20).fill("😀").join("\u200D"), "e" + "\u0301".repeat(8), "a\u0300\u0301\u0302\u0303\u0304", "", "   ", "가나다라마바", "Michael1234", "A\tB", "A\nB", "A\u2028B", "\u202EABC", "A\u200FB", "\u3164", "\u2800", "\u200B"]) assert.ok(!nickOk(cleanNick(bad)), JSON.stringify(bad));
});
