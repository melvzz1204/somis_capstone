require("dotenv").config();

const fs = require("fs");
const path = require("path");
const mongoose = require("mongoose");

// Restore a full-reset backup created by resetSystemData.js.
//
// Usage:
//   node scripts/restoreFullBackup.js --path=backups/full-reset-20261211-031500
//   node scripts/restoreFullBackup.js --path=backups/full-reset-20261211-031500 --confirm=RESTORE

const args = process.argv.slice(2);
const pathArg = args.find((arg) => arg.startsWith("--path="));
const confirmArg = args.find((arg) => arg.startsWith("--confirm="));
const confirmed = confirmArg ? confirmArg.split("=")[1] === "RESTORE" : false;
const allowProduction = args.includes("--allow-production");

if (!pathArg) {
  console.error(
    "Usage: node scripts/restoreFullBackup.js --path=backups/full-reset-<timestamp>",
  );
  process.exitCode = 1;
  return;
}

const rawPath = pathArg.slice("--path=".length).trim();
const backupRoot = path.isAbsolute(rawPath)
  ? rawPath
  : path.resolve(__dirname, "..", rawPath);

if (!fs.existsSync(backupRoot)) {
  console.error(`Backup folder not found: ${backupRoot}`);
  process.exitCode = 1;
  return;
}

if (process.env.NODE_ENV === "production" && !allowProduction) {
  console.error(
    "Refusing to restore production data without --allow-production.",
  );
  process.exitCode = 1;
  return;
}

(async () => {
  const mongoUri = process.env.MONGO_URI;
  if (!mongoUri) {
    console.error("MONGO_URI is required to restore the data.");
    process.exitCode = 1;
    return;
  }

  await mongoose.connect(mongoUri);

  try {
    const db = mongoose.connection.db;
    const manifestPath = path.join(backupRoot, "manifest.json");
    if (!fs.existsSync(manifestPath)) {
      console.error("manifest.json is missing from the backup folder.");
      process.exitCode = 1;
      return;
    }

    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    const files = fs
      .readdirSync(backupRoot)
      .filter((name) => name.endsWith(".json") && name !== "manifest.json");

    console.log(`Database: ${db.databaseName}`);
    console.log(`Backup: ${backupRoot}`);
    console.log(`Created: ${manifest.generatedAt || "-"}`);
    console.log("");
    for (const file of files) {
      const name = file.slice(0, -".json".length);
      const documents = JSON.parse(
        fs.readFileSync(path.join(backupRoot, file), "utf8"),
      );
      console.log(`${String(documents.length).padStart(7)}  ${name}`);
    }

    if (!confirmed) {
      console.log("");
      console.log("Dry run only. Nothing was restored.");
      console.log("Run with --confirm=RESTORE to replace the data.");
      return;
    }

    console.log("");
    console.log("Restoring database collections...");
    for (const file of files) {
      const name = file.slice(0, -".json".length);
      const documents = JSON.parse(
        fs.readFileSync(path.join(backupRoot, file), "utf8"),
      );
      await db.collection(name).deleteMany({});
      if (documents.length) {
        await db.collection(name).insertMany(documents, { ordered: false });
      }
      console.log(
        `${String(documents.length).padStart(7)}  ${name} restored`,
      );
    }

    const uploadsBackup = path.join(backupRoot, "uploads");
    const uploadsDir = path.join(__dirname, "..", "uploads");
    if (fs.existsSync(uploadsBackup)) {
      console.log("Restoring uploads...");
      if (fs.existsSync(uploadsDir)) {
        fs.rmSync(uploadsDir, { recursive: true, force: true });
      }
      fs.cpSync(uploadsBackup, uploadsDir, { recursive: true });
      console.log(`  Uploads restored to ${uploadsDir}`);
    } else {
      console.log("No uploads folder in this backup.");
    }

    console.log("");
    console.log("Restore complete.");
  } finally {
    await mongoose.disconnect();
  }
})().catch((error) => {
  console.error("Restore failed:", error.message);
  process.exitCode = 1;
});
