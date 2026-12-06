require("dotenv").config();

const mongoose = require("mongoose");
const Fee = require("../src/models/Fee");
const {
  refreshFeeTargetRoster,
} = require("../src/controllers/feeController");

// One-time (and safely re-runnable) backfill: merge the current eligible roster
// into every active dues collection so members who joined after a collection was
// created are counted in its target, expected collection, and balances.
//
// Usage:
//   node scripts/backfillFeeTargetMembers.js --dry-run
//   node scripts/backfillFeeTargetMembers.js
//   node scripts/backfillFeeTargetMembers.js --org=<organizationId>

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const orgArg = args.find((arg) => arg.startsWith("--org="));
const orgId = orgArg ? orgArg.slice("--org=".length) : null;

const formatMoney = (value) =>
  `PHP ${Number(value || 0).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

(async () => {
  const mongoUri = process.env.MONGO_URI;
  if (!mongoUri) {
    console.error("MONGO_URI is required to run the backfill.");
    process.exitCode = 1;
    return;
  }

  await mongoose.connect(mongoUri);

  const query = {
    status: { $nin: ["archived", "closed"] },
    approvalStatus: { $in: ["approved", "pending_adviser", null] },
  };
  if (orgId) query.org = orgId;

  const fees = await Fee.find(query).sort({ createdAt: 1 });
  let changedFees = 0;
  let addedMembers = 0;

  for (const fee of fees) {
    const beforeCount = Number(
      fee.targetMemberCount || (fee.targetMembers || []).length,
    );
    const beforeExpected = Number(fee.expectedCollection || 0);

    const mergedCount = await refreshFeeTargetRoster(fee);
    const afterExpected = Number(fee.expectedCollection || 0);
    const delta = mergedCount - beforeCount;

    if (delta === 0 && afterExpected === beforeExpected) continue;

    changedFees += 1;
    addedMembers += Math.max(0, delta);
    console.log(
      `${dryRun ? "[dry-run] " : ""}${fee.title}: ` +
        `${beforeCount} -> ${mergedCount} target(s), ` +
        `${formatMoney(beforeExpected)} -> ${formatMoney(afterExpected)} expected`,
    );

    if (!dryRun) await fee.save();
  }

  console.log(
    `\nChecked ${fees.length} active dues collection(s); ` +
      `${changedFees} need update, ${addedMembers} member slot(s) added. ` +
      `${dryRun ? "Dry run only, nothing saved." : "Changes saved."}`,
  );

  await mongoose.disconnect();
})().catch(async (error) => {
  console.error("Fee target backfill failed:", error);
  await mongoose.disconnect().catch(() => {});
  process.exitCode = 1;
});
