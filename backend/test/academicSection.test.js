const test = require("node:test");
const assert = require("node:assert/strict");

const {
  getProgramAcronym,
  getSectionPrefix,
  normalizeSection,
} = require("../src/util/academicSection");

test("backend section normalizer matches the frontend format", () => {
  assert.equal(getProgramAcronym("BS Information Technology"), "BSIT");
  assert.equal(normalizeSection("BSIT 1A"), "BSIT-1A");
  assert.equal(normalizeSection("bsit - 2 b"), "BSIT-2B");
  assert.equal(normalizeSection("A", "BSIT", "1st Year"), "BSIT-1A");
  assert.equal(normalizeSection("3C", "BSIS", "3rd Year"), "BSIS-3C");
  assert.equal(normalizeSection("BSIT 3A", "BSIT", "4th Year"), "BSIT-3A");
  assert.equal(normalizeSection("BSIT - 1"), "BSIT-1");
});

test("backend prefix helper returns PROGRAM-YEAR", () => {
  assert.equal(getSectionPrefix("BS Information Technology", "2nd Year"), "BSIT-2");
});
