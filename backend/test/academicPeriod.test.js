const test = require("node:test");
const assert = require("node:assert/strict");

const {
  getAutomaticAcademicPeriod,
  getEffectiveAcademicPeriod,
  getAcademicPeriodFilter,
  getAcademicPeriodDateRange,
  finalizeAcademicPeriodCatalog,
  isValidAcademicYear,
} = require("../src/util/academicPeriod");

const date = (value) => new Date(`${value}T12:00:00.000Z`);

test("automatic mode maps August through December to first semester", () => {
  assert.deepEqual(getAutomaticAcademicPeriod(date("2026-08-15")), {
    academicYear: "2026-2027",
    semester: "1st Semester",
  });
  assert.deepEqual(getAutomaticAcademicPeriod(date("2026-12-15")), {
    academicYear: "2026-2027",
    semester: "1st Semester",
  });
});

test("automatic mode maps January through May to second semester", () => {
  assert.deepEqual(getAutomaticAcademicPeriod(date("2027-01-15")), {
    academicYear: "2026-2027",
    semester: "2nd Semester",
  });
  assert.deepEqual(getAutomaticAcademicPeriod(date("2027-05-15")), {
    academicYear: "2026-2027",
    semester: "2nd Semester",
  });
});

test("June and July use the upcoming academic year first semester", () => {
  assert.deepEqual(getAutomaticAcademicPeriod(date("2027-06-15")), {
    academicYear: "2027-2028",
    semester: "1st Semester",
  });
});

test("valid manual configuration overrides the calendar", () => {
  assert.deepEqual(
    getEffectiveAcademicPeriod(
      {
        academicPeriod: {
          academicYear: "2025-2026",
          semester: "Summer",
          mode: "manual",
        },
      },
      date("2027-01-15"),
    ),
    {
      academicYear: "2025-2026",
      semester: "Summer",
      mode: "manual",
      source: "admin",
      updatedAt: null,
    },
  );
});

test("academic years must contain consecutive years", () => {
  assert.equal(isValidAcademicYear("2025-2026"), true);
  assert.equal(isValidAcademicYear("2025-2027"), false);
  assert.equal(isValidAcademicYear("2025/2026"), false);
});

test("academic period filter preserves the selected year and semester", () => {
  assert.deepEqual(
    getAcademicPeriodFilter({
      academicYear: "2029-2030",
      semester: "1st Semester",
      mode: "manual",
    }),
    { academicYear: "2029-2030", semester: "1st Semester" },
  );
});

test("legacy transaction date ranges are isolated by academic term", () => {
  assert.deepEqual(
    getAcademicPeriodDateRange({
      academicYear: "2029-2030",
      semester: "1st Semester",
    }),
    {
      start: new Date("2029-08-01T00:00:00.000Z"),
      end: new Date("2030-01-01T00:00:00.000Z"),
    },
  );
  assert.deepEqual(
    getAcademicPeriodDateRange({
      academicYear: "2029-2030",
      semester: "2nd Semester",
    }),
    {
      start: new Date("2030-01-01T00:00:00.000Z"),
      end: new Date("2030-06-01T00:00:00.000Z"),
    },
  );
});

test("annual period buckets do not duplicate a year with semesters", () => {
  const result = finalizeAcademicPeriodCatalog([
    {
      academicYear: "2026-2027",
      semester: "1st Semester",
      counts: { fees: 1, transactions: 0, documents: 0 },
    },
    {
      academicYear: "2026-2027",
      semester: "",
      counts: { fees: 0, transactions: 0, documents: 1 },
    },
    {
      academicYear: "2025-2026",
      semester: "",
      counts: { fees: 0, transactions: 0, documents: 1 },
    },
  ]);

  assert.equal(result.length, 2);
  assert.equal(
    result.some(
      (period) =>
        period.academicYear === "2026-2027" && !period.semester,
    ),
    false,
  );
  const annual = result.find(
    (period) => period.academicYear === "2025-2026",
  );
  assert.equal(annual.annual, true);
});

test("period catalog removes exact duplicate period buckets", () => {
  const result = finalizeAcademicPeriodCatalog([
    { academicYear: "2026-2027", semester: "1st Semester" },
    { academicYear: "2026-2027", semester: "1st Semester" },
  ]);

  assert.equal(result.length, 1);
  assert.equal(result[0].annual, false);
});
