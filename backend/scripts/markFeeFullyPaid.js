require("dotenv").config();

const mongoose = require("mongoose");
const Fee = require("../src/models/Fee");
const Payment = require("../src/models/Payment");
const User = require("../src/models/User");
const StudentProfile = require("../src/models/studentProfile");
const { getPaymentFeeAllocations } = require("../src/util/paymentAllocations");

// Dummy-data helper for testing a fully paid dues collection. It creates one
// VERIFIED cash payment for every target member of the named fee that does not
// already have a verified or pending payment. Re-running it is safe because
// already-paid members are skipped.
//
// It also links target snapshots and payments to student accounts when the
// snapshot only knows the member. Some rosters are linked by student ID rather
// than email, so a target can have a member entry but no student ref.
//
// Usage:
//   node scripts/markFeeFullyPaid.js
//   node scripts/markFeeFullyPaid.js --fee="Year End Contribution"
//   node scripts/markFeeFullyPaid.js --fee="Year End Contribution" --dry-run

const args = process.argv.slice(2);
const feeArg = args.find((arg) => arg.startsWith("--fee="));
const feeTitle = feeArg
  ? feeArg.slice("--fee=".length).replace(/^"|"$/g, "")
  : "Year End Contribution";
const dryRun = args.includes("--dry-run");

const normalizeEmail = (value) => String(value || "").trim().toLowerCase();

const money = (value) =>
  `PHP ${Number(value || 0).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

(async () => {
  const mongoUri = process.env.MONGO_URI;
  if (!mongoUri) {
    console.error("MONGO_URI is required to create dummy payments.");
    process.exitCode = 1;
    return;
  }

  await mongoose.connect(mongoUri);

  const fee = await Fee.findOne({ title: feeTitle }).sort({ createdAt: -1 });
  if (!fee) {
    console.error(`Dues collection not found: ${feeTitle}`);
    process.exitCode = 1;
    await mongoose.disconnect();
    return;
  }

  const targetMembers = Array.isArray(fee.targetMembers)
    ? fee.targetMembers
    : [];
  const amount = Number(fee.amount || 0);
  console.log(
    `Fee: ${fee.title} (${fee._id}) | amount ${money(amount)} | ` +
      `targets ${fee.targetMemberCount || targetMembers.length}`,
  );

  // Resolve the student account for a target that only has member details.
  // Student ID is the most reliable link; email is the fallback.
  const resolveStudentId = async (target) => {
    if (target.student) return target.student;

    const idNumber = String(target.studentIdNumber || "").trim();
    if (idNumber) {
      const profile = await StudentProfile.findOne({ studentIdNumber: idNumber })
        .select("user")
        .lean();
      if (profile?.user) {
        const user = await User.findById(profile.user).select("_id").lean();
        if (user) return user._id;
      }
    }

    const email = normalizeEmail(target.email);
    if (email) {
      const user = await User.findOne({ email }).select("_id").lean();
      if (user) return user._id;
    }

    return null;
  };

  let linkedTargets = 0;
  for (const target of targetMembers) {
    if (target.student) continue;
    const studentId = await resolveStudentId(target);
    if (!studentId) continue;
    target.student = studentId;
    linkedTargets += 1;
  }
  if (linkedTargets > 0 && !dryRun) {
    fee.markModified("targetMembers");
    await fee.save();
  }
  console.log(
    `Linked ${linkedTargets} target member(s) to student accounts` +
      (dryRun ? " (dry run, not saved)" : ""),
  );

  const studentByMember = new Map();
  targetMembers.forEach((target) => {
    if (target.member && target.student) {
      studentByMember.set(String(target.member), String(target.student));
    }
  });

  const feePaymentFilter = {
    $or: [{ fee: fee._id }, { "feeAllocations.fee": fee._id }],
    status: { $in: ["VERIFIED", "PENDING_MANUAL_REVIEW"] },
  };

  const existingPayments = await Payment.find(feePaymentFilter)
    .select("_id member student status")
    .lean();

  let linkedPayments = 0;
  for (const payment of existingPayments) {
    if (payment.student || !payment.member) continue;
    const studentId = studentByMember.get(String(payment.member));
    if (!studentId) continue;
    linkedPayments += 1;
    if (!dryRun) {
      await Payment.updateOne(
        { _id: payment._id },
        { $set: { student: studentId } },
      );
    }
  }
  console.log(
    `Linked ${linkedPayments} existing payment(s) to student accounts` +
      (dryRun ? " (dry run, not saved)" : ""),
  );

  const paidMembers = new Set();
  const paidStudents = new Set();
  existingPayments.forEach((payment) => {
    if (payment.member) paidMembers.add(String(payment.member));
    if (payment.student) paidStudents.add(String(payment.student));
  });
  console.log(
    `Existing payments: ${existingPayments.length} | ` +
      `paid members ${paidMembers.size} | paid students ${paidStudents.size}`,
  );

  const treasurer = await User.findOne({
    organization: fee.org,
    role: "treasurer",
    status: "Active",
  })
    .select("_id")
    .lean();

  const now = new Date();
  const docs = [];
  let sequence = 0;
  let skippedNoIdentity = 0;

  for (const target of targetMembers) {
    const memberId = target.member ? String(target.member) : null;
    const studentId = target.student ? String(target.student) : null;
    const alreadyPaid =
      (memberId && paidMembers.has(memberId)) ||
      (studentId && paidStudents.has(studentId));
    if (alreadyPaid) continue;
    if (!memberId && !studentId) {
      skippedNoIdentity += 1;
      continue;
    }

    sequence += 1;
    docs.push({
      student: studentId || undefined,
      member: memberId || undefined,
      organization: fee.org,
      fee: fee._id,
      feeAllocations: [{ fee: fee._id, amount }],
      claimedAmount: amount,
      paymentMethod: "CASH",
      cashReceiptNumber: `YEAREND-${String(sequence).padStart(4, "0")}`,
      cashNotes: "Dummy test payment: all members paid.",
      recordedBy: treasurer?._id || undefined,
      status: "VERIFIED",
      verificationMethod: "CASH_MANUAL",
      paidAt: now,
      verifiedAt: now,
    });
  }

  console.log(
    `To create: ${docs.length} verified cash payment(s)` +
      (skippedNoIdentity
        ? ` | skipped ${skippedNoIdentity} target(s) without member/student`
        : ""),
  );

  if (!dryRun && docs.length) {
    const inserted = await Payment.insertMany(docs, { ordered: false });
    console.log(`Inserted ${inserted.length} verified cash payment(s).`);
  } else if (dryRun) {
    console.log("Dry run only, nothing inserted.");
  }

  // Recompute the same progress fields the fee API returns.
  const allPayments = await Payment.find(feePaymentFilter)
    .select("fee feeAllocations claimedAmount status")
    .lean();
  const verifiedPayments = allPayments.filter(
    (payment) => payment.status === "VERIFIED",
  );
  const collected = verifiedPayments.reduce((total, payment) => {
    const allocations = getPaymentFeeAllocations(payment);
    return (
      total +
      allocations
        .filter((allocation) => String(allocation.fee) === String(fee._id))
        .reduce((sum, allocation) => sum + Number(allocation.amount || 0), 0)
    );
  }, 0);
  const targetCount =
    Number(fee.targetMemberCount) || targetMembers.length;
  const expected =
    Number(fee.expectedCollection) || targetCount * amount;

  console.log("\nResulting fee progress:");
  console.log(
    JSON.stringify(
      {
        targetMembers: targetCount,
        expectedCollection: expected,
        collectedAmount: collected,
        remainingAmount: Math.max(0, expected - collected),
        paidRecords: verifiedPayments.length,
        pendingRecords: allPayments.length - verifiedPayments.length,
        unpaidMembers: Math.max(0, targetCount - allPayments.length),
        collectionPercentage:
          expected > 0
            ? Math.min(100, Math.round((collected / expected) * 100))
            : 0,
        dryRun,
      },
      null,
      2,
    ),
  );

  await mongoose.disconnect();
})().catch(async (error) => {
  console.error("Dummy fee payment generation failed:", error);
  await mongoose.disconnect().catch(() => {});
  process.exitCode = 1;
});
