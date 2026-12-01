const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const Fee = require("../src/models/Fee");
const {
  applyFeeReviewDecision,
  refreshFeeTargetRoster,
} = require("../src/controllers/feeController");

// A8: `Fee.resolution` is enforced for new documents only, protecting legacy
// fee records that predate the resolution workflow.
const baseFee = () => ({
  org: new mongoose.Types.ObjectId(),
  title: "Organization Fee",
  amount: 100,
  academicYear: "2026-2027",
  semester: "1st Semester",
  dueDate: new Date("2027-01-01T00:00:00.000Z"),
});

test("a new fee without a resolution fails validation", async () => {
  await assert.rejects(new Fee(baseFee()).validate(), (error) => {
    assert.ok(error.errors.resolution);
    return true;
  });
});

test("a new fee that references a resolution passes the resolution guard", async () => {
  const fee = new Fee({
    ...baseFee(),
    resolution: new mongoose.Types.ObjectId(),
  });

  await fee.validate();
  assert.ok(fee.resolution);
});

test("legacy fees (not new) remain valid without a resolution", async () => {
  const fee = new Fee(baseFee());
  // Simulate a persisted record loaded from the database.
  fee.isNew = false;

  await fee.validate();
  assert.equal(fee.resolution, null);
});

const feeWithPendingDueDate = () => {
  const originalDueDate = new Date("2027-01-01T00:00:00.000Z");
  const requestedDueDate = new Date("2027-02-01T00:00:00.000Z");
  return {
    originalDueDate,
    requestedDueDate,
    fee: {
      dueDate: originalDueDate,
      status: "active",
      approvalStatus: "pending_adviser",
      pendingDueDateChange: {
        dueDate: requestedDueDate,
        previousDueDate: originalDueDate,
        previousApprovalStatus: "approved",
        requestedAt: new Date(),
      },
    },
  };
};

test("approving a due-date change applies the new deadline", () => {
  const { fee, originalDueDate, requestedDueDate } = feeWithPendingDueDate();
  const message = applyFeeReviewDecision(
    fee,
    "Approved",
    "",
    new mongoose.Types.ObjectId(),
    new Date("2026-12-01T00:00:00.000Z"),
  );

  assert.equal(fee.dueDate, requestedDueDate);
  assert.equal(fee.dueDateExtendedFrom, originalDueDate);
  assert.equal(fee.approvalStatus, "approved");
  assert.equal(fee.status, "active");
  assert.equal(fee.pendingDueDateChange, undefined);
  assert.match(message, /approved and applied/);
});

test("rejecting a due-date change keeps the original approved collection", () => {
  const { fee, originalDueDate } = feeWithPendingDueDate();
  const message = applyFeeReviewDecision(
    fee,
    "Rejected",
    "Too late",
    new mongoose.Types.ObjectId(),
  );

  assert.equal(fee.dueDate, originalDueDate);
  assert.equal(fee.approvalStatus, "approved");
  assert.equal(fee.pendingDueDateChange, undefined);
  assert.equal(fee.adviserReview.remarks, "Too late");
  assert.match(message, /original due date was kept/);
});

test("a normal fee review still follows the original approval flow", () => {
  const fee = {
    dueDate: new Date("2027-01-01T00:00:00.000Z"),
    approvalStatus: "pending_adviser",
  };
  applyFeeReviewDecision(fee, "Rejected", "", new mongoose.Types.ObjectId());
  assert.equal(fee.approvalStatus, "rejected");
  assert.equal(fee.pendingDueDateChange, undefined);
});

test("an approved extension adds new targets without dropping existing ones", async () => {
  const org = new mongoose.Types.ObjectId();
  const existingStudent = new mongoose.Types.ObjectId();
  const newStudent = new mongoose.Types.ObjectId();
  const missingStudent = new mongoose.Types.ObjectId();
  const fee = {
    org,
    targetYearLevel: "All",
    targetMembers: [
      { student: existingStudent, email: "old@example.com" },
      { student: missingStudent, email: "missing@example.com" },
    ],
    targetMemberCount: 2,
  };

  const count = await refreshFeeTargetRoster(fee, async (feeOrg, level) => {
    assert.equal(String(feeOrg), String(org));
    assert.equal(level, "All");
    return {
      targetMembers: [
        { student: newStudent, email: "new@example.com" },
        { student: existingStudent, email: "old@example.com" },
      ],
    };
  });

  assert.equal(count, 3);
  assert.equal(fee.targetMemberCount, 3);
  assert.equal(fee.targetMembers.length, 3);
  assert.ok(
    fee.targetMembers.some((member) => String(member.student) === String(newStudent)),
  );
  assert.ok(
    fee.targetMembers.some(
      (member) => String(member.student) === String(missingStudent),
    ),
  );
});
