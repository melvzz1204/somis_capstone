import test from "node:test";
import assert from "node:assert/strict";

import { buildResolutionTitle } from "../src/util/resolutionTitle.js";

test("resolution titles use the Program / Service plus RESOLUTION", () => {
  assert.equal(buildResolutionTitle("CICSSO Week"), "CICSSO WEEK RESOLUTION");
  assert.equal(
    buildResolutionTitle("Community Outreach"),
    "COMMUNITY OUTREACH RESOLUTION",
  );
});

test("an existing RESOLUTION suffix is not duplicated", () => {
  assert.equal(
    buildResolutionTitle("CICSSO Week Resolution"),
    "CICSSO WEEK RESOLUTION",
  );
  assert.equal(buildResolutionTitle("Resolution"), "RESOLUTION");
});

test("extra whitespace is collapsed and empty input stays empty", () => {
  assert.equal(
    buildResolutionTitle("  CICSSO   Week  "),
    "CICSSO WEEK RESOLUTION",
  );
  assert.equal(buildResolutionTitle(""), "");
  assert.equal(buildResolutionTitle(null), "");
});

test("long titles are trimmed to 200 characters and keep the suffix", () => {
  const title = buildResolutionTitle("A".repeat(250));

  assert.equal(title.length, 200);
  assert.ok(title.endsWith(" RESOLUTION"));
});
