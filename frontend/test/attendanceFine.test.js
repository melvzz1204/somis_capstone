import test from "node:test";
import assert from "node:assert/strict";

import { formatAttendanceFineReason } from "../src/util/attendanceFine.js";

test("formats the reason from the stored missed checkpoint count", () => {
  assert.equal(
    formatAttendanceFineReason(
      "Missed 4 attendance checkpoints from Salatagan",
      4,
    ),
    "Missed 4 checkpoints",
  );
  assert.equal(formatAttendanceFineReason("", 1), "Missed 1 checkpoint");
});

test("parses a legacy reason when the checkpoint count is missing", () => {
  assert.equal(
    formatAttendanceFineReason(
      "Missed 3 attendance checkpoints from General Assembly",
    ),
    "Missed 3 checkpoints",
  );
});
