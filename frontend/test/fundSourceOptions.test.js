import test from "node:test";
import assert from "node:assert/strict";

import {
  COMMON_FUND_SOURCES,
  buildSourceSuggestions,
} from "../src/util/fundSourceOptions.js";

test("lists the common sources with Others last", () => {
  assert.deepEqual(
    buildSourceSuggestions("").map((item) => item.name),
    ["Donation", "Sponsor", "Fundraiser", "Others"],
  );
  assert.deepEqual(COMMON_FUND_SOURCES, [
    "Donation",
    "Sponsor",
    "Fundraiser",
  ]);
});

test("filters the common sources as the secretary types", () => {
  assert.deepEqual(
    buildSourceSuggestions("don").map((item) => item.name),
    ["Donation"],
  );
  assert.deepEqual(
    buildSourceSuggestions("spon").map((item) => item.name),
    ["Sponsor"],
  );
  assert.deepEqual(
    buildSourceSuggestions("FUND").map((item) => item.name),
    ["Fundraiser"],
  );
});

test("Others stays available while the typed text matches it", () => {
  assert.deepEqual(
    buildSourceSuggestions("oth").map((item) => item.name),
    ["Others"],
  );
  assert.deepEqual(
    buildSourceSuggestions("the").map((item) => item.name),
    [],
  );
});

test("common sources keep their kind so the row can set the name", () => {
  const [donation] = buildSourceSuggestions("donation");
  assert.equal(donation.kind, "common");
  assert.equal(donation.name, "Donation");
  assert.equal(donation.key, "common-donation");
});
