const test = require("node:test");
const assert = require("node:assert/strict");

const {
  normalizeTransaction,
} = require("../src/controllers/transactionController");

const fundingFeeId = "64b7f9c2f1a2b3c4d5e6f7a8";

const baseBody = (overrides = {}) => ({
  title: "General Assembly Refreshments",
  type: "expense",
  category: "Events & Logistics",
  amount: "1500.00",
  date: "2026-12-08",
  fundingFeeId,
  reference: "OR-9901",
  ...overrides,
});

test("an expense with a reference/OR number is accepted", () => {
  const fields = normalizeTransaction(baseBody());

  assert.ok(fields);
  assert.equal(fields.reference, "OR-9901");
});

test("an expense without a reference/OR number is rejected", () => {
  assert.equal(normalizeTransaction(baseBody({ reference: "" })), null);
  assert.equal(normalizeTransaction(baseBody({ reference: "   " })), null);
  assert.equal(
    normalizeTransaction(baseBody({ reference: undefined })),
    null,
  );
});

test("a reference/OR number is trimmed", () => {
  const fields = normalizeTransaction(baseBody({ reference: "  OR-1234  " }));

  assert.ok(fields);
  assert.equal(fields.reference, "OR-1234");
});
