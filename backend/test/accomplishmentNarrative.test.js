const test = require("node:test");
const assert = require("node:assert/strict");

const {
  buildAccomplishmentNarrative,
  buildActivitySentence,
  buildProjectParagraph,
  countLabel,
  formatList,
} = require("../src/util/accomplishmentNarrative");
const {
  resolveDocumentPeriod,
  buildAccomplishmentPayload,
} = require("../src/controllers/organizationDocumentController");

const organization = { name: "CICS Student Organization", acronym: "CICSSO" };
const period = { academicYear: "2024-2025", semester: "1st Semester" };

test("countLabel keeps the numeral beside the number word", () => {
  assert.equal(countLabel(3, "activity", "activities"), "three (3) activities");
  assert.equal(countLabel(1, "meeting"), "one (1) meeting");
  assert.equal(countLabel(0, "resolution"), "zero (0) resolutions");
});

test("formatList joins items with an Oxford comma", () => {
  assert.equal(formatList(["a", "b", "c"]), "a, b, and c");
  assert.equal(formatList(["a", "b"]), "a and b");
});

test("the introduction names the organization and the period totals", () => {
  const text = buildAccomplishmentNarrative({
    organization,
    period,
    plan: { title: "CICSSO Plan" },
    projects: [],
    activities: [],
    meetings: [],
    resolutions: [],
    financials: null,
    stats: {
      programs: 2,
      projects: 4,
      activities: 3,
      meetings: 2,
      resolutions: 1,
      participants: 0,
    },
  }).introduction;

  assert.match(text, /CICSSO/);
  assert.match(text, /1st Semester of Academic Year 2024-2025/);
  assert.match(text, /three \(3\) activities/);
  assert.match(text, /one \(1\) resolution/);
});

test("generated narrative avoids typographic dashes", () => {
  const narrative = buildAccomplishmentNarrative({
    organization,
    period,
    plan: null,
    projects: [
      {
        key: "p1",
        programService: "Community Extension",
        title: "Tree Planting",
        objectives: "promote environmental awareness",
        targetGroup: "CICS students",
        activities: "Tree planting and clean up drive",
        timeFrame: "September 2024",
      },
    ],
    activities: [
      {
        key: "event:1",
        projectKey: "p1",
        title: "Tree Planting",
        dateLabel: "September 12, 2024",
        venue: "Barangay Tanza",
        description: "Volunteers planted seedlings along the riverbank.",
        expectedAttendees: 50,
        presentCount: 42,
      },
    ],
    meetings: [],
    resolutions: [],
    financials: { totalCollected: 1200, totalDisbursed: 500 },
    stats: {
      programs: 1,
      projects: 1,
      activities: 1,
      meetings: 0,
      resolutions: 0,
      participants: 42,
    },
  });

  const combined = JSON.stringify(narrative);
  assert.equal(/[\u2013\u2014]/.test(combined), false);
});

test("an activity sentence includes the venue and attendance", () => {
  const { sentence } = buildActivitySentence({
    key: "event:1",
    title: "CICS Mini Olympics",
    dateLabel: "October 14, 2024",
    venue: "MarSU Grandstand",
    description: "Students competed in various sports.",
    expectedAttendees: 60,
    presentCount: 55,
  });

  assert.match(sentence, /CICS Mini Olympics was conducted on October 14, 2024 at MarSU Grandstand/);
  assert.match(sentence, /55 verified participants/);
});

test("a project paragraph reports missing activities instead of staying blank", () => {
  const { paragraph } = buildProjectParagraph({
    project: {
      key: "p1",
      programService: "Sports Development",
      title: "Intramurals",
      objectives: "strengthen camaraderie",
      targetGroup: "CICS students",
      activities: "Sports clinics",
      timeFrame: "October 2024",
    },
    activities: [],
    meetings: [],
  });

  assert.match(paragraph, /No activity or meeting was recorded/);
});

test("Annual Report submissions honor a selected past period", () => {
  const result = resolveDocumentPeriod(
    "Annual Report",
    { schoolYear: "2023-2024", semester: "2nd Semester" },
    { academicYear: "2026-2027", semester: "1st Semester" },
  );

  assert.deepEqual(result, {
    academicYear: "2023-2024",
    semester: "2nd Semester",
  });
});

test("Organization Plans ignore a requested period and stay on the active year", () => {
  const result = resolveDocumentPeriod(
    "Activity Plan",
    { schoolYear: "2023-2024", semester: "2nd Semester" },
    { academicYear: "2026-2027", semester: "1st Semester" },
  );

  assert.deepEqual(result, { academicYear: "2026-2027" });
});

test("photo metadata is aligned with the uploaded proof photos", () => {
  const payload = buildAccomplishmentPayload({
    body: {
      accomplishment: JSON.stringify({
        narrative: { introduction: "Draft introduction." },
        stats: { activities: 2 },
        period: { academicYear: "2024-2025", semester: "1st Semester" },
      }),
      photoMeta: JSON.stringify([
        { activityKey: "event:1", activityTitle: "Tree Planting", caption: "Seedlings", order: 0 },
      ]),
    },
    photoFiles: [
      {
        originalname: "proof.jpg",
        filename: "organization-document-proof.jpg",
        mimetype: "image/jpeg",
        size: 2048,
      },
    ],
  });

  assert.equal(payload.photos.length, 1);
  assert.equal(payload.photos[0].activityKey, "event:1");
  assert.equal(payload.photos[0].caption, "Seedlings");
  assert.equal(payload.photos[0].path, "/uploads/organization-documents/organization-document-proof.jpg");
  assert.equal(payload.narrative.introduction, "Draft introduction.");
  assert.equal(payload.stats.activities, 2);
});
