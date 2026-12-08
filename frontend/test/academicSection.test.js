import test from "node:test";
import assert from "node:assert/strict";

import {
  applySectionPrefix,
  formatSection,
  formatSectionInput,
  getProgramAcronym,
  getSectionPrefix,
  normalizeSection,
} from "../src/util/academicSection.js";

test("program acronyms come from the program name", () => {
  assert.equal(getProgramAcronym("BS Information Technology"), "BSIT");
  assert.equal(getProgramAcronym("BSIT"), "BSIT");
});

test("sections normalize to PROGRAM-YEARLETTER", () => {
  assert.equal(normalizeSection("BSIT 1A"), "BSIT-1A");
  assert.equal(normalizeSection("bsit - 2 b"), "BSIT-2B");
  assert.equal(normalizeSection("BSIT-3C", "BS Information Technology"), "BSIT-3C");
  assert.equal(normalizeSection("BSIS 4A"), "BSIS-4A");
});

test("a bare letter uses the program and year level", () => {
  assert.equal(
    normalizeSection("A", "BS Information Technology", "1st Year"),
    "BSIT-1A",
  );
  assert.equal(normalizeSection("3C", "BSIS", "3rd Year"), "BSIS-3C");
});

test("the year written in the section wins over the year level", () => {
  assert.equal(
    normalizeSection("BSIT 3A", "BS Information Technology", "4th Year"),
    "BSIT-3A",
  );
});

test("sections without a letter stay PROGRAM-YEAR", () => {
  assert.equal(normalizeSection("BSIT - 1"), "BSIT-1");
  assert.equal(normalizeSection("BSIT 1", "BSIT", "1st Year"), "BSIT-1");
});

test("live input formatting cleans spacing as you type", () => {
  assert.equal(formatSectionInput("bsit 1a"), "BSIT-1A");
  assert.equal(formatSectionInput("bsit1"), "BSIT-1");
  assert.equal(formatSectionInput("bsit - 1"), "BSIT-1");
  assert.equal(formatSectionInput("A"), "A");
});

test("prefix helpers produce the canonical shape", () => {
  assert.equal(getSectionPrefix("BS Information Technology", "2nd Year"), "BSIT-2");
  assert.equal(applySectionPrefix("A", "BSIT-1"), "BSIT-1A");
  assert.equal(applySectionPrefix("BSIT - 1A", "BSIS-2"), "BSIS-2A");
});

test("formatSection keeps a value readable for legacy records", () => {
  assert.equal(formatSection("BSIT 3A"), "BSIT-3A");
  assert.equal(formatSection("Section B", "BSIT", "1st Year"), "BSIT-1B");
});
