import test from "node:test";
import assert from "node:assert/strict";

import { getAcademicPeriodDateRange } from "../src/util/academicPeriod.js";

test("missing periods do not throw", () => {
  assert.equal(getAcademicPeriodDateRange(null), null);
  assert.equal(getAcademicPeriodDateRange(undefined), null);
  assert.equal(getAcademicPeriodDateRange({ academicYear: "2026-2027" }), null);
});

test("semester date ranges cover the right months", () => {
  const first = getAcademicPeriodDateRange({
    academicYear: "2026-2027",
    semester: "1st Semester",
  });
  assert.equal(first.start.toISOString().slice(0, 10), "2026-08-01");
  assert.equal(first.end.toISOString().slice(0, 10), "2027-01-01");

  const second = getAcademicPeriodDateRange({
    academicYear: "2026-2027",
    semester: "2nd Semester",
  });
  assert.equal(second.start.toISOString().slice(0, 10), "2027-01-01");
  assert.equal(second.end.toISOString().slice(0, 10), "2027-06-01");
});
