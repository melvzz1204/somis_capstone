const crypto = require("crypto");
const Event = require("../models/Event");
const EventAttendance = require("../models/EventAttendance");
const Member = require("../models/MemberOrganization");
const Resolution = require("../models/Resolution");
const Organization = require("../models/OrganizationModels");
const AttendanceFine = require("../models/AttendanceFine");
const User = require("../models/User");
const { getMemberOrganizationIds } = require("../util/memberOrganizations");
const { getCurrentAcademicPeriod } = require("../util/academicPeriod");

const ATTENDANCE_PHASES = new Set([
  "morning_in",
  "lunch_out",
  "afternoon_in",
  "afternoon_out",
]);

// Roles allowed to use the student-facing attendance endpoints. Officers
// (dual membership) are also registered student members, so they can join
// events and record attendance alongside regular students.
const STUDENT_MEMBER_ROLES = new Set([
  "student",
  "org_admin",
  "secretary",
  "treasurer",
  "pio",
]);

const ATTENDANCE_PHASE_LABELS = {
  morning_in: "Morning time in",
  lunch_out: "Lunch break time out",
  afternoon_in: "Afternoon time in",
  afternoon_out: "Afternoon time out",
};

const ATTENDANCE_PHASE_FIELDS = {
  morning_in: "morningInAt",
  lunch_out: "lunchOutAt",
  afternoon_in: "afternoonInAt",
  afternoon_out: "afternoonOutAt",
};

const ATTENDANCE_VIA_FIELDS = {
  morning_in: "morningInVia",
  lunch_out: "lunchOutVia",
  afternoon_in: "afternoonInVia",
  afternoon_out: "afternoonOutVia",
};

const hashAttendanceToken = (token) =>
  crypto.createHash("sha256").update(token).digest("hex");

const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;
const SCHEDULE_FIELDS = [
  "morningIn",
  "morningOut",
  "afternoonIn",
  "afternoonOut",
];

const normalizeAttendanceSchedule = (
  schedule = {},
  { allowPartial = false } = {},
) => {
  const values = Object.fromEntries(
    SCHEDULE_FIELDS.map((field) => [
      field,
      String(schedule[field] || "").trim(),
    ]),
  );
  const fieldsToValidate = allowPartial
    ? SCHEDULE_FIELDS.filter((field) => values[field])
    : SCHEDULE_FIELDS;
  if (
    !fieldsToValidate.length ||
    fieldsToValidate.some((field) => !TIME_PATTERN.test(values[field]))
  ) {
    return null;
  }
  const minutes = fieldsToValidate.map((field) => {
    const [hours, mins] = values[field].split(":").map(Number);
    return hours * 60 + mins;
  });
  if (minutes.some((value, index) => index > 0 && value <= minutes[index - 1]))
    return null;
  return allowPartial
    ? values
    : Object.fromEntries(
        SCHEDULE_FIELDS.map((field) => [field, values[field]]),
      );
};

const EVENT_TIME_ZONE_OFFSET_MINUTES = 8 * 60;
const DEFAULT_ATTENDANCE_SCHEDULE = {
  morningIn: "08:00",
  morningOut: "12:00",
  afternoonIn: "13:00",
  afternoonOut: "17:00",
};
const PHASE_SCHEDULE_FIELDS = {
  morning_in: "morningIn",
  lunch_out: "morningOut",
  afternoon_in: "afternoonIn",
  afternoon_out: "afternoonOut",
};
const NEXT_PHASE_SCHEDULE_FIELDS = {
  morning_in: "morningOut",
  lunch_out: "afternoonIn",
  afternoon_in: "afternoonOut",
};

const toEventDateKey = (value) =>
  new Date(new Date(value).getTime() + EVENT_TIME_ZONE_OFFSET_MINUTES * 60_000)
    .toISOString()
    .slice(0, 10);

const escapeRegex = (value) =>
  String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const getCreatedAttendanceCheckpoints = (event) => {
  const checkpoints = [];
  for (const attendanceDay of event?.attendanceDays || []) {
    for (const phase of ATTENDANCE_PHASES) {
      const qr = attendanceDay.attendanceQr?.[phase];
      if (!qr?.generatedAt && !qr?.code && !qr?.tokenHash) continue;
      checkpoints.push({
        day: attendanceDay.day,
        date: attendanceDay.date,
        phase,
        field: ATTENDANCE_PHASE_FIELDS[phase],
        label: ATTENDANCE_PHASE_LABELS[phase],
        generatedAt: qr.generatedAt,
      });
    }
  }
  return checkpoints;
};

const addDaysToDateKey = (dateKey, amount) => {
  const date = new Date(`${dateKey}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
};

const eventDateTime = (dateKey, time = "00:00") => {
  const [year, month, day] = dateKey.split("-").map(Number);
  const [hours, minutes] = time.split(":").map(Number);
  return new Date(
    Date.UTC(year, month - 1, day, hours, minutes) -
      EVENT_TIME_ZONE_OFFSET_MINUTES * 60_000,
  );
};

const buildAttendanceDays = (event) => {
  const startKey = toEventDateKey(event.startDateTime);
  const endKey = toEventDateKey(event.endDateTime);
  const existingDays = new Map(
    (event.attendanceDays || []).map((entry) => [
      toEventDateKey(entry.date),
      entry,
    ]),
  );
  const days = [];
  for (
    let dateKey = startKey;
    dateKey <= endKey;
    dateKey = addDaysToDateKey(dateKey, 1)
  ) {
    const existing = existingDays.get(dateKey);
    days.push(
      existing || {
        day: days.length + 1,
        date: new Date(`${dateKey}T00:00:00.000Z`),
        schedule: { ...DEFAULT_ATTENDANCE_SCHEDULE },
      },
    );
  }
  days.forEach((entry, index) => {
    entry.day = index + 1;
  });
  return days;
};

const ensureAttendanceDays = (event) => {
  const days = buildAttendanceDays(event);
  event.attendanceDays = days;
  return days;
};

const parseAttendanceCode = (code) => {
  try {
    const payload = JSON.parse(String(code || ""));
    const validVersion = payload?.version === 1 || payload?.version === 2;
    const validDay =
      payload?.version === 1 ||
      (Number.isInteger(Number(payload?.day)) &&
        Number(payload.day) > 0 &&
        /^\d{4}-\d{2}-\d{2}$/.test(String(payload?.date || "")));
    if (
      payload?.type !== "somis-event-attendance" ||
      !validVersion ||
      !validDay ||
      !payload.eventId ||
      !ATTENDANCE_PHASES.has(payload.phase) ||
      !payload.token
    ) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
};

const getLifecycle = (event, now = Date.now()) => {
  const start = new Date(event.startDateTime).getTime();
  const end = new Date(event.endDateTime).getTime();

  if (event.status === "Cancelled") {
    return { lifecycleStatus: "Cancelled", countdownTo: null };
  }
  if (event.status === "Completed" || now >= end) {
    return { lifecycleStatus: "Ended", countdownTo: null };
  }
  if (now >= start) {
    return { lifecycleStatus: "Ongoing", countdownTo: event.endDateTime };
  }
  return { lifecycleStatus: "Upcoming", countdownTo: event.startDateTime };
};

const countAttendanceQrs = (event) => {
  let count = 0;
  for (const attendanceDay of event?.attendanceDays || []) {
    for (const phase of ATTENDANCE_PHASES) {
      if (attendanceDay?.attendanceQr?.[phase]?.generatedAt) count += 1;
    }
  }
  return count;
};

const serializeEvent = (event, now = Date.now()) => {
  const value = event.toObject ? event.toObject() : event;
  return {
    ...value,
    ...getLifecycle(value, now),
    qrCount: countAttendanceQrs(value),
  };
};

const getEvents = async (req, res) => {
  try {
    if (!req.user.organization) {
      return res.status(200).json({ success: true, data: [] });
    }

    const events = await Event.find({ org: req.user.organization })
      .populate("org", "name acronym")
      .populate("resolution", "title resolutionNumber status")
      .populate("createdBy", "name role")
      .sort({ startDateTime: 1, createdAt: -1 })
      .lean();
    const now = Date.now();
    res.json({
      success: true,
      data: events.map((event) => serializeEvent(event, now)),
    });
  } catch (error) {
    console.error("Error fetching events:", error);
    res
      .status(500)
      .json({ success: false, message: "Could not fetch events." });
  }
};

const createEvent = async (req, res) => {
  try {
    const resolution = await Resolution.findOne({
      _id: req.body?.resolution,
      org: req.user.organization,
      status: "Adopted",
    });

    if (!resolution) {
      return res.status(400).json({
        success: false,
        message: "Only an adopted resolution can be scheduled as an event.",
      });
    }

    const existingEvent = await Event.findOne({
      resolution: resolution._id,
      org: req.user.organization,
    });
    if (existingEvent) {
      return res.status(409).json({
        success: false,
        message: "An event has already been created for this resolution.",
      });
    }

    const activity = resolution.activityProposal || {};
    const startDateTime = new Date(activity.requestedStartDateTime);
    const endDateTime = new Date(activity.requestedEndDateTime);
    // Legacy resolutions may lack proposal dates: fail with a clear 400
    // instead of crashing in buildAttendanceDays (RangeError → 500
    // "Could not create event.").
    if (
      Number.isNaN(startDateTime.getTime()) ||
      Number.isNaN(endDateTime.getTime())
    ) {
      return res.status(400).json({
        success: false,
        message:
          "The adopted resolution has no valid activity dates. Update the resolution's activity proposal dates first.",
      });
    }
    const attendanceDays = buildAttendanceDays({
      startDateTime,
      endDateTime,
      attendanceDays: [],
    });
    const event = await Event.create({
      org: req.user.organization,
      resolution: resolution._id,
      title: activity.proposalTitle,
      category:
        activity.activityCategory === "Others" &&
        String(activity.activityCategoryOther || "").trim()
          ? String(activity.activityCategoryOther).trim()
          : activity.activityCategory,
      description: activity.projectDescription,
      startDateTime,
      endDateTime,
      venue:
        activity.targetVenue === "Others" &&
        String(activity.targetVenueOther || "").trim()
          ? String(activity.targetVenueOther).trim()
          : activity.targetVenue,
      targetAudience: activity.targetAudience,
      expectedAttendees: activity.expectedAttendees,
      projectLeadPerson: activity.projectLeadPerson,
      projectLeadContact: activity.projectLeadContact,
      createdBy: req.user._id,
      attendanceDays,
    });

    await event.populate([
      { path: "org", select: "name acronym" },
      { path: "resolution", select: "title resolutionNumber status" },
      { path: "createdBy", select: "name role" },
    ]);
    res.status(201).json({
      success: true,
      message: "Event created successfully.",
      data: serializeEvent(event),
    });
  } catch (error) {
    console.error("Error creating event:", error);
    if (error.name === "ValidationError") {
      return res.status(400).json({ success: false, message: error.message });
    }
    if (error.code === 11000) {
      // Genuine race on the resolution guard (also checked up front).
      if (error.keyPattern?.resolution) {
        return res.status(409).json({
          success: false,
          message: "An event has already been created for this resolution.",
        });
      }
      // Leftover unique index from an older Event schema; the startup
      // self-heal normally removes it before any request arrives.
      if (error.keyPattern?.proposal) {
        return res.status(500).json({
          success: false,
          message:
            "Stale event index conflict. Restart the backend server to auto-repair, then try again.",
        });
      }
    }
    res
      .status(500)
      .json({ success: false, message: "Could not create event." });
  }
};

const configureAttendanceSchedule = async (req, res) => {
  try {
    const dayNumber = Number(req.body?.day);
    const schedule = normalizeAttendanceSchedule(req.body?.schedule, {
      allowPartial: true,
    });
    if (!Number.isInteger(dayNumber) || dayNumber < 1) {
      return res.status(400).json({
        success: false,
        message: "Choose a valid event day.",
      });
    }
    if (!schedule) {
      return res.status(400).json({
        success: false,
        message:
          "Set at least one valid checkpoint time. Selected times must be chronological.",
      });
    }
    const event = await Event.findOne({
      _id: req.params.id,
      org: req.user.organization,
    });
    if (!event) {
      return res.status(404).json({
        success: false,
        message: "Event not found for your organization.",
      });
    }
    if (event.status === "Cancelled" || new Date() >= event.endDateTime) {
      return res.status(400).json({
        success: false,
        message: "Attendance settings cannot be changed for a closed event.",
      });
    }

    const attendanceDays = ensureAttendanceDays(event);
    const attendanceDay = attendanceDays.find(
      (entry) => entry.day === dayNumber,
    );
    if (!attendanceDay) {
      return res.status(400).json({
        success: false,
        message: "The selected day is outside this event's date range.",
      });
    }
    const mergedSchedule = {
      ...DEFAULT_ATTENDANCE_SCHEDULE,
      ...(attendanceDay.schedule?.toObject?.() || attendanceDay.schedule || {}),
      ...Object.fromEntries(
        SCHEDULE_FIELDS.filter((field) => schedule[field]).map((field) => [
          field,
          schedule[field],
        ]),
      ),
    };
    attendanceDay.schedule = mergedSchedule;
    event.attendanceSchedule = {
      ...mergedSchedule,
      configuredAt: new Date(),
      configuredBy: req.user._id,
    };
    await event.save();
    return res.json({
      success: true,
      message: `Day ${dayNumber} attendance schedule saved.`,
      data: {
        day: dayNumber,
        date: attendanceDay.date,
        schedule: attendanceDay.schedule,
      },
    });
  } catch (error) {
    console.error("Error configuring attendance schedule:", error);
    return res.status(500).json({
      success: false,
      message: "Could not save the attendance schedule.",
    });
  }
};

const generateAttendanceQr = async (req, res) => {
  try {
    const phase = String(req.body?.phase || "").toLowerCase();
    const requestedDay = req.body?.day == null ? null : Number(req.body.day);
    if (!ATTENDANCE_PHASES.has(phase)) {
      return res.status(400).json({
        success: false,
        message: "Choose one of the four attendance QR checkpoints.",
      });
    }
    if (
      requestedDay !== null &&
      (!Number.isInteger(requestedDay) || requestedDay < 1)
    ) {
      return res
        .status(400)
        .json({ success: false, message: "Choose a valid event day." });
    }

    const event = await Event.findOne({
      _id: req.params.id,
      org: req.user.organization,
    }).select(
      "+attendanceQr.morning_in.tokenHash +attendanceQr.lunch_out.tokenHash +attendanceQr.afternoon_in.tokenHash +attendanceQr.afternoon_out.tokenHash +attendanceDays.attendanceQr.morning_in.tokenHash +attendanceDays.attendanceQr.lunch_out.tokenHash +attendanceDays.attendanceQr.afternoon_in.tokenHash +attendanceDays.attendanceQr.afternoon_out.tokenHash",
    );
    if (!event) {
      return res.status(404).json({
        success: false,
        message: "Event not found for your organization.",
      });
    }

    const now = new Date();
    if (event.status === "Cancelled" || now >= event.endDateTime) {
      return res.status(400).json({
        success: false,
        message: "Attendance QR codes cannot be generated for a closed event.",
      });
    }

    const attendanceDays = ensureAttendanceDays(event);
    const day = requestedDay || 1;
    const attendanceDay = attendanceDays.find((entry) => entry.day === day);
    if (!attendanceDay) {
      return res.status(400).json({
        success: false,
        message: "The selected day is outside this event's date range.",
      });
    }
    const token = crypto.randomBytes(32).toString("base64url");
    const date = toEventDateKey(attendanceDay.date);
    const code = JSON.stringify({
      type: "somis-event-attendance",
      version: requestedDay === null ? 1 : 2,
      eventId: String(event._id),
      ...(requestedDay === null ? {} : { day, date }),
      phase,
      token,
    });
    if (requestedDay === null) {
      event.attendanceQr[phase] = {
        tokenHash: hashAttendanceToken(token),
        code,
        generatedAt: now,
        generatedBy: req.user._id,
      };
    } else {
      attendanceDay.attendanceQr[phase] = {
        tokenHash: hashAttendanceToken(token),
        code,
        generatedAt: now,
        generatedBy: req.user._id,
      };
    }
    await event.save();

    return res.json({
      success: true,
      message: `${ATTENDANCE_PHASE_LABELS[phase]} QR generated for Day ${day}.`,
      data: { eventId: event._id, day, date, phase, code, generatedAt: now },
    });
  } catch (error) {
    console.error("Error generating attendance QR:", error);
    return res.status(500).json({
      success: false,
      message: "Could not generate the attendance QR code.",
    });
  }
};

const getCreatedAttendanceQrs = async (req, res) => {
  try {
    const event = await Event.findOne({
      _id: req.params.id,
      org: req.user.organization,
    }).select(
      "+attendanceDays.attendanceQr.morning_in.code +attendanceDays.attendanceQr.lunch_out.code +attendanceDays.attendanceQr.afternoon_in.code +attendanceDays.attendanceQr.afternoon_out.code",
    );
    if (!event) {
      return res.status(404).json({
        success: false,
        message: "Event not found for your organization.",
      });
    }

    const records = [];
    for (const attendanceDay of event.attendanceDays || []) {
      for (const phase of ATTENDANCE_PHASES) {
        const qr = attendanceDay.attendanceQr?.[phase];
        if (!qr?.code) continue;
        records.push({
          day: attendanceDay.day,
          date: toEventDateKey(attendanceDay.date),
          phase,
          label: ATTENDANCE_PHASE_LABELS[phase],
          code: qr.code,
          generatedAt: qr.generatedAt,
        });
      }
    }
    return res.json({ success: true, data: records });
  } catch (error) {
    console.error("Error fetching created attendance QRs:", error);
    return res.status(500).json({
      success: false,
      message: "Could not fetch created attendance QR codes.",
    });
  }
};

const revokeAttendanceQr = async (req, res) => {
  try {
    const day = Number(req.body?.day);
    const phase = String(req.body?.phase || "").toLowerCase();
    if (!Number.isInteger(day) || day < 1 || !ATTENDANCE_PHASES.has(phase)) {
      return res.status(400).json({
        success: false,
        message: "Choose a valid event date and attendance checkpoint.",
      });
    }

    const event = await Event.findOne({
      _id: req.params.id,
      org: req.user.organization,
    }).select(
      "+attendanceDays.attendanceQr.morning_in.tokenHash +attendanceDays.attendanceQr.morning_in.code +attendanceDays.attendanceQr.lunch_out.tokenHash +attendanceDays.attendanceQr.lunch_out.code +attendanceDays.attendanceQr.afternoon_in.tokenHash +attendanceDays.attendanceQr.afternoon_in.code +attendanceDays.attendanceQr.afternoon_out.tokenHash +attendanceDays.attendanceQr.afternoon_out.code",
    );
    if (!event) {
      return res.status(404).json({
        success: false,
        message: "Event not found for your organization.",
      });
    }
    if (event.status === "Cancelled" || new Date() >= event.endDateTime) {
      return res.status(400).json({
        success: false,
        message: "QR codes cannot be changed for a closed event.",
      });
    }

    const attendanceDay = (event.attendanceDays || []).find(
      (entry) => entry.day === day,
    );
    if (!attendanceDay) {
      return res.status(400).json({
        success: false,
        message: "The selected date is outside this event's date range.",
      });
    }
    const qr = attendanceDay.attendanceQr?.[phase];
    if (!qr?.tokenHash && !qr?.code) {
      return res.status(404).json({
        success: false,
        message: "No QR code exists for the selected date and checkpoint.",
      });
    }

    qr.tokenHash = null;
    qr.code = null;
    qr.generatedAt = null;
    qr.generatedBy = null;
    await event.save();
    return res.json({
      success: true,
      message: `Day ${day} ${ATTENDANCE_PHASE_LABELS[phase]} QR revoked.`,
      data: { day, phase },
    });
  } catch (error) {
    console.error("Error revoking attendance QR:", error);
    return res.status(500).json({
      success: false,
      message: "Could not revoke the attendance QR code.",
    });
  }
};

const joinEvent = async (req, res) => {
  try {
    if (!Event.db.base.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid event identifier.",
      });
    }

    const event = await Event.findOne({
      _id: req.params.id,
      org: req.user.organization,
    });
    if (!event) {
      return res.status(404).json({
        success: false,
        message: "Event not found for your organization.",
      });
    }

    const member = await Member.findOne({
      organization: event.org,
      email: req.user.email.toLowerCase().trim(),
    });
    if (!member) {
      return res.status(403).json({
        success: false,
        message: "Only registered student members can join this event.",
      });
    }

    const now = new Date();
    // Members may still join while the event is ongoing (late on-site
    // arrivals); joining only closes once the event has ended.
    if (event.status === "Cancelled" || now >= event.endDateTime) {
      return res.status(400).json({
        success: false,
        message: "Joining has closed because this event has ended.",
      });
    }

    const attendance = await EventAttendance.findOneAndUpdate(
      { event: event._id, student: req.user._id },
      {
        $setOnInsert: {
          org: event.org,
          member: member._id,
          status: "Pending",
          joinedAt: now,
        },
      },
      { new: true, upsert: true, runValidators: true },
    );

    return res.json({
      success: true,
      message:
        "You joined the event. Attendance is pending on-site verification.",
      data: attendance,
    });
  } catch (error) {
    console.error("Error joining event:", error);
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "You have already joined this event.",
      });
    }
    return res.status(500).json({
      success: false,
      message: "Could not join this event.",
    });
  }
};

const scanAttendanceQr = async (req, res) => {
  try {
    const payload = parseAttendanceCode(req.body?.code);
    if (!payload) {
      return res.status(400).json({
        success: false,
        message: "This is not a valid SOMIS attendance QR code.",
      });
    }

    if (!Event.db.base.Types.ObjectId.isValid(payload.eventId)) {
      return res.status(400).json({
        success: false,
        message: "This attendance QR contains an invalid event identifier.",
      });
    }

    const event = await Event.findById(payload.eventId).select(
      "+attendanceQr.morning_in.tokenHash +attendanceQr.lunch_out.tokenHash +attendanceQr.afternoon_in.tokenHash +attendanceQr.afternoon_out.tokenHash +attendanceDays.attendanceQr.morning_in.tokenHash +attendanceDays.attendanceQr.lunch_out.tokenHash +attendanceDays.attendanceQr.afternoon_in.tokenHash +attendanceDays.attendanceQr.afternoon_out.tokenHash",
    );
    if (!event || String(event.org) !== String(req.user.organization || "")) {
      return res.status(404).json({
        success: false,
        message: "This event is not available to your organization.",
      });
    }

    const member = await Member.findOne({
      organization: event.org,
      email: req.user.email.toLowerCase().trim(),
    });
    if (!member || !STUDENT_MEMBER_ROLES.has(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: "Only registered student members can record attendance.",
      });
    }

    const attendanceDays = ensureAttendanceDays(event);
    const day = payload.version === 2 ? Number(payload.day) : 1;
    const attendanceDay = attendanceDays.find((entry) => entry.day === day);
    const storedHash =
      payload.version === 2
        ? attendanceDay?.attendanceQr?.[payload.phase]?.tokenHash
        : event.attendanceQr?.[payload.phase]?.tokenHash;
    const suppliedHash = hashAttendanceToken(payload.token);
    if (
      !storedHash ||
      storedHash.length !== suppliedHash.length ||
      !crypto.timingSafeEqual(
        Buffer.from(storedHash),
        Buffer.from(suppliedHash),
      )
    ) {
      return res.status(400).json({
        success: false,
        message: "This attendance QR has expired or was replaced.",
      });
    }

    const now = new Date();
    if (
      event.status === "Cancelled" ||
      now >= event.endDateTime ||
      !attendanceDay
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Attendance for this event is closed or the QR day is invalid.",
      });
    }
    if (
      payload.version === 2 &&
      payload.date !== toEventDateKey(attendanceDay.date)
    ) {
      return res.status(400).json({
        success: false,
        message: "This QR code does not match its configured event day.",
      });
    }
    if (payload.version === 2 && toEventDateKey(now) !== payload.date) {
      return res.status(400).json({
        success: false,
        message: "This QR code is only valid on its configured event date.",
      });
    }

    // Scanning a checkpoint QR also enrolls the student if they never joined
    // beforehand, so late arrivals can still record attendance.
    const attendance = await EventAttendance.findOneAndUpdate(
      { event: event._id, student: req.user._id },
      {
        $setOnInsert: {
          org: event.org,
          member: member._id,
          status: "Pending",
          joinedAt: now,
        },
      },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
    );

    const schedule =
      payload.version === 2
        ? attendanceDay.schedule || DEFAULT_ATTENDANCE_SCHEDULE
        : event.attendanceSchedule || DEFAULT_ATTENDANCE_SCHEDULE;
    const checkpointTime = schedule[PHASE_SCHEDULE_FIELDS[payload.phase]];
    const eventDateKey =
      payload.version === 2
        ? toEventDateKey(attendanceDay.date)
        : toEventDateKey(event.startDateTime);
    const checkpointStart = eventDateTime(eventDateKey, checkpointTime);
    const nextTime = NEXT_PHASE_SCHEDULE_FIELDS[payload.phase]
      ? schedule[NEXT_PHASE_SCHEDULE_FIELDS[payload.phase]]
      : null;
    const checkpointEnd = nextTime
      ? eventDateTime(eventDateKey, nextTime)
      : payload.version === 2 && day < attendanceDays.length
        ? eventDateTime(toEventDateKey(attendanceDays[day].date), "00:00")
        : event.endDateTime;
    if (now < checkpointStart || now >= checkpointEnd) {
      return res.status(400).json({
        success: false,
        message: `This QR code is only valid from ${checkpointTime} until ${nextTime || "the event ends"}.`,
      });
    }
    const checkpointField = ATTENDANCE_PHASE_FIELDS[payload.phase];
    const viaField = ATTENDANCE_VIA_FIELDS[payload.phase];
    if (payload.version === 2) {
      let dailyRecord = attendance.days.find((entry) => entry.day === day);
      if (!dailyRecord) {
        attendance.days.push({ day, date: attendanceDay.date });
        dailyRecord = attendance.days[attendance.days.length - 1];
      }
      if (dailyRecord[checkpointField]) {
        return res.json({
          success: true,
          message: `${ATTENDANCE_PHASE_LABELS[payload.phase]} was already recorded.`,
          data: attendance,
        });
      }
      dailyRecord[checkpointField] = now;
      dailyRecord[viaField] = "qr";
      dailyRecord.presentAt = dailyRecord.presentAt || now;
    } else {
      if (attendance[checkpointField]) {
        return res.json({
          success: true,
          message: `${ATTENDANCE_PHASE_LABELS[payload.phase]} was already recorded.`,
          data: attendance,
        });
      }
      attendance[checkpointField] = now;
      attendance[viaField] = "qr";
      attendance.presentAt = attendance.presentAt || now;
    }
    attendance.status = "Present";
    attendance.lastMarkedVia = "qr";
    await attendance.save();

    return res.json({
      success: true,
      message: `${ATTENDANCE_PHASE_LABELS[payload.phase]} recorded successfully.`,
      data: attendance,
    });
  } catch (error) {
    console.error("Error scanning attendance QR:", error);
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message:
          "Your attendance was already recorded. Refresh to see its status.",
      });
    }
    return res.status(500).json({
      success: false,
      message: "Could not record attendance.",
    });
  }
};

const markManualAttendance = async (req, res) => {
  try {
    const { attendanceId, studentId, email, idNumber, day, phase, reason } =
      req.body || {};

    if (!ATTENDANCE_PHASES.has(phase)) {
      return res.status(400).json({
        success: false,
        message: "Choose a valid attendance checkpoint.",
      });
    }
    const dayNumber = Number(day);
    if (!Number.isInteger(dayNumber) || dayNumber < 1) {
      return res.status(400).json({
        success: false,
        message: "Choose a valid event day.",
      });
    }

    const event = await Event.findOne({
      _id: req.params.id,
      org: req.user.organization,
    });
    if (!event) {
      return res.status(404).json({
        success: false,
        message: "Event not found for your organization.",
      });
    }
    if (event.status === "Cancelled") {
      return res.status(400).json({
        success: false,
        message: "This event is cancelled.",
      });
    }

    const attendanceDays = ensureAttendanceDays(event);
    const attendanceDay = attendanceDays.find(
      (entry) => entry.day === dayNumber,
    );
    if (!attendanceDay) {
      return res.status(400).json({
        success: false,
        message: "This event day does not exist.",
      });
    }

    const checkpointField = ATTENDANCE_PHASE_FIELDS[phase];
    const viaField = ATTENDANCE_VIA_FIELDS[phase];
    const now = new Date();
    let attendance = null;
    let member = null;

    if (attendanceId) {
      if (!Event.db.base.Types.ObjectId.isValid(attendanceId)) {
        return res.status(400).json({
          success: false,
          message: "Invalid attendance record.",
        });
      }
      attendance = await EventAttendance.findOne({
        _id: attendanceId,
        event: event._id,
      });
      if (!attendance) {
        return res.status(404).json({
          success: false,
          message: "Attendance record not found for this event.",
        });
      }
    } else {
      // Resolve the student for walk-ins (no data / never joined online).
      let studentUser = null;
      const cleanedEmail = String(email || "").toLowerCase().trim();
      const cleanedIdNumber = String(idNumber || "").trim();

      if (studentId && Event.db.base.Types.ObjectId.isValid(studentId)) {
        studentUser = await User.findById(studentId).select("_id email");
      }
      if (!studentUser && cleanedEmail) {
        studentUser = await User.findOne({ email: cleanedEmail }).select(
          "_id email",
        );
      }
      member =
        (cleanedIdNumber &&
          (await Member.findOne({
            organization: event.org,
            idNumber: cleanedIdNumber,
          }))) ||
        (cleanedEmail &&
          (await Member.findOne({
            organization: event.org,
            email: cleanedEmail,
          })));

      if (!studentUser && member) {
        studentUser = await User.findOne({
          email: String(member.email || "").toLowerCase().trim(),
        }).select("_id email");
      }
      if (!studentUser) {
        return res.status(404).json({
          success: false,
          message:
            "No student account found. Ask the student to complete onboarding first, then mark them present.",
        });
      }
      if (!member) {
        member = await Member.findOne({
          organization: event.org,
          email: String(studentUser.email || "").toLowerCase().trim(),
        });
      }

      attendance = await EventAttendance.findOne({
        event: event._id,
        student: studentUser._id,
      });
      if (!attendance) {
        attendance = new EventAttendance({
          event: event._id,
          org: event.org,
          student: studentUser._id,
          member: member?._id || null,
          status: "Pending",
          joinedAt: now,
          days: [],
        });
      }
      if (member?._id && !attendance.member) {
        attendance.member = member._id;
      }
      if (!attendance.joinedAt) attendance.joinedAt = now;
    }

    const manualReason = String(reason || "No mobile data").slice(0, 200);
    let existingStamp = null;
    let existingVia = null;

    if (attendanceDays.length > 1 || attendance.days.length > 0 || dayNumber !== 1 || attendanceDay) {
      let dailyRecord = attendance.days.find(
        (entry) => Number(entry.day) === dayNumber,
      );
      if (!dailyRecord) {
        attendance.days.push({ day: dayNumber, date: attendanceDay.date });
        dailyRecord = attendance.days[attendance.days.length - 1];
      }
      existingStamp = dailyRecord[checkpointField];
      existingVia = dailyRecord[viaField];
      if (existingStamp) {
        return res.json({
          success: true,
          message: `${ATTENDANCE_PHASE_LABELS[phase]} was already recorded${existingVia === "manual" ? " manually" : ""}.`,
          data: attendance,
        });
      }
      dailyRecord[checkpointField] = now;
      dailyRecord[viaField] = "manual";
      dailyRecord.presentAt = dailyRecord.presentAt || now;
    }
    // Keep the legacy single-day fields in sync for day 1 records.
    if (dayNumber === 1 && !attendance[checkpointField]) {
      attendance[checkpointField] = now;
      attendance[viaField] = "manual";
    }
    attendance.presentAt = attendance.presentAt || now;
    attendance.status = "Present";
    attendance.lastMarkedBy = req.user._id;
    attendance.lastMarkedVia = "manual";
    attendance.lastManualReason = manualReason;
    await attendance.save();
    await attendance.populate([
      { path: "student", select: "name email" },
      { path: "member", select: "idNumber name year program section" },
      { path: "lastMarkedBy", select: "name email role" },
    ]);

    return res.json({
      success: true,
      message: `${ATTENDANCE_PHASE_LABELS[phase]} marked present manually.`,
      data: attendance,
    });
  } catch (error) {
    console.error("Error marking manual attendance:", error);
    return res.status(500).json({
      success: false,
      message: "Could not mark the student present.",
    });
  }
};

const getMyAttendanceFines = async (req, res) => {
  try {
    const includeWaived =
      String(req.query.includeWaived || "").toLowerCase() === "true";
    const scopedOrganizationIds = await getMemberOrganizationIds(
      req.user.organization,
    );
    const query = {
      org: { $in: scopedOrganizationIds },
      student: req.user._id,
    };
    if (!includeWaived) query.status = "UNPAID";

    const fines = await AttendanceFine.find(query)
      .populate(
        "event",
        "title startDateTime endDateTime venue attendanceDays attendanceQr",
      )
      .populate("org", "name acronym gcashNumber paymayaNumber gcashQrImage")
      .sort({ createdAt: -1 })
      .lean();
    const total = fines
      .filter((fine) => fine.status === "UNPAID")
      .reduce((sum, fine) => sum + Number(fine.amount || 0), 0);
    const waivedTotal = fines
      .filter((fine) => fine.status === "WAIVED")
      .reduce((sum, fine) => sum + Number(fine.amount || 0), 0);

    return res.json({
      success: true,
      data: fines,
      total,
      waivedTotal,
    });
  } catch (error) {
    console.error("Error fetching student attendance fines:", error);
    return res.status(500).json({
      success: false,
      message: "Could not fetch attendance fines.",
    });
  }
};

const getMyAttendance = async (req, res) => {
  try {
    const records = await EventAttendance.find({
      student: req.user._id,
    }).select(
      "event status joinedAt days morningInAt lunchOutAt afternoonInAt afternoonOutAt presentAt updatedAt",
    );
    return res.json({ success: true, data: records });
  } catch (error) {
    console.error("Error fetching student attendance:", error);
    return res.status(500).json({
      success: false,
      message: "Could not fetch your attendance records.",
    });
  }
};

const listOrganizationAttendanceFines = async (req, res) => {
  try {
    const scopedOrganizationIds = await getMemberOrganizationIds(
      req.user.organization,
    );
    const query = { org: { $in: scopedOrganizationIds } };

    const status = String(req.query.status || "").trim().toUpperCase();
    if (status) query.status = status;
    if (req.query.event) query.event = req.query.event;
    if (req.query.student) query.student = req.query.student;
    if (req.query.academicYear) {
      query.academicYear = String(req.query.academicYear).trim();
    }

    const fines = await AttendanceFine.find(query)
      .populate("event", "title startDateTime endDateTime venue")
      .populate("student", "name email")
      .populate("member", "name idNumber role")
      .populate("waivedBy", "name role")
      .populate("paidBy", "name role")
      .sort({ createdAt: -1 })
      .limit(1000)
      .lean();

    const summary = fines.reduce(
      (state, fine) => {
        const amount = Number(fine.amount || 0);
        state.count += 1;
        state.total += amount;
        if (fine.status === "PAID") {
          state.paidCount += 1;
          state.paidTotal += amount;
        } else if (fine.status === "WAIVED") {
          state.waivedCount += 1;
          state.waivedTotal += amount;
        } else {
          state.unpaidCount += 1;
          state.unpaidTotal += amount;
        }
        return state;
      },
      {
        count: 0,
        total: 0,
        paidCount: 0,
        paidTotal: 0,
        waivedCount: 0,
        waivedTotal: 0,
        unpaidCount: 0,
        unpaidTotal: 0,
      },
    );

    return res.json({ success: true, count: fines.length, summary, data: fines });
  } catch (error) {
    console.error("Error fetching organization attendance fines:", error);
    return res.status(500).json({
      success: false,
      message: "Could not fetch attendance fines.",
    });
  }
};

const waiveAttendanceFine = async (req, res) => {
  try {
    const reason = String(req.body?.reason || "").trim();
    if (!reason) {
      return res.status(400).json({
        success: false,
        message: "An exemption reason is required.",
      });
    }

    const scopedOrganizationIds = await getMemberOrganizationIds(
      req.user.organization,
    );
    const fine = await AttendanceFine.findOne({
      _id: req.params.id,
      org: { $in: scopedOrganizationIds },
    });
    if (!fine) {
      return res.status(404).json({
        success: false,
        message: "Attendance fine not found for your organization.",
      });
    }
    if (fine.status === "PAID") {
      return res.status(409).json({
        success: false,
        message: "A paid attendance fine cannot be exempted.",
      });
    }

    fine.status = "WAIVED";
    fine.waivedBy = req.user._id;
    fine.waivedAt = new Date();
    fine.waiverReason = reason;
    fine.paidAt = null;
    fine.paidBy = null;
    fine.payment = null;
    await fine.save();

    return res.json({
      success: true,
      message: "Attendance fine marked as exempted.",
      data: fine,
    });
  } catch (error) {
    console.error("Error waiving attendance fine:", error);
    return res.status(500).json({
      success: false,
      message: "Could not waive the attendance fine.",
    });
  }
};

const unwaiveAttendanceFine = async (req, res) => {
  try {
    const scopedOrganizationIds = await getMemberOrganizationIds(
      req.user.organization,
    );
    const fine = await AttendanceFine.findOne({
      _id: req.params.id,
      org: { $in: scopedOrganizationIds },
    });
    if (!fine) {
      return res.status(404).json({
        success: false,
        message: "Attendance fine not found for your organization.",
      });
    }
    if (fine.status === "PAID") {
      return res.status(409).json({
        success: false,
        message: "A paid attendance fine cannot be reopened.",
      });
    }
    if (fine.status !== "WAIVED") {
      return res.status(409).json({
        success: false,
        message: "This attendance fine is not exempted.",
      });
    }

    fine.status = "UNPAID";
    fine.waivedBy = null;
    fine.waivedAt = null;
    fine.waiverReason = "";
    fine.paidAt = null;
    fine.paidBy = null;
    fine.payment = null;
    await fine.save();

    return res.json({
      success: true,
      message: "Attendance fine reopened.",
      data: fine,
    });
  } catch (error) {
    console.error("Error reopening attendance fine:", error);
    return res.status(500).json({
      success: false,
      message: "Could not reopen the attendance fine.",
    });
  }
};

const configureAttendanceFine = async (req, res) => {
  try {
    const amount = Number(req.body?.amount);
    if (!Number.isFinite(amount) || amount < 0) {
      return res.status(400).json({
        success: false,
        message: "Fine amount must be zero or greater.",
      });
    }
    const event = await Event.findOneAndUpdate(
      { _id: req.params.id, org: req.user.organization },
      { $set: { attendanceFineAmount: amount } },
      { new: true, runValidators: true },
    );
    if (!event) {
      return res.status(404).json({
        success: false,
        message: "Event not found for your organization.",
      });
    }
    return res.json({
      success: true,
      data: {
        eventId: event._id,
        attendanceFineAmount: event.attendanceFineAmount,
      },
    });
  } catch (error) {
    console.error("Error configuring attendance fine:", error);
    return res.status(500).json({
      success: false,
      message: "Could not save attendance fine.",
    });
  }
};

// Each phase of each event day is its own attendance checkpoint. A checkpoint
// is considered attended only when its own timestamp was recorded; `presentAt`
// is just a summary flag and must not excuse the other checkpoints. Legacy
// single-day records kept the phase timestamps at the top level.
const computeMissedCheckpoints = (record, totalDays) => {
  const dailyRecords = new Map(
    (record?.days || []).map((day) => [Number(day.day), day]),
  );
  let missed = 0;
  for (let dayNumber = 1; dayNumber <= totalDays; dayNumber += 1) {
    const daily = dailyRecords.get(dayNumber);
    for (const phase of ATTENDANCE_PHASES) {
      const field = ATTENDANCE_PHASE_FIELDS[phase];
      const stamped =
        Boolean(daily?.[field]) ||
        (dayNumber === 1 && Boolean(record?.[field]));
      if (!stamped) missed += 1;
    }
  }
  return missed;
};

const finalizeEventAttendanceFines = async (req, res) => {
  try {
    const event = await Event.findOne({
      _id: req.params.id,
      org: req.user.organization,
    });
    if (!event) {
      return res.status(404).json({
        success: false,
        message: "Event not found for your organization.",
      });
    }
    if (new Date() < event.endDateTime && event.status !== "Completed") {
      return res.status(400).json({
        success: false,
        message: "Attendance fines can be generated after the event ends.",
      });
    }
    const organization = await Organization.findById(event.org).select(
      "attendanceFineAmount",
    );
    let amount = Number(
      event.attendanceFineAmount ?? organization?.attendanceFineAmount ?? 0,
    );

    // The client may send the amount being entered right before finalizing.
    // This avoids a race with the separate fine-amount save request and keeps
    // the persisted event value in sync.
    if (req.body?.amount !== undefined) {
      const requestedAmount = Number(req.body.amount);
      if (!Number.isFinite(requestedAmount) || requestedAmount < 0) {
        return res.status(400).json({
          success: false,
          message: "Fine amount must be zero or greater.",
        });
      }
      amount = requestedAmount;
      if (event.attendanceFineAmount !== requestedAmount) {
        event.attendanceFineAmount = requestedAmount;
        await event.save();
      }
    }

    if (amount <= 0) {
      return res.status(400).json({
        success: false,
        message: "Set an attendance fine amount before finalizing.",
      });
    }

    // The fine is charged per missed attendance checkpoint (morning in,
    // lunch out, afternoon in, afternoon out) on every day of the event.
    const totalDays = Math.max(1, buildAttendanceDays(event).length);
    const totalCheckpoints = totalDays * ATTENDANCE_PHASES.size;
    const period = await getCurrentAcademicPeriod();

    const attendees = await EventAttendance.find({ event: event._id })
      .select(
        "student member status days presentAt morningInAt lunchOutAt afternoonInAt afternoonOutAt",
      )
      .lean();
    const existingFines = await AttendanceFine.find({ event: event._id }).lean();
    const existingFineByStudent = new Map(
      existingFines.map((fine) => [String(fine.student), fine]),
    );
    const fines = [];
    for (const record of attendees) {
      const missedCheckpoints = computeMissedCheckpoints(record, totalDays);
      const existing = existingFineByStudent.get(String(record.student));
      if (missedCheckpoints <= 0) {
        // Keep settled fines as an audit trail when an event is re-finalized.
        if (!existing || existing.status === "UNPAID") {
          await AttendanceFine.deleteOne({
            event: event._id,
            student: record.student,
          });
        }
        continue;
      }

      const fineAmount = amount * missedCheckpoints;
      let status = "UNPAID";
      let paidAt = null;
      let paidBy = null;
      let payment = null;
      let waivedAt = null;
      let waivedBy = null;
      let waiverReason = "";

      if (existing?.status === "WAIVED") {
        status = "WAIVED";
        waivedAt = existing.waivedAt || null;
        waivedBy = existing.waivedBy || null;
        waiverReason = existing.waiverReason || "";
      } else if (
        existing?.status === "PAID" &&
        Number(existing.amount || 0) === fineAmount
      ) {
        status = "PAID";
        paidAt = existing.paidAt || null;
        paidBy = existing.paidBy || null;
        payment = existing.payment || null;
      }

      fines.push(
        await AttendanceFine.findOneAndUpdate(
          { event: event._id, student: record.student },
          {
            $set: {
              org: event.org,
              member: record.member,
              amount: fineAmount,
              rate: amount,
              missedCheckpoints,
              reason: `Missed ${missedCheckpoints} checkpoint${
                missedCheckpoints === 1 ? "" : "s"
              }`,
              academicYear: period.academicYear,
              semester: period.semester,
              status,
              paidAt,
              paidBy,
              payment,
              waivedAt,
              waivedBy,
              waiverReason,
            },
          },
          {
            upsert: true,
            new: true,
            setDefaultsOnInsert: true,
            runValidators: true,
          },
        ),
      );
    }
    return res.json({
      success: true,
      count: fines.length,
      amount,
      totalDays,
      totalCheckpoints,
      message:
        fines.length > 0
          ? `Generated ${fines.length} attendance ${
              fines.length === 1 ? "fine" : "fines"
            } (₱${amount.toFixed(2)} per missed checkpoint over ${totalCheckpoints} ${
              totalCheckpoints === 1 ? "checkpoint" : "checkpoints"
            }).`
          : "No missed checkpoints to fine for this event.",
      data: fines,
    });
  } catch (error) {
    console.error("Error finalizing attendance fines:", error);
    return res.status(500).json({
      success: false,
      message: "Could not generate attendance fines.",
    });
  }
};

const getEventAttendance = async (req, res) => {
  try {
    const event = await Event.findOne({
      _id: req.params.id,
      org: req.user.organization,
    });
    if (!event) {
      return res.status(404).json({
        success: false,
        message: "Event not found for your organization.",
      });
    }

    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(
      200,
      Math.max(1, Number.parseInt(req.query.limit, 10) || 50),
    );
    const skip = (page - 1) * limit;
    const query = String(req.query.q || "").trim();
    const requestedDay = Number.parseInt(req.query.day, 10);
    const dayFilter =
      Number.isInteger(requestedDay) && requestedDay > 0 ? requestedDay : null;

    const checkpoints = getCreatedAttendanceCheckpoints(event).filter(
      (checkpoint) => !dayFilter || Number(checkpoint.day) === dayFilter,
    );
    const days = (event.attendanceDays || [])
      .map((attendanceDay) => ({
        day: attendanceDay.day,
        date: attendanceDay.date,
      }))
      .sort((first, second) => first.day - second.day);

    // The summary is always for the whole event, not just the current page or
    // the active search, so the counters stay stable while paging.
    const summaryRows = await EventAttendance.aggregate([
      { $match: { event: event._id } },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]);
    const joined = summaryRows.reduce((sum, row) => sum + row.count, 0);
    const present =
      summaryRows.find((row) => row._id === "Present")?.count || 0;
    const summary = {
      total: Number(event.expectedAttendees) || 0,
      joined,
      pending: joined - present,
      present,
    };

    const filter = { event: event._id };
    let searchMatchedNothing = false;

    if (query) {
      const regex = new RegExp(escapeRegex(query), "i");
      // Resolve the search against the roster and user accounts first. The
      // attendance query is then constrained by indexed _id lists instead of
      // filtering on populated fields (which MongoDB cannot do in a find()).
      const [matchingMembers, matchingUsers] = await Promise.all([
        Member.find({
          organization: event.org,
          $or: [{ name: regex }, { idNumber: regex }, { email: regex }],
        })
          .select("_id")
          .limit(1000)
          .lean(),
        User.find({
          $or: [{ name: regex }, { email: regex }],
        })
          .select("_id")
          .limit(1000)
          .lean(),
      ]);
      const searchConditions = [];
      if (matchingMembers.length) {
        searchConditions.push({
          member: { $in: matchingMembers.map((member) => member._id) },
        });
      }
      if (matchingUsers.length) {
        searchConditions.push({
          student: { $in: matchingUsers.map((user) => user._id) },
        });
      }
      if (searchConditions.length) {
        filter.$or = searchConditions;
      } else {
        searchMatchedNothing = true;
      }
    }

    let records = [];
    let total = 0;
    if (!searchMatchedNothing) {
      [records, total] = await Promise.all([
        EventAttendance.find(filter)
          .select(
            "student member status joinedAt days presentAt morningInAt lunchOutAt afternoonInAt afternoonOutAt morningInVia lunchOutVia afternoonInVia afternoonOutVia lastMarkedVia lastManualReason",
          )
          .populate("student", "name email")
          .populate("member", "idNumber name")
          .sort({ status: 1, joinedAt: 1, _id: 1 })
          .skip(skip)
          .limit(limit)
          .lean(),
        EventAttendance.countDocuments(filter),
      ]);
    }

    // Only ship the selected day's checkpoints. This cuts the payload and the
    // rendered table from (days × 4) columns down to 4.
    if (dayFilter) {
      records = records.map((record) => ({
        ...record,
        days: (record.days || []).filter(
          (day) => Number(day.day) === dayFilter,
        ),
      }));
    }

    // Surface the finalized fine (if any) per student so officers can see the
    // effect of "Finalize absent-student fines" right in the roster.
    const fineRecords = await AttendanceFine.find({ event: event._id })
      .select(
        "student amount rate missedCheckpoints status waivedAt waiverReason paidAt",
      )
      .lean();
    const fineByStudent = new Map(
      fineRecords.map((fine) => [String(fine.student), fine]),
    );
    records = records.map((record) => ({
      ...record,
      fine:
        fineByStudent.get(String(record.student?._id || record.student)) ||
        null,
    }));

    const pages = Math.max(1, Math.ceil(total / limit));

    return res.json({
      success: true,
      data: records,
      summary,
      checkpoints,
      days,
      filters: { q: query, day: dayFilter },
      pagination: {
        page,
        limit,
        total,
        pages,
        hasMore: page < pages,
      },
    });
  } catch (error) {
    console.error("Error fetching event attendance:", error);
    return res.status(500).json({
      success: false,
      message: "Could not fetch event attendance.",
    });
  }
};

// DELETE /events/:id — secretary-only "undo" for a created event.
// Allowed only while no student has joined and no fines exist, so
// attendance history is never destroyed. Removing the event frees its
// adopted resolution for reuse.
const deleteEvent = async (req, res) => {
  try {
    const event = await Event.findOne({
      _id: req.params.id,
      org: req.user.organization,
    });
    if (!event) {
      return res.status(404).json({
        success: false,
        message: "Event not found for your organization.",
      });
    }
    const [attendanceCount, fineCount] = await Promise.all([
      EventAttendance.countDocuments({ event: event._id }),
      AttendanceFine.countDocuments({ event: event._id }),
    ]);
    if (attendanceCount > 0 || fineCount > 0) {
      return res.status(409).json({
        success: false,
        message:
          "Students have already joined this event, so it can no longer be removed.",
      });
    }
    await event.deleteOne();
    return res.json({ success: true, message: "Event removed successfully." });
  } catch (error) {
    console.error("Error deleting event:", error);
    return res.status(500).json({
      success: false,
      message: "Could not remove the event.",
    });
  }
};

module.exports = {
  getEvents,
  createEvent,
  deleteEvent,
  getLifecycle,
  generateAttendanceQr,
  getCreatedAttendanceQrs,
  revokeAttendanceQr,
  configureAttendanceSchedule,
  joinEvent,
  scanAttendanceQr,
  markManualAttendance,
  getMyAttendance,
  getMyAttendanceFines,
  listOrganizationAttendanceFines,
  waiveAttendanceFine,
  unwaiveAttendanceFine,
  getEventAttendance,
  configureAttendanceFine,
  finalizeEventAttendanceFines,
  computeMissedCheckpoints,
  parseAttendanceCode,
  getCreatedAttendanceCheckpoints,
  STUDENT_MEMBER_ROLES,
};
