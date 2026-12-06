require("dotenv").config();
const mongoose = require("mongoose");
const Organization = require("../src/models/OrganizationModels");
const Fee = require("../src/models/Fee");
const {
  refreshFeeTargetRoster,
} = require("../src/controllers/feeController");

const run = async () => {
  const mongoUri = process.env.MONGO_URI;
  if (!mongoUri) {
    console.error("MONGO_URI is required to run the backfill.");
    process.exit(1);
  }

  await mongoose.connect(mongoUri);
  const parentOrganizations = await Organization.find({
    organizationType: "parent",
  })
    .select("_id name")
    .lean();

  let updated = 0;
  let failed = 0;

  for (const organization of parentOrganizations) {
    const fees = await Fee.find({ org: organization._id });
    for (const fee of fees) {
      try {
        await refreshFeeTargetRoster(fee);
        await fee.save();
        updated += 1;
        console.log(
          `Updated ${organization.name || organization._id} :: ${
            fee.title || fee._id
          } -> ${fee.targetMemberCount} target member(s)`,
        );
      } catch (error) {
        failed += 1;
        console.error(`Failed fee ${fee._id}:`, error.message);
      }
    }
  }

  console.log(`Backfill complete. Updated: ${updated}, failed: ${failed}.`);
  await mongoose.disconnect();
};

run().catch(async (error) => {
  console.error("Parent fee target backfill failed:", error);
  await mongoose.disconnect().catch(() => undefined);
  process.exit(1);
});
