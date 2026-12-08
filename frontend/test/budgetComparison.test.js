import test from "node:test";
import assert from "node:assert/strict";

import { compareFundingToBudget } from "../src/util/budgetComparison.js";

test("no expected budget means no comparison", () => {
  assert.deepEqual(
    compareFundingToBudget({
      expectedBudget: 0,
      duesExpected: 0,
      totalFunding: 5000,
    }),
    { status: "none", gap: 0, duesGap: 0 },
  );
});

test("total funding below the expected budget is a warning gap", () => {
  assert.deepEqual(
    compareFundingToBudget({
      expectedBudget: 10000,
      duesExpected: 6000,
      totalFunding: 8000,
    }),
    { status: "below", gap: 2000, duesGap: 4000 },
  );
});

test("dues below the budget but covered by other sources is not a warning", () => {
  assert.deepEqual(
    compareFundingToBudget({
      expectedBudget: 10000,
      duesExpected: 6000,
      totalFunding: 10000,
    }),
    { status: "covered", gap: 0, duesGap: 4000 },
  );
});

test("dues and total funding meeting the budget are reported as met", () => {
  assert.deepEqual(
    compareFundingToBudget({
      expectedBudget: 10000,
      duesExpected: 12000,
      totalFunding: 12000,
    }),
    { status: "met", gap: 0, duesGap: 0 },
  );
});

test("money values are rounded to two decimals", () => {
  assert.deepEqual(
    compareFundingToBudget({
      expectedBudget: 1000.01,
      duesExpected: 999.99,
      totalFunding: 1000,
    }),
    { status: "below", gap: 0.01, duesGap: 0.02 },
  );
});
