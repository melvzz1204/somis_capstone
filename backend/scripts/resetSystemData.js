require("dotenv").config();

const fs = require("fs");
const path = require("path");
const mongoose = require("mongoose");

const User = require("../src/models/User");
const College = require("../src/models/College");
const AcademicPeriodSettings = require("../src/models/AcademicPeriodSettings");

// Factory reset: remove every account, member, organization, and transactional
// record, but keep the OVPSAS administrator, the college/program catalog, and
// the academic period settings.
//
// Safety:
//   - Dry run by default.
//   - Full JSON backup and uploads backup before deletion.
//   - Requires --confirm=RESET to delete.
//   - Refuses to run in production without --allow-production.
//
// Usage:
//   node scripts/resetSystemData.js
//   node scripts/resetSystemData.js --keep-email=ovpsas@marsu.edu.ph
//   node scripts/resetSystemData.js --backup-only
//   node scripts/resetSystemData.js --keep-email=ovpsas@marsu.edu.ph --confirm=RESET
//   node scripts/resetSystemData.js --keep-collection=systemsettings --confirm=RESET

const args = process.argv.slice(2);
const confirmArg = args.find((arg) => arg.startsWith("--confirm="));
const confirmed = confirmArg ? confirmArg.split("=")[1] === "RESET" : false;
const keepEmailArg = args.find((arg) => arg.startsWith("--keep-email="));
const keepEmail = keepEmailArg
  ? keepEmailArg.slice("--keep-email=".length).trim().toLowerCase()
  : "";
const backupOnly = args.includes("--backup-only");
const allowProduction = args.includes("--allow-production");
const extraKeepCollections = args
  .filter((arg) => arg.startsWith("--keep-collection="))
  .map((arg) => arg.slice("--keep-collection=".length).trim())
  .filter(Boolean);

const STANDARD_UPLOAD_FOLDERS = [
  "avatars",
  "organization-documents",
  "proposals",
  "receipts",
  "resolutions",
  "student-verification",
];

const manilaFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Manila",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

const stampParts = () => {
  const parts = manilaFormatter.formatToParts(new Date());
  const map = Object.fromEntries(
    parts.map((part) => [part.type, part.value]),
  );
  return {
    fileStamp: `${map.year}${map.month}${map.day}-${map.hour}${map.minute}${map.second}`,
    readable: `${map.year}-${map.month}-${map.day} ${map.hour}:${map.minute}:${map.second}`,
  };
};

const describeError = (error) =>
  error instanceof Error ? error.message : String(error);

(async () => {
  if (process.env.NODE_ENV === "production" && !allowProduction) {
    console.error(
      "Refusing to reset production data without --allow-production.",
    );
    process.exitCode = 1;
    return;
  }

  const mongoUri = process.env.MONGO_URI;
  if (!mongoUri) {
    console.error("MONGO_URI is required to reset the data.");
    process.exitCode = 1;
    return;
  }

  await mongoose.connect(mongoUri);

  try {
    const db = mongoose.connection.db;
    const userCollection = User.collection.name;
    const keepCollections = new Set([
      College.collection.name,
      AcademicPeriodSettings.collection.name,
      ...extraKeepCollections,
    ]);

    const allCollections = (await db.listCollections().toArray())
      .map((collection) => collection.name)
      .filter((name) => !name.startsWith("system."));

    const admins = await db
      .collection(userCollection)
      .find({ role: "admin" })
      .project({
        _id: 1,
        name: 1,
        email: 1,
        role: 1,
        status: 1,
        organization: 1,
      })
      .toArray();

    if (admins.length === 0) {
      console.error("No OVPSAS administrator account was found. Aborting.");
      process.exitCode = 1;
      return;
    }

    if (!keepEmail && admins.length > 1) {
      console.error(
        "Multiple administrator accounts were found. Choose the OVPSAS account with --keep-email.",
      );
      for (const admin of admins) {
        console.error(`  ${admin.email}  (${admin._id})`);
      }
      process.exitCode = 1;
      return;
    }

    const keptAdmins = keepEmail
      ? admins.filter(
          (admin) => String(admin.email || "").toLowerCase() === keepEmail,
        )
      : admins;

    if (keptAdmins.length !== 1) {
      console.error(
        keepEmail
          ? `No administrator account matches ${keepEmail}. Aborting.`
          : "Expected exactly one administrator account. Aborting.",
      );
      process.exitCode = 1;
      return;
    }

    const keptAdmin = keptAdmins[0];
    const keptAdminIds = keptAdmins.map((admin) => admin._id);

    const counts = {};
    for (const name of allCollections) {
      counts[name] = await db.collection(name).countDocuments();
    }

    const keptCounts = {};
    for (const name of keepCollections) {
      keptCounts[name] = counts[name] ?? 0;
    }
    keptCounts[userCollection] = keptAdmins.length;

    const toDelete = allCollections
      .filter((name) => name !== userCollection && !keepCollections.has(name))
      .map((name) => ({ name, count: counts[name] }));
    const deleteTotal = toDelete.reduce((sum, entry) => sum + entry.count, 0);

    const { fileStamp, readable } = stampParts();
    const backupRoot = path.join(
      __dirname,
      "..",
      "backups",
      `full-reset-${fileStamp}`,
    );
    const uploadsDir = path.join(__dirname, "..", "uploads");
    const backupUploads = path.join(backupRoot, "uploads");

    console.log(`Database: ${db.databaseName}`);
    console.log(`OVPSAS account: ${keptAdmin.name || "-"} <${keptAdmin.email}>`);
    console.log(`Admin ID: ${keptAdmin._id}`);
    console.log("");
    console.log("Kept collections:");
    for (const [name, count] of Object.entries(keptCounts)) {
      console.log(`${String(count).padStart(7)}  ${name}`);
    }
    console.log("");
    console.log("Collections to empty:");
    for (const entry of toDelete) {
      console.log(`${String(entry.count).padStart(7)}  ${entry.name}`);
    }
    const unknownKeeps = extraKeepCollections.filter(
      (name) => !allCollections.includes(name),
    );
    if (unknownKeeps.length) {
      console.log("");
      console.log(
        `Warning: these --keep-collection values do not exist: ${unknownKeeps.join(", ")}`,
      );
    }
    console.log("");
    console.log(`Total documents to delete: ${deleteTotal}`);
    console.log(`Backup path: ${backupRoot}`);
    console.log("");

    const shouldBackup = confirmed || backupOnly;
    if (!shouldBackup) {
      console.log("Dry run only. Nothing was deleted.");
      console.log(
        "Run with --backup-only to test the backup, or --confirm=RESET to create the backup and delete the data.",
      );
      return;
    }

    console.log("Creating full backup...");
    fs.mkdirSync(backupRoot, { recursive: true });

    const manifest = {
      generatedAt: readable,
      timezone: "Asia/Manila",
      database: db.databaseName,
      keptAdmin: {
        id: String(keptAdmin._id),
        name: keptAdmin.name || "",
        email: keptAdmin.email || "",
        role: keptAdmin.role || "",
      },
      keptCollections: Array.from(keepCollections),
      deletedCollections: toDelete.map((entry) => entry.name),
      counts,
    };

    for (const name of allCollections) {
      const documents = await db.collection(name).find({}).toArray();
      fs.writeFileSync(
        path.join(backupRoot, `${name}.json`),
        JSON.stringify(documents, null, 2),
        "utf8",
      );
      console.log(`  ${String(documents.length).padStart(7)}  ${name}`);
    }

    if (fs.existsSync(uploadsDir)) {
      fs.cpSync(uploadsDir, backupUploads, { recursive: true });
      console.log(`  uploads copied to ${backupUploads}`);
    } else {
      console.log("  No uploads folder to back up.");
    }

    fs.writeFileSync(
      path.join(backupRoot, "manifest.json"),
      JSON.stringify(manifest, null, 2),
      "utf8",
    );

    if (backupOnly) {
      console.log("");
      console.log("Backup only complete. Nothing was deleted.");
      console.log(`Output: ${backupRoot}`);
      return;
    }

    console.log("");
    console.log("Deleting non-OVPSAS accounts...");
    const userDeletion = await db.collection(userCollection).deleteMany({
      _id: { $nin: keptAdminIds },
    });
    console.log(`  ${userDeletion.deletedCount} user account(s) deleted.`);

    console.log("Emptying non-whitelisted collections...");
    for (const entry of toDelete) {
      const result = await db.collection(entry.name).deleteMany({});
      console.log(
        `  ${String(result.deletedCount).padStart(7)}  ${entry.name}`,
      );
    }

    console.log("Updating kept administrator...");
    await db.collection(userCollection).updateOne(
      { _id: keptAdmin._id },
      { $set: { organization: null } },
    );
    await db
      .collection(AcademicPeriodSettings.collection.name)
      .updateMany({}, { $set: { updatedBy: keptAdmin._id } });

    console.log("Recreating uploads folders...");
    try {
      if (fs.existsSync(uploadsDir)) {
        fs.rmSync(uploadsDir, { recursive: true, force: true });
      }
      for (const folder of STANDARD_UPLOAD_FOLDERS) {
        fs.mkdirSync(path.join(uploadsDir, folder), { recursive: true });
      }
      console.log(`  ${uploadsDir} recreated.`);
    } catch (error) {
      console.warn(
        `  Could not recreate the uploads folder (${describeError(error)}).`,
      );
      console.warn("  The backup still contains the original files.");
    }

    console.log("");
    console.log("Verification:");
    for (const name of allCollections) {
      const remaining = await db.collection(name).countDocuments();
      console.log(`${String(remaining).padStart(7)}  ${name}`);
    }

    const remainingUsers = await db
      .collection(userCollection)
      .countDocuments({ role: "admin" });
    const remainingColleges = await db
      .collection(College.collection.name)
      .countDocuments();
    const remainingPeriods = await db
      .collection(AcademicPeriodSettings.collection.name)
      .countDocuments();

    console.log("");
    console.log(`Admin accounts: ${remainingUsers}`);
    console.log(`Colleges: ${remainingColleges}`);
    console.log(`Academic period documents: ${remainingPeriods}`);
    console.log(`Full backup: ${backupRoot}`);
    console.log("");
    console.log("Reset complete.");
  } finally {
    await mongoose.disconnect();
  }
})().catch((error) => {
  console.error("Reset failed:", error.message);
  process.exitCode = 1;
});
