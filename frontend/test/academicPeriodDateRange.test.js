import test from "node:test";
import assert from "node:assert/strict";

import {
  getAcademicPeriodDateRange,
  getPeriodState,
  getVisibleAcademicPeriods,
  isPeriodReadOnly,
} from "../src/util/academicPeriod.js";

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

test("annual period entries are hidden when the year already has semesters", () => {
  const periods = [
    { academicYear: "2026-2027", semester: "1st Semester" },
    { academicYear: "2026-2027", semester: "" },
    { academicYear: "2025-2026", semester: "" },
  ];

  const visible = getVisibleAcademicPeriods(periods);

  assert.equal(visible.length, 2);
  assert.equal(
    visible.some(
      (period) =>
        period.academicYear === "2026-2027" && !period.semester,
    ),
    false,
  );
  assert.equal(
    visible.some(
      (period) => period.academicYear === "2025-2026" && !period.semester,
    ),
    true,
  );
});

test("selected annual period stays visible in a stale catalog", () => {
  const periods = [
    { academicYear: "2026-2027", semester: "1st Semester" },
    { academicYear: "2026-2027", semester: "" },
  ];

  const visible = getVisibleAcademicPeriods(periods, {
    academicYear: "2026-2027",
    semester: "",
  });

  assert.equal(visible.length, 2);
});

test("visible period options remove exact duplicates", () => {
  const visible = getVisibleAcademicPeriods([
    { academicYear: "2026-2027", semester: "1st Semester" },
    { academicYear: "2026-2027", semester: "1st Semester" },
  ]);

  assert.equal(visible.length, 1);
});

test("same-year earlier semester is closed, past year is archived", () => {
  const active = {
    academicYear: "2026-2027",
    semester: "2nd Semester",
  };

  assert.equal(
    getPeriodState(
      { academicYear: "2026-2027", semester: "2nd Semester" },
      active,
    ),
    "current",
  );
  assert.equal(
    getPeriodState(
      { academicYear: "2026-2027", semester: "1st Semester" },
      active,
    ),
    "closed",
  );
  assert.equal(
    getPeriodState(
      { academicYear: "2025-2026", semester: "2nd Semester" },
      active,
    ),
    "archived",
  );
  assert.equal(
    getPeriodState(
      { academicYear: "2026-2027", semester: "Summer" },
      active,
    ),
    "upcoming",
  );
});

test("closed and archived periods are read-only", () => {
  const active = {
    academicYear: "2026-2027",
    semester: "2nd Semester",
  };

  assert.equal(
    isPeriodReadOnly(
      { academicYear: "2026-2027", semester: "1st Semester" },
      active,
    ),
    true,
  );
  assert.equal(
    isPeriodReadOnly(
      { academicYear: "2025-2026", semester: "1st Semester" },
      active,
    ),
    true,
  );
  assert.equal(
    isPeriodReadOnly(
      { academicYear: "2026-2027", semester: "2nd Semester" },
      active,
    ),
    false,
  );
});
