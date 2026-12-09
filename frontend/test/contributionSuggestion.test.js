import test from "node:test";
import assert from "node:assert/strict";

import { computeSuggestedContribution } from "../src/util/contributionSuggestion.js";

test("splits the remaining budget across the target students", () => {
  const result = computeSuggestedContribution({
    budget: 50000,
    otherFunding: 10000,
    targetCount: 80,
  });

  assert.equal(result.required, 40000);
  assert.equal(result.rate, 500);
  assert.equal(result.projected, 40000);
  assert.equal(result.surplus, 0);
});

test("rounds the rate up so the collection covers the gap", () => {
  const result = computeSuggestedContribution({
    budget: 10000,
    otherFunding: 0,
    targetCount: 3,
  });

  assert.equal(result.rate, 3333.34);
  assert.equal(result.projected, 10000.02);
  assert.equal(result.surplus, 0.02);
});

test("returns zero when other funding already covers the budget", () => {
  const result = computeSuggestedContribution({
    budget: 10000,
    otherFunding: 12000,
    targetCount: 50,
  });

  assert.equal(result.required, 0);
  assert.equal(result.rate, 0);
  assert.equal(result.projected, 0);
});

test("returns zero when there are no target students", () => {
  const result = computeSuggestedContribution({
    budget: 10000,
    otherFunding: 0,
    targetCount: 0,
  });

  assert.equal(result.targetCount, 0);
  assert.equal(result.rate, 0);
});
