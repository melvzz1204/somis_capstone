require("dotenv").config();

const mongoose = require("mongoose");
const Transaction = require("../src/models/Transaction");

const args = process.argv.slice(2);
const shouldDelete = args.includes("--confirm");
const orgArg = args.find((arg) => arg.startsWith("--org="));
const organizationId = orgArg ? orgArg.split("=")[1] : "";

const query = { type: "income" };
if (organizationId) {
  query.organization = organizationId;
}

(async () => {
  const mongoUri = process.env.MONGO_URI;
  if (!mongoUri) {
    console.error("MONGO_URI is required.");
    process.exitCode = 1;
    return;
  }

  await mongoose.connect(mongoUri);

  const count = await Transaction.countDocuments(query);
  if (!shouldDelete) {
    console.log(
      `[dry-run] ${count} legacy income transaction(s) would be deleted.`,
    );
    console.log("Re-run with --confirm to delete them.");
  } else {
    const result = await Transaction.deleteMany(query);
    console.log(`Deleted ${result.deletedCount} legacy income transaction(s).`);
  }

  await mongoose.disconnect();
})().catch(async (error) => {
  console.error("Failed to clean up income transactions:", error);
  await mongoose.disconnect().catch(() => {});
  process.exitCode = 1;
});
