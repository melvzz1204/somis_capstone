require("dotenv").config();

const mongoose = require("mongoose");
const Fee = require("../src/models/Fee");
const Payment = require("../src/models/Payment");

// Removes the dummy cash payments created by markFeeFullyPaid.js. Only rows
// carrying the YEAREND- cash receipt prefix are touched, so real payments stay.
//
// Usage:
//   node scripts/clearDummyFeePayments.js
//   node scripts/clearDummyFeePayments.js --fee="Year End Contribution"

const args = process.argv.slice(2);
const feeArg = args.find((arg) => arg.startsWith("--fee="));
const feeTitle = feeArg
  ? feeArg.slice("--fee=".length).replace(/^"|"$/g, "")
  : "Year End Contribution";

(async () => {
  const mongoUri = process.env.MONGO_URI;
  if (!mongoUri) {
    console.error("MONGO_URI is required to remove dummy payments.");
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

  const filter = {
    $or: [{ fee: fee._id }, { "feeAllocations.fee": fee._id }],
    cashReceiptNumber: /^YEAREND-/,
  };
  const count = await Payment.countDocuments(filter);
  const result = await Payment.deleteMany(filter);

  console.log(
    `Removed ${result.deletedCount} of ${count} dummy payment(s) from ${fee.title}.`,
  );

  await mongoose.disconnect();
})().catch(async (error) => {
  console.error("Dummy payment cleanup failed:", error);
  await mongoose.disconnect().catch(() => {});
  process.exitCode = 1;
});
