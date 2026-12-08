const test = require("node:test");
const assert = require("node:assert/strict");

const { normalizeFeeFields } = require("../src/controllers/feeController");

const baseBody = (overrides = {}) => ({
  title: "Membership Fee",
  category: "membership_fee",
  amount: 150,
  academicYear: "2026 - 2027",
  semester: "1st Semester",
  targetYearLevel: "All",
  dueDate: "2026-12-31",
  description: "",
  ...overrides,
});

test("a dues collection defaults to not requiring clearance", () => {
  const fields = normalizeFeeFields(baseBody());

  assert.equal(fields.requiresClearance, false);
});

test("a clearance requirement flag is preserved", () => {
  assert.equal(
    normalizeFeeFields(baseBody({ requiresClearance: true })).requiresClearance,
    true,
  );
  assert.equal(
    normalizeFeeFields(baseBody({ requiresClearance: "true" }))
      .requiresClearance,
    true,
  );
});

test("a non-true clearance flag stays off", () => {
  assert.equal(
    normalizeFeeFields(baseBody({ requiresClearance: false }))
      .requiresClearance,
    false,
  );
  assert.equal(
    normalizeFeeFields(baseBody({ requiresClearance: "false" }))
      .requiresClearance,
    false,
  );
});
