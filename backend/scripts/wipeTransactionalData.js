require("dotenv").config();

const fs = require("fs");
const path = require("path");
const mongoose = require("mongoose");

// Removes every transactional document so the app starts with a fresh slate.
// Accounts and master data (users, members, student profiles, organizations,
// colleges, academic period settings) are never touched.
//
// Safe by default: running without --confirm=WIPE only prints the counts.
//
// Usage:
//   node scripts/wipeTransactionalData.js
//   node scripts/wipeTransactionalData.js --confirm=WIPE
//   node scripts/wipeTransactionalData.js --confirm=WIPE --keep-uploads

const COLLECTIONS = [
  "fundrepayments",
  "fundborrowings",
  "payments",
  "transactions",
  "attendancefines",
  "eventattendances",
  "events",
  "organizationdocuments",
  "resolutions",
  "meetings",
  "fees",
  "announcements",
  "proposals",
  "studentfeearchives",
];

const KEPT_COLLECTIONS = [
  "users",
  "members",
  "studentprofiles",
  "organizations",
  "colleges",
  "academicperiodsettings",
];

const confirmArg = process.argv.find((arg) => arg.startsWith("--confirm="));
const confirmed = confirmArg ? confirmArg.split("=")[1] === "WIPE" : false;
const keepUploads = process.argv.includes("--keep-uploads");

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

const fileStamp = () => {
  const parts = manilaFormatter.formatToParts(new Date());
  const map = Object.fromEntries(
    parts.map((part) => [part.type, part.value]),
  );

  return `${map.year}${map.month}${map.day}-${map.hour}${map.minute}${map.second}`;
};

const describeError = (error) =>
  error instanceof Error ? error.message : String(error);

(async () => {
  const mongoUri = process.env.MONGO_URI;
  if (!mongoUri) {
    console.error("MONGO_URI is required to wipe the data.");
    process.exitCode = 1;
    return;
  }

  await mongoose.connect(mongoUri);

  try {
    const db = mongoose.connection.db;

    const before = {};
    for (const name of COLLECTIONS) {
      before[name] = await db.collection(name).countDocuments();
    }

    console.log(`Database: ${db.databaseName}`);
    console.log("Collections to wipe:");
    for (const name of COLLECTIONS) {
      console.log(`${String(before[name]).padStart(7)}  ${name}`);
    }

    const total = Object.values(before).reduce((sum, n) => sum + n, 0);
    console.log(`Total: ${total} documents`);

    console.log("");
    console.log("Kept collections:");
    for (const name of KEPT_COLLECTIONS) {
      const count = await db.collection(name).countDocuments();
      console.log(`${String(count).padStart(7)}  ${name}`);
    }

    if (!confirmed) {
      console.log("");
      console.log("Dry run only. Nothing was deleted.");
      console.log(
        "Re-run with --confirm=WIPE to delete the collections listed above.",
      );
      return;
    }

    console.log("");
    console.log("Wiping...");

    const deleted = {};
    for (const name of COLLECTIONS) {
      const result = await db.collection(name).deleteMany({});
      deleted[name] = result.deletedCount;
      console.log(`${String(result.deletedCount).padStart(7)}  ${name}`);
    }

    if (keepUploads) {
      console.log("");
      console.log("Uploads kept (--keep-uploads).");
    } else {
      const uploadsDir = path.join(__dirname, "..", "uploads");
      const archiveDir = path.join(
        __dirname,
        "..",
        "backups",
        `uploads-${fileStamp()}`,
      );

      if (fs.existsSync(uploadsDir)) {
        fs.mkdirSync(path.dirname(archiveDir), { recursive: true });
        try {
          fs.renameSync(uploadsDir, archiveDir);
        } catch (error) {
          // Windows can refuse a rename when a file is open; fall back to a
          // copy so the wipe still completes with a recoverable archive.
          console.warn(
            `Could not move uploads (${describeError(error)}). Copying instead.`,
          );
          fs.cpSync(uploadsDir, archiveDir, { recursive: true });
        }

        for (const folder of [
          "organization-documents",
          "proposals",
          "receipts",
          "resolutions",
        ]) {
          fs.mkdirSync(path.join(uploadsDir, folder), { recursive: true });
        }

        console.log("");
        console.log(`Uploads archived to: ${archiveDir}`);
      }
    }

    const remaining = {};
    for (const name of COLLECTIONS) {
      remaining[name] = await db.collection(name).countDocuments();
    }

    const leftover = Object.entries(remaining).filter(([, count]) => count > 0);
    console.log("");
    if (leftover.length === 0) {
      console.log("All target collections are now empty.");
    } else {
      console.log("Some collections still have documents:");
      for (const [name, count] of leftover) {
        console.log(`${String(count).padStart(7)}  ${name}`);
      }
      process.exitCode = 1;
    }

    const deletedTotal = Object.values(deleted).reduce((sum, n) => sum + n, 0);
    console.log(`Deleted: ${deletedTotal} documents`);
  } finally {
    await mongoose.disconnect();
  }
})().catch((error) => {
  console.error("Wipe failed:", error.message);
  process.exitCode = 1;
});
