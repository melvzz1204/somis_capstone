const test = require("node:test");
const assert = require("node:assert/strict");

const {
  AUDIENCE_ORG_OFFICERS,
  composeAudienceLabel,
} = require("../src/util/audienceLabel");

test("org officers audience keeps its label", () => {
  assert.equal(
    composeAudienceLabel({ program: AUDIENCE_ORG_OFFICERS }),
    "All Org Officers",
  );
});

test("program and year labels stay readable", () => {
  assert.equal(composeAudienceLabel({ program: "BSIT" }), "All BSIT");
  assert.equal(
    composeAudienceLabel({ program: "BSIT", year: "1st Year" }),
    "BSIT 1st Year",
  );
});
