const test = require("node:test");
const assert = require("node:assert/strict");
const {
  getCreatedAttendanceCheckpoints,
  getLifecycle,
  parseAttendanceCode,
  computeMissedCheckpoints,
  STUDENT_MEMBER_ROLES,
} = require("../src/controllers/eventController");

const validCode = (phase = "invalid") =>
  JSON.stringify({
    type: "somis-event-attendance",
    version: 1,
    eventId: "64b000000000000000000001",
    phase,
    token: "random-secret-token",
  });

test("parseAttendanceCode accepts each attendance checkpoint", () => {
  for (const phase of [
    "morning_in",
    "lunch_out",
    "afternoon_in",
    "afternoon_out",
  ]) {
    assert.equal(parseAttendanceCode(validCode(phase)).phase, phase);
  }
});

test("parseAttendanceCode rejects malformed and unsupported payloads", () => {
  assert.equal(parseAttendanceCode("not-json"), null);
  assert.equal(parseAttendanceCode(JSON.stringify({})), null);
  assert.equal(
    parseAttendanceCode(
      JSON.stringify({
        type: "another-system",
        version: 1,
        eventId: "64b000000000000000000001",
        phase: "advance",
        token: "secret",
      }),
    ),
    null,
  );
  assert.equal(parseAttendanceCode(validCode("onsite")), null);
  assert.equal(parseAttendanceCode(validCode("advance")), null);
  assert.equal(parseAttendanceCode(validCode("final")), null);
});

test("created attendance checkpoints only include QR codes made by the secretary", () => {
  const event = {
    attendanceDays: [
      {
        day: 1,
        date: new Date("2026-08-29T00:00:00.000Z"),
        attendanceQr: {
          morning_in: { generatedAt: new Date("2026-08-28T10:00:00.000Z") },
          lunch_out: { code: "created-morning-out-code" },
          afternoon_in: {},
          afternoon_out: {},
        },
      },
    ],
  };

  assert.deepEqual(
    getCreatedAttendanceCheckpoints(event).map(({ day, phase, field }) => ({
      day,
      phase,
      field,
    })),
    [
      { day: 1, phase: "morning_in", field: "morningInAt" },
      { day: 1, phase: "lunch_out", field: "lunchOutAt" },
    ],
  );
});

test("attendance endpoints also admit dual-member officers", () => {
  assert.deepEqual([...STUDENT_MEMBER_ROLES].sort(), [
    "org_admin",
    "pio",
    "secretary",
    "student",
    "treasurer",
  ]);
  assert.equal(STUDENT_MEMBER_ROLES.has("student"), true);
  assert.equal(STUDENT_MEMBER_ROLES.has("adviser"), false);
  assert.equal(STUDENT_MEMBER_ROLES.has("dean"), false);
});

test("getLifecycle reports upcoming, ongoing, ended, and cancelled events", () => {
  const now = Date.parse("2026-08-14T10:00:00.000Z");
  const baseEvent = {
    startDateTime: new Date(now + 60_000),
    endDateTime: new Date(now + 120_000),
    status: "Scheduled",
  };

  assert.deepEqual(getLifecycle(baseEvent, now), {
    lifecycleStatus: "Upcoming",
    countdownTo: baseEvent.startDateTime,
  });
  assert.deepEqual(
    getLifecycle(
      {
        ...baseEvent,
        startDateTime: new Date(now),
      },
      now,
    ),
    { lifecycleStatus: "Ongoing", countdownTo: baseEvent.endDateTime },
  );
  assert.deepEqual(
    getLifecycle(
      {
        ...baseEvent,
        startDateTime: new Date(now - 120_000),
        endDateTime: new Date(now),
      },
      now,
    ),
    { lifecycleStatus: "Ended", countdownTo: null },
  );
  assert.deepEqual(getLifecycle({ ...baseEvent, status: "Cancelled" }, now), {
    lifecycleStatus: "Cancelled",
    countdownTo: null,
  });
});

const allPhases = (day) => ({
  day,
  morningInAt: new Date(),
  lunchOutAt: new Date(),
  afternoonInAt: new Date(),
  afternoonOutAt: new Date(),
});

test("computeMissedCheckpoints counts every missed checkpoint across all days", () => {
  // 5 days × 4 checkpoints, no check-ins at all.
  assert.equal(computeMissedCheckpoints({ days: [] }, 5), 20);

  // One checkpoint on day 1 only — the other 19 are still fined.
  assert.equal(
    computeMissedCheckpoints(
      { days: [{ day: 1, presentAt: new Date(), morningInAt: new Date() }] },
      5,
    ),
    19,
  );

  // Full attendance every day.
  assert.equal(
    computeMissedCheckpoints({ days: [1, 2, 3, 4, 5].map(allPhases) }, 5),
    0,
  );
});

test("computeMissedCheckpoints counts each checkpoint separately in the same day", () => {
  // Two of four checkpoints made on day 2 of a 3-day event → 10 missed.
  assert.equal(
    computeMissedCheckpoints(
      {
        days: [
          {
            day: 2,
            morningInAt: new Date(),
            afternoonOutAt: new Date(),
          },
        ],
      },
      3,
    ),
    10,
  );
});

test("computeMissedCheckpoints does not treat presentAt as a checkpoint", () => {
  assert.equal(
    computeMissedCheckpoints({ days: [{ day: 1, presentAt: new Date() }] }, 1),
    4,
  );
});

test("computeMissedCheckpoints handles legacy single-day top-level records", () => {
  assert.equal(
    computeMissedCheckpoints(
      { status: "Present", presentAt: new Date(), morningInAt: new Date() },
      1,
    ),
    3,
  );
  assert.equal(computeMissedCheckpoints({ status: "Pending" }, 1), 4);
});
