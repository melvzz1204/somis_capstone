const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const Fee = require("../src/models/Fee");
const {
  applyFeeReviewDecision,
  dedupeRosterByEmail,
  refreshFeeTargetRoster,
  getDuesPlanFromResolution,
  withDuesPlanFields,
  withAcademicPeriodFields,
  canBypassAcademicPeriod,
  getVerifiedPaymentAmount,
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

test("a direct fee requires a dues type", async () => {
  await assert.rejects(
    new Fee({ ...baseFee(), source: "direct" }).validate(),
    (error) => {
      assert.ok(error.errors.duesType);
      return true;
    },
  );
});

test("a direct fee with a dues type passes authorization", async () => {
  const fee = new Fee({
    ...baseFee(),
    source: "direct",
    duesType: new mongoose.Types.ObjectId(),
  });

  await fee.validate();
  assert.ok(fee.duesType);
  assert.equal(fee.resolution, null);
});

test("legacy fees (not new) remain valid without a resolution", async () => {
  const fee = new Fee(baseFee());
  // Simulate a persisted record loaded from the database.
  fee.isNew = false;

  await fee.validate();
  assert.equal(fee.resolution, null);
});

test("a complete dues plan is read from the adopted resolution", () => {
  const plan = getDuesPlanFromResolution({
    activityProposal: {
      requiresFeeCollection: true,
      duesCollectionTitle: "  Intrams 2026  ",
      duesCollectionCategory: " intrams_fee ",
      duesCollectionAmount: "150",
    },
  });

  assert.deepEqual(plan, {
    title: "Intrams 2026",
    category: "intrams_fee",
    amount: 150,
  });
});

test("a resolution without a complete dues plan has no plan", () => {
  assert.equal(
    getDuesPlanFromResolution({
      activityProposal: { requiresFeeCollection: false },
    }),
    null,
  );
  assert.equal(
    getDuesPlanFromResolution({
      activityProposal: {
        requiresFeeCollection: true,
        duesCollectionTitle: "Intrams 2026",
        duesCollectionCategory: "intrams_fee",
        duesCollectionAmount: 0,
      },
    }),
    null,
  );
  assert.equal(
    getDuesPlanFromResolution({
      activityProposal: {
        requiresFeeCollection: true,
        duesCollectionCategory: "intrams_fee",
        duesCollectionAmount: 100,
      },
    }),
    null,
  );
});

test("the dues plan overrides client supplied collection details", () => {
  const body = {
    title: "Client title",
    category: "organization_fee",
    amount: 10,
    dueDate: "2027-01-01",
  };

  assert.deepEqual(
    withDuesPlanFields(body, {
      title: "Intrams 2026",
      category: "intrams_fee",
      amount: 150,
    }),
    {
      ...body,
      title: "Intrams 2026",
      category: "intrams_fee",
      amount: 150,
    },
  );
});

test("without a plan the body is left untouched", () => {
  const body = { title: "Legacy fee", amount: 10 };
  assert.equal(withDuesPlanFields(body, null), body);
});

test("the OVPSAS academic period overrides client supplied values", () => {
  const body = {
    academicYear: "2024-2025",
    semester: "2nd Semester",
    dueDate: "2027-01-01",
  };

  assert.deepEqual(
    withAcademicPeriodFields(body, {
      academicYear: "2026-2027",
      semester: "1st Semester",
    }),
    {
      ...body,
      academicYear: "2026-2027",
      semester: "1st Semester",
    },
  );
});

test("an existing fee period is preserved on update", () => {
  const fee = {
    academicYear: "2026-2027",
    semester: "2nd Semester",
  };

  assert.deepEqual(
    withAcademicPeriodFields(
      {
        academicYear: "2027-2028",
        semester: "1st Semester",
        dueDate: "2027-02-01",
      },
      fee,
    ),
    {
      academicYear: "2026-2027",
      semester: "2nd Semester",
      dueDate: "2027-02-01",
    },
  );
});

test("organization staff can request all academic periods", () => {
  ["treasurer", "org_admin", "adviser"].forEach((role) => {
    assert.equal(
      canBypassAcademicPeriod({
        role,
        isMemberView: false,
        allPeriods: "true",
      }),
      true,
    );
  });
});

test("members and non-staff cannot bypass the active period", () => {
  assert.equal(
    canBypassAcademicPeriod({
      role: "student",
      isMemberView: true,
      allPeriods: "true",
    }),
    false,
  );
  assert.equal(
    canBypassAcademicPeriod({
      role: "treasurer",
      isMemberView: false,
      allPeriods: "false",
    }),
    false,
  );
});

test("only verified payments count as paid", () => {
  assert.equal(
    getVerifiedPaymentAmount({
      status: "VERIFIED",
      claimedAmount: "150.50",
    }),
    150.5,
  );
  assert.equal(
    getVerifiedPaymentAmount({
      status: "PENDING_MANUAL_REVIEW",
      claimedAmount: 150,
    }),
    0,
  );
  assert.equal(getVerifiedPaymentAmount(null), 0);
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

test("a rejected due-date change keeps its review context", () => {
  const { fee, originalDueDate, requestedDueDate } = feeWithPendingDueDate();
  applyFeeReviewDecision(
    fee,
    "Rejected",
    "Too late",
    new mongoose.Types.ObjectId(),
  );

  assert.equal(fee.adviserReview.reviewType, "due_date_change");
  assert.equal(fee.adviserReview.previousDueDate, originalDueDate);
  assert.equal(fee.adviserReview.requestedDueDate, requestedDueDate);
});

test("a normal collection rejection is tagged as a collection review", () => {
  const fee = {
    dueDate: new Date("2027-01-01T00:00:00.000Z"),
    approvalStatus: "pending_adviser",
  };
  applyFeeReviewDecision(fee, "Rejected", "No", new mongoose.Types.ObjectId());

  assert.equal(fee.adviserReview.reviewType, "collection");
  assert.equal(fee.adviserReview.requestedDueDate, undefined);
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

test("duplicate roster emails count once and the officer row wins", () => {
  const roster = [
    { email: "pres@example.com", role: "Member" },
    { email: "pres@example.com", role: "President" },
    { email: "pio@example.com", role: "P.I.O" },
    { email: "member@example.com", role: "Member" },
    { email: "  MEMBER@example.com ", role: "Member" },
    { email: "", role: "Member" },
  ];

  const unique = dedupeRosterByEmail(roster);

  assert.equal(unique.length, 4);
  assert.equal(
    unique.find((member) => member.email === "pres@example.com").role,
    "President",
  );
  assert.equal(
    unique.find((member) => member.email === "member@example.com").email,
    "member@example.com",
  );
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

test("an approved extension recomputes the expected collection", async () => {
  const org = new mongoose.Types.ObjectId();
  const fee = {
    org,
    amount: 100,
    targetYearLevel: "All",
    targetMembers: [
      { student: new mongoose.Types.ObjectId(), email: "a@example.com" },
    ],
    targetMemberCount: 1,
    expectedCollection: 100,
  };

  await refreshFeeTargetRoster(fee, async () => ({
    targetMembers: [
      { student: new mongoose.Types.ObjectId(), email: "a@example.com" },
      { student: new mongoose.Types.ObjectId(), email: "b@example.com" },
    ],
  }));

  assert.equal(fee.targetMemberCount, 2);
  assert.equal(fee.expectedCollection, 200);
});

// Regression: Mongoose exposes `pendingDueDateChange` as an empty object even
// when no request is stored. Treating that as a live request cleared the
// required dueDate on every normal approval and made the save fail.
test("a normal fee with an empty pending-change object keeps its due date", () => {
  const dueDate = new Date("2027-01-01T00:00:00.000Z");
  const fee = {
    dueDate,
    status: "active",
    approvalStatus: "pending_adviser",
    pendingDueDateChange: {},
  };

  const message = applyFeeReviewDecision(
    fee,
    "Approved",
    "",
    new mongoose.Types.ObjectId(),
  );

  assert.equal(fee.dueDate, dueDate);
  assert.equal(fee.status, "active");
  assert.equal(fee.approvalStatus, "approved");
  assert.equal(fee.pendingDueDateChange, undefined);
  assert.match(message, /approved and finalized/);
});

test("rejecting a normal fee with an empty pending-change object uses the normal message", () => {
  const fee = {
    dueDate: new Date("2027-01-01T00:00:00.000Z"),
    approvalStatus: "pending_adviser",
    pendingDueDateChange: {},
  };

  const message = applyFeeReviewDecision(
    fee,
    "Rejected",
    "Incomplete requirements",
    new mongoose.Types.ObjectId(),
  );

  assert.equal(fee.approvalStatus, "rejected");
  assert.match(message, /rejected by the faculty adviser/);
});

test("a hydrated fee without a due-date request can still be approved", async () => {
  const fee = Fee.hydrate({
    _id: new mongoose.Types.ObjectId(),
    ...baseFee(),
    resolution: new mongoose.Types.ObjectId(),
    approvalStatus: "pending_adviser",
  });
  // Guard the Mongoose behavior this regression depends on.
  assert.equal(Boolean(fee.pendingDueDateChange), true);
  const originalDueDate = fee.dueDate;

  const message = applyFeeReviewDecision(
    fee,
    "Approved",
    "",
    new mongoose.Types.ObjectId(),
  );

  assert.equal(fee.dueDate, originalDueDate);
  assert.equal(fee.approvalStatus, "approved");
  await fee.validate();
  assert.match(message, /approved and finalized/);
});
