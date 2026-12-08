require("dotenv").config();
const mongoose = require("mongoose");

const Member = require("../src/models/MemberOrganization");
const StudentProfile = require("../src/models/studentProfile");

const APPLY = process.argv.includes("--apply");

const run = async () => {
  await mongoose.connect(process.env.MONGO_URI);

  const profileQuery = { "verification.status": { $exists: false } };
  const memberQuery = { verificationStatus: { $exists: false } };

  const [profileCount, memberCount] = await Promise.all([
    StudentProfile.countDocuments(profileQuery),
    Member.countDocuments(memberQuery),
  ]);

  console.log(
    `StudentProfile without verification: ${profileCount} ${APPLY ? "updated" : "would be marked Verified (legacy)"}`,
  );
  console.log(
    `Member without verificationStatus: ${memberCount} ${APPLY ? "updated" : "would be marked Verified (legacy)"}`,
  );

  if (APPLY) {
    const [profiles, members] = await Promise.all([
      StudentProfile.updateMany(profileQuery, {
        $set: {
          "verification.status": "Verified",
          "verification.source": "legacy",
          "verification.remarks": "",
        },
      }),
      Member.updateMany(memberQuery, {
        $set: { verificationStatus: "Verified" },
      }),
    ]);
    console.log(
      `Updated ${profiles.modifiedCount} profiles and ${members.modifiedCount} roster rows.`,
    );
  } else {
    console.log("\nDry run only. Re-run with --apply to write the changes.");
  }

  await mongoose.disconnect();
};

run().catch(async (error) => {
  console.error("Verification grandfathering failed:", error);
  await mongoose.disconnect();
  process.exitCode = 1;
});
