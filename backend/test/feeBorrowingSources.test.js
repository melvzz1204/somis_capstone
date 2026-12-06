const test = require("node:test");
const assert = require("node:assert/strict");

const {
  isBorrowingSourceEligible,
  toBorrowingSourceSummary,
} = require("../src/controllers/feeController");

const future = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
const past = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

const baseFee = (overrides = {}) => ({
  _id: "fee-1",
  title: "CICSSO Intrams Fee",
  amount: 480,
  targetMemberCount: 406,
  expectedCollection: 194880,
  status: "active",
  approvalStatus: "approved",
  dueDate: future,
  treasurerArchived: false,
  ...overrides,
});

test("an active approved future collection is an eligible borrowing source", () => {
  assert.equal(isBorrowingSourceEligible(baseFee()), true);
});

test("archived and closed collections are not eligible", () => {
  assert.equal(isBorrowingSourceEligible(baseFee({ status: "archived" })), false);
  assert.equal(isBorrowingSourceEligible(baseFee({ status: "closed" })), false);
});

test("treasurer-archived, pending, and rejected collections are not eligible", () => {
  assert.equal(
    isBorrowingSourceEligible(baseFee({ treasurerArchived: true })),
    false,
  );
  assert.equal(
    isBorrowingSourceEligible(baseFee({ approvalStatus: "pending_adviser" })),
    false,
  );
  assert.equal(
    isBorrowingSourceEligible(baseFee({ approvalStatus: "rejected" })),
    false,
  );
});

test("past-due collections are not eligible", () => {
  assert.equal(isBorrowingSourceEligible(baseFee({ dueDate: past })), false);
});

test("legacy collections without an approval field stay eligible", () => {
  assert.equal(
    isBorrowingSourceEligible(baseFee({ approvalStatus: undefined })),
    true,
  );
});

test("toBorrowingSourceSummary returns aggregate borrowing amounts", () => {
  const summary = toBorrowingSourceSummary(baseFee(), {
    verifiedAmount: 12000.456,
    postedExpenses: 2000,
    outstandingBorrowings: 1500,
    availableAmount: 8500.456,
  });

  assert.deepEqual(summary, {
    _id: "fee-1",
    title: "CICSSO Intrams Fee",
    amount: 480,
    targetMemberCount: 406,
    expectedCollection: 194880,
    collectedAmount: 12000.46,
    availableForBorrowing: 8500.46,
  });
});

test("toBorrowingSourceSummary falls back to target count times amount", () => {
  const summary = toBorrowingSourceSummary(
    baseFee({
      targetMemberCount: 0,
      targetMembers: [{}, {}, {}],
      expectedCollection: 0,
    }),
    { verifiedAmount: 100, availableAmount: 100 },
  );

  assert.equal(summary.targetMemberCount, 3);
  assert.equal(summary.expectedCollection, 1440);
});
