const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const Fee = require("../src/models/Fee");

test("a closed dues collection stores its audit fields", async () => {
  const closedAt = new Date();
  const closedBy = new mongoose.Types.ObjectId();

  const fee = new Fee({
    org: new mongoose.Types.ObjectId(),
    title: "Closed Collection",
    amount: 100,
    source: "direct",
    duesType: new mongoose.Types.ObjectId(),
    academicYear: "2026 - 2027",
    semester: "1st Semester",
    dueDate: new Date(Date.now() + 24 * 60 * 60 * 1000),
    status: "closed",
    treasurerArchived: true,
    closedAt,
    closedBy,
  });

  await fee.validate();

  assert.equal(fee.status, "closed");
  assert.equal(fee.treasurerArchived, true);
  assert.equal(fee.closedAt.getTime(), closedAt.getTime());
  assert.equal(String(fee.closedBy), String(closedBy));
});
