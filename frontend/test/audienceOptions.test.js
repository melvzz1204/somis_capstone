import test from "node:test";
import assert from "node:assert/strict";

import {
  AUDIENCE_ALL_MEMBERS,
  AUDIENCE_LEGACY_ALL_MEMBERS,
  AUDIENCE_ORG_OFFICERS,
  audienceYearLevel,
  buildAudienceGroups,
  buildAudienceOptions,
  composeAudienceLabel,
  isAllMembersLabel,
  matchAudienceMembers,
  memberProgramLabel,
  parseAudienceSelection,
  programShortLabel,
} from "../src/util/audienceOptions.js";

const roster = [
  { email: "a@example.com", year: "2nd Year", program: "BS Information Technology", section: "BSIT 2-A", role: "Member" },
  { email: "b@example.com", year: "1st Year", program: "BS Information Technology", section: "BSIT 1-A", role: "Member" },
  { email: "c@example.com", year: "1st Year", program: "BS Information Systems", section: "BSIS 1-A", role: "Member" },
  { email: "d@example.com", year: "2nd Year", program: "BS Information Systems", section: "BSIS 2-A", role: "Member" },
  { email: "adviser@example.com", year: "1st Year", program: "BS Information Technology", section: "BSIT 1-A", role: "Faculty Adviser" },
];

test("program labels shorten catalog names and fall back to the section prefix", () => {
  assert.equal(programShortLabel("BS Information Technology"), "BSIT");
  assert.equal(programShortLabel("BS Information Systems"), "BSIS");
  assert.equal(programShortLabel("bsit"), "BSIT");
  assert.equal(memberProgramLabel({ section: "BSIT 1-A" }), "BSIT");
  assert.equal(memberProgramLabel({ program: "", section: "" }), "");
});

test("audience groups cascade from the selected program and year", () => {
  assert.deepEqual(buildAudienceGroups(roster).programs, ["BSIS", "BSIT"]);
  assert.deepEqual(buildAudienceGroups(roster).years, ["1st Year", "2nd Year"]);

  const bsit = buildAudienceGroups(roster, { program: "BSIT" });
  assert.deepEqual(bsit.years, ["1st Year", "2nd Year"]);
  assert.deepEqual(bsit.sections, ["BSIT 1-A", "BSIT 2-A"]);

  const bsitFirst = buildAudienceGroups(roster, {
    program: "BSIT",
    year: "1st Year",
  });
  assert.deepEqual(bsitFirst.sections, ["BSIT 1-A"]);
});

test("the advisor and dean are excluded from audience groups", () => {
  assert.deepEqual(buildAudienceGroups(roster).programs, ["BSIS", "BSIT"]);
  assert.equal(matchAudienceMembers(roster, { program: "BSIT" }).length, 2);
});

test("the saved label composes the three columns", () => {
  assert.equal(composeAudienceLabel({}), AUDIENCE_ALL_MEMBERS);
  assert.equal(composeAudienceLabel({ program: "BSIT" }), "All BSIT");
  assert.equal(composeAudienceLabel({ year: "1st Year" }), "All 1st Year");
  assert.equal(
    composeAudienceLabel({ program: "BSIT", year: "1st Year" }),
    "BSIT 1st Year",
  );
  assert.equal(
    composeAudienceLabel({ section: "BSIT 1-A" }),
    "BSIT 1-A",
  );
  assert.equal(
    composeAudienceLabel({
      program: "BSIT",
      year: "1st Year",
      section: "BSIT 1-A",
    }),
    "BSIT 1st Year - BSIT 1-A",
  );
});

test("a saved label is parsed back into the three columns", () => {
  assert.deepEqual(parseAudienceSelection("All org members", roster), {
    program: "",
    year: "",
    section: "",
  });
  assert.deepEqual(
    parseAudienceSelection(AUDIENCE_LEGACY_ALL_MEMBERS, roster),
    { program: "", year: "", section: "" },
  );
  assert.deepEqual(parseAudienceSelection("1st Year only", roster), {
    program: "",
    year: "1st Year",
    section: "",
  });
  assert.deepEqual(parseAudienceSelection("All BSIT", roster), {
    program: "BSIT",
    year: "",
    section: "",
  });
  assert.deepEqual(parseAudienceSelection("BSIT 1st Year", roster), {
    program: "BSIT",
    year: "1st Year",
    section: "",
  });
  assert.deepEqual(parseAudienceSelection("BSIT 1-A", roster), {
    program: "",
    year: "",
    section: "BSIT 1-A",
  });
  assert.equal(parseAudienceSelection("All University Students", roster), null);
});

test("members are matched by the chosen columns", () => {
  assert.equal(matchAudienceMembers(roster, {}).length, 4);
  assert.equal(matchAudienceMembers(roster, { program: "BSIT" }).length, 2);
  assert.equal(
    matchAudienceMembers(roster, { program: "BSIT", year: "1st Year" }).length,
    1,
  );
  assert.equal(
    matchAudienceMembers(roster, { section: "BSIS 2-A" }).length,
    1,
  );
});

test("org officers audience targets the officer roster only", () => {
  const officerRoster = [
    { email: "pres@example.com", role: "President" },
    { email: "sec@example.com", role: "Secretary" },
    { email: "member@example.com", role: "Member" },
    { email: "adviser@example.com", role: "Faculty Adviser" },
  ];

  assert.equal(
    composeAudienceLabel({ program: AUDIENCE_ORG_OFFICERS }),
    AUDIENCE_ORG_OFFICERS,
  );
  assert.deepEqual(
    parseAudienceSelection(AUDIENCE_ORG_OFFICERS, officerRoster),
    { program: AUDIENCE_ORG_OFFICERS, year: "", section: "" },
  );
  assert.deepEqual(
    parseAudienceSelection("All Org Officers", officerRoster),
    { program: AUDIENCE_ORG_OFFICERS, year: "", section: "" },
  );
  assert.deepEqual(
    matchAudienceMembers(officerRoster, {
      program: AUDIENCE_ORG_OFFICERS,
    }).map((member) => member.role),
    ["President", "Secretary"],
  );
});

test("all-members labels include the legacy literal", () => {
  assert.equal(isAllMembersLabel(AUDIENCE_ALL_MEMBERS), true);
  assert.equal(isAllMembersLabel(AUDIENCE_LEGACY_ALL_MEMBERS), true);
  assert.equal(isAllMembersLabel("All BSIT"), false);
});

test("the original one-column list still starts with all members", () => {
  assert.deepEqual(buildAudienceOptions(roster), [
    AUDIENCE_ALL_MEMBERS,
    "1st Year only",
    "2nd Year only",
  ]);
  assert.deepEqual(buildAudienceOptions([]), [AUDIENCE_ALL_MEMBERS]);
});

test("audienceYearLevel reads the year behind a label", () => {
  assert.equal(audienceYearLevel("1st Year only"), "1st Year");
  assert.equal(audienceYearLevel("Grade 11 only"), "Grade 11");
  assert.equal(audienceYearLevel(AUDIENCE_ALL_MEMBERS), "");
  assert.equal(audienceYearLevel(AUDIENCE_LEGACY_ALL_MEMBERS), "");
  assert.equal(audienceYearLevel("All University Students"), "");
  assert.equal(audienceYearLevel(""), "");
});
