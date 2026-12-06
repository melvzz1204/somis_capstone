const test = require("node:test");
const assert = require("node:assert/strict");
const {
  parseFineIds,
  getFineTotal,
} = require("../src/util/attendanceFinePayments");

test("parseFineIds accepts arrays, JSON arrays, and comma-separated values", () => {
  assert.deepEqual(parseFineIds(["a", "b", "a"]), ["a", "b"]);
  assert.deepEqual(parseFineIds('["a","b"]'), ["a", "b"]);
  assert.deepEqual(parseFineIds("a, b , c"), ["a", "b", "c"]);
  assert.deepEqual(parseFineIds(""), []);
  assert.deepEqual(parseFineIds(null), []);
});

test("getFineTotal adds every fine amount", () => {
  assert.equal(
    getFineTotal([{ amount: 150 }, { amount: "50.50" }, { amount: null }]),
    200.5,
  );
  assert.equal(getFineTotal([]), 0);
});
