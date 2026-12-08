import test from "node:test";
import assert from "node:assert/strict";

import {
  COLLECTION_REASONS,
  formatCollectionReason,
} from "../src/util/collectionReasons.js";

test("the collection reasons list the three common options", () => {
  assert.deepEqual(COLLECTION_REASONS, [
    "Annual Membership Fee",
    "Project Funding",
    "Organization Operations",
  ]);
});

test("a common reason is shown as stored", () => {
  assert.equal(
    formatCollectionReason({ duesCollectionReason: "Project Funding" }),
    "Project Funding",
  );
});

test("Others shows the typed reason", () => {
  assert.equal(
    formatCollectionReason({
      duesCollectionReason: "Others",
      duesCollectionReasonOther: "Fine collection",
    }),
    "Fine collection",
  );
});

test("Others without a typed reason falls back to the label", () => {
  assert.equal(
    formatCollectionReason({ duesCollectionReason: "Others" }),
    "Others",
  );
});

test("an empty reason formats to an empty string", () => {
  assert.equal(formatCollectionReason({}), "");
  assert.equal(formatCollectionReason(null), "");
});
