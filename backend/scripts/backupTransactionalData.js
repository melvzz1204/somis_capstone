require("dotenv").config();

const fs = require("fs");
const path = require("path");
const mongoose = require("mongoose");

// Full JSON snapshot of every collection the wipe script removes. Run this
// before wipeTransactionalData.js so a fresh slate is still recoverable.
//
// Usage:
//   node scripts/backupTransactionalData.js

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

(async () => {
  const mongoUri = process.env.MONGO_URI;
  if (!mongoUri) {
    console.error("MONGO_URI is required to back up the data.");
    process.exitCode = 1;
    return;
  }

  await mongoose.connect(mongoUri);

  try {
    const db = mongoose.connection.db;
    const { fileStamp, readable } = stampParts();
    const outputDir = path.join(
      __dirname,
      "..",
      "backups",
      `pre-wipe-${fileStamp}`,
    );

    fs.mkdirSync(outputDir, { recursive: true });

    const manifest = {
      generatedAt: readable,
      timezone: "Asia/Manila",
      database: db.databaseName,
      collections: {},
    };

    for (const name of COLLECTIONS) {
      const documents = await db.collection(name).find({}).toArray();
      const outputPath = path.join(outputDir, `${name}.json`);

      fs.writeFileSync(outputPath, JSON.stringify(documents, null, 2), "utf8");
      manifest.collections[name] = documents.length;
      console.log(`${String(documents.length).padStart(7)}  ${name}`);
    }

    fs.writeFileSync(
      path.join(outputDir, "manifest.json"),
      JSON.stringify(manifest, null, 2),
      "utf8",
    );

    const total = Object.values(manifest.collections).reduce(
      (sum, count) => sum + count,
      0,
    );

    console.log("");
    console.log(`Database      : ${db.databaseName}`);
    console.log(`Collections   : ${COLLECTIONS.length}`);
    console.log(`Documents     : ${total}`);
    console.log(`Generated     : ${readable} (Asia/Manila)`);
    console.log(`Output        : ${outputDir}`);
  } finally {
    await mongoose.disconnect();
  }
})().catch((error) => {
  console.error("Pre-wipe backup failed:", error.message);
  process.exitCode = 1;
});
