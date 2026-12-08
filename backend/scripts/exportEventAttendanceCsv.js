require("dotenv").config();

const fs = require("fs");
const path = require("path");
const mongoose = require("mongoose");
const Event = require("../src/models/Event");
const EventAttendance = require("../src/models/EventAttendance");
const AttendanceFine = require("../src/models/AttendanceFine");
const User = require("../src/models/User");
const StudentProfile = require("../src/models/studentProfile");

// Read-only backup of one event's attendance and fines as a single CSV.
// Nothing in the database is created, updated, or deleted.
//
// Usage:
//   node scripts/exportEventAttendanceCsv.js
//   node scripts/exportEventAttendanceCsv.js --event "Salatagan"
//   node scripts/exportEventAttendanceCsv.js --event-id=<eventObjectId>

const args = process.argv.slice(2);

const getArgValue = (name) => {
  const inline = args.find((arg) => arg.startsWith(`${name}=`));
  if (inline) return inline.slice(name.length + 1);

  const index = args.indexOf(name);
  if (index !== -1 && args[index + 1]) return args[index + 1];

  return null;
};

const eventTitle = getArgValue("--event") || "Salatagan";
const eventId = getArgValue("--event-id");

const escapeRegex = (value) =>
  String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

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

const formatDateTime = (value) => {
  if (!value) return "";

  const parts = manilaFormatter.formatToParts(new Date(value));
  const map = Object.fromEntries(
    parts.map((part) => [part.type, part.value]),
  );

  return `${map.year}-${map.month}-${map.day} ${map.hour}:${map.minute}`;
};

const formatDate = (value) =>
  value ? formatDateTime(value).slice(0, 10) : "";

const formatMoney = (value) =>
  value === null || value === undefined ? "" : Number(value).toFixed(2);

const csvCell = (value) => {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

const CHECKPOINTS = [
  ["morningInAt", "Morning In"],
  ["lunchOutAt", "Lunch Out"],
  ["afternoonInAt", "Afternoon In"],
  ["afternoonOutAt", "Afternoon Out"],
];

const hasAnyCheckpoint = (day) =>
  Boolean(
    day &&
      (day.morningInAt ||
        day.lunchOutAt ||
        day.afternoonInAt ||
        day.afternoonOutAt ||
        day.presentAt),
  );

const buildFileStamp = (now) => {
  const parts = manilaFormatter.formatToParts(now);
  const map = Object.fromEntries(
    parts.map((part) => [part.type, part.value]),
  );

  return {
    fileStamp: `${map.year}${map.month}${map.day}-${map.hour}${map.minute}${map.second}`,
    readable: `${map.year}-${map.month}-${map.day} ${map.hour}:${map.minute}:${map.second}`,
  };
};

const slugify = (value) =>
  String(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "event";

(async () => {
  const mongoUri = process.env.MONGO_URI;
  if (!mongoUri) {
    console.error("MONGO_URI is required to export attendance.");
    process.exitCode = 1;
    return;
  }

  await mongoose.connect(mongoUri);

  try {
    let event;

    if (eventId) {
      event = await Event.findById(eventId).lean();
    } else {
      const matches = await Event.find({
        title: { $regex: `^${escapeRegex(eventTitle)}$`, $options: "i" },
      })
        .select("_id title attendanceDays")
        .lean();

      if (matches.length === 0) {
        throw new Error(
          `No event titled "${eventTitle}" was found. Use --event-id=<id> or check the title.`,
        );
      }

      if (matches.length > 1) {
        const list = matches
          .map((item) => `  ${item._id}  ${item.title}`)
          .join("\n");
        throw new Error(
          `Multiple events match "${eventTitle}". Re-run with --event-id:\n${list}`,
        );
      }

      event = matches[0];
    }

    if (!event) {
      throw new Error("Event not found.");
    }

    const [attendanceRecords, fineRecords] = await Promise.all([
      EventAttendance.find({ event: event._id }).sort({ createdAt: 1 }).lean(),
      AttendanceFine.find({ event: event._id }).sort({ createdAt: 1 }).lean(),
    ]);

    const studentIds = [
      ...new Set([
        ...attendanceRecords.map((record) => String(record.student)),
        ...fineRecords.map((fine) => String(fine.student)),
      ]),
    ].map((id) => new mongoose.Types.ObjectId(id));

    const [users, profiles] = await Promise.all([
      User.find({ _id: { $in: studentIds } })
        .select("name email")
        .lean(),
      StudentProfile.find({ user: { $in: studentIds } })
        .select("user firstName middleInitial lastName studentIdNumber")
        .lean(),
    ]);

    const usersById = new Map(users.map((user) => [String(user._id), user]));
    const profilesByUserId = new Map(
      profiles.map((profile) => [String(profile.user), profile]),
    );
    const finesByStudent = new Map(
      fineRecords.map((fine) => [String(fine.student), fine]),
    );

    // Days come from the event schedule, plus any extra day numbers already
    // stored on a record so nothing is silently dropped.
    const daysByNumber = new Map();
    for (const day of event.attendanceDays || []) {
      if (day?.day) daysByNumber.set(Number(day.day), day);
    }
    for (const record of attendanceRecords) {
      for (const day of record.days || []) {
        if (day?.day && !daysByNumber.has(Number(day.day))) {
          daysByNumber.set(Number(day.day), day);
        }
      }
    }
    const days = [...daysByNumber.entries()].sort((a, b) => a[0] - b[0]);

    const header = [
      "Student ID Number",
      "Last Name",
      "First Name",
      "Middle Initial",
      "Email",
      "Attendance Status",
      "Joined At",
      "Days Present",
    ];

    for (const [dayNumber, day] of days) {
      const dateLabel = formatDate(day.date);
      const prefix = dateLabel
        ? `Day ${dayNumber} (${dateLabel})`
        : `Day ${dayNumber}`;
      for (const [, label] of CHECKPOINTS) {
        header.push(`${prefix} ${label}`);
      }
    }

    header.push(
      "Fine Amount",
      "Missed Checkpoints",
      "Fine Status",
      "Fine Remarks",
    );

    const attendanceByStudent = new Map(
      attendanceRecords.map((record) => [String(record.student), record]),
    );

    const rows = studentIds.map((studentId) => {
      const id = String(studentId);
      const record = attendanceByStudent.get(id) || null;
      const fine = finesByStudent.get(id) || null;
      const profile = profilesByUserId.get(id) || null;
      const user = usersById.get(id) || null;

      const daysByRecordDay = new Map(
        (record?.days || []).map((day) => [Number(day.day), day]),
      );
      const presentDays = (record?.days || []).filter(hasAnyCheckpoint);

      const row = [
        profile?.studentIdNumber || "",
        profile?.lastName || (profile ? "" : user?.name || ""),
        profile?.firstName || "",
        profile?.middleInitial || "",
        user?.email || "",
        record?.status || "",
        formatDateTime(record?.joinedAt),
        presentDays.length,
      ];

      for (const [dayNumber] of days) {
        const day = daysByRecordDay.get(dayNumber);
        for (const [field] of CHECKPOINTS) {
          row.push(formatDateTime(day?.[field]));
        }
      }

      row.push(
        formatMoney(fine?.amount),
        fine?.missedCheckpoints ?? "",
        fine?.status || "",
        fine?.waiverReason || "",
      );

      return { row, sortKey: `${row[1]} ${row[2]} ${row[0]}`.toLowerCase() };
    });

    rows.sort((a, b) => a.sortKey.localeCompare(b.sortKey));

    const { fileStamp, readable } = buildFileStamp(new Date());
    const fileName = `${slugify(event.title)}-attendance-${fileStamp}.csv`;
    const outputDir = path.join(__dirname, "..", "backups");
    const outputPath = path.join(outputDir, fileName);

    fs.mkdirSync(outputDir, { recursive: true });

    const lines = [header, ...rows.map((entry) => entry.row)].map((row) =>
      row.map(csvCell).join(","),
    );

    fs.writeFileSync(outputPath, `\uFEFF${lines.join("\r\n")}\r\n`, "utf8");

    const withAttendance = rows.filter(
      (entry) => Number(entry.row[7]) > 0,
    ).length;
    const fineAmountIndex = 8 + days.length * CHECKPOINTS.length;
    const withFine = rows.filter(
      (entry) => entry.row[fineAmountIndex] !== "",
    ).length;
    const payments = fineRecords.filter((fine) => fine.paidAt).length;
    const waivers = fineRecords.filter((fine) => fine.waivedAt).length;

    console.log(`Event         : ${event.title} (${event._id})`);
    console.log(`Days          : ${days.length}`);
    console.log(`Students      : ${rows.length}`);
    console.log(`With present  : ${withAttendance}`);
    console.log(`Without any   : ${rows.length - withAttendance}`);
    console.log(`Fines         : ${fineRecords.length}`);
    console.log(`  Paid        : ${payments}`);
    console.log(`  Waived      : ${waivers}`);
    console.log(`Rows w/ fine  : ${withFine}`);
    console.log(`Generated     : ${readable} (Asia/Manila)`);
    console.log(`Output        : ${outputPath}`);
  } finally {
    await mongoose.disconnect();
  }
})().catch((error) => {
  console.error("Attendance backup failed:", error.message);
  process.exitCode = 1;
});
