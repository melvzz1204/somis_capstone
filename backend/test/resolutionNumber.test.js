const test = require("node:test");
const assert = require("node:assert/strict");

const {
  normalizeOrganizationAcronym,
  getResolutionSeriesYear,
  formatResolutionNumber,
  extractResolutionSequence,
} = require("../src/util/resolutionNumber");

test("resolution numbers use the org acronym, academic year, and padded sequence", () => {
  assert.equal(
    formatResolutionNumber({
      acronym: "CICSSO",
      seriesYear: 2026,
      sequence: 1,
    }),
    "CICSSO-RES-2026-001",
  );
  assert.equal(
    formatResolutionNumber({
      acronym: "cicsso",
      seriesYear: 2026,
      sequence: 42,
    }),
    "CICSSO-RES-2026-042",
  );
  assert.equal(
    formatResolutionNumber({
      acronym: "CICSSO",
      seriesYear: 2026,
      sequence: 1234,
    }),
    "CICSSO-RES-2026-1234",
  );
});

test("organization acronyms are sanitized with an ORG fallback", () => {
  assert.equal(normalizeOrganizationAcronym("CICSSO-SSO"), "CICSSOSSO");
  assert.equal(normalizeOrganizationAcronym("  cit "), "CIT");
  assert.equal(normalizeOrganizationAcronym(""), "ORG");
  assert.equal(normalizeOrganizationAcronym(null), "ORG");
});

test("the series year comes from the academic year start", () => {
  assert.equal(getResolutionSeriesYear("2026-2027"), 2026);
  assert.equal(getResolutionSeriesYear("2025-2026"), 2025);

  const fallback = new Date("2030-05-01T00:00:00.000Z");
  assert.equal(getResolutionSeriesYear("invalid", fallback), 2030);
  assert.equal(getResolutionSeriesYear("", fallback), 2030);
});

test("the sequence is recovered from new, old, and resubmitted numbers", () => {
  assert.equal(extractResolutionSequence("CICSSO-RES-2026-001"), 1);
  assert.equal(extractResolutionSequence("RES-2026-005"), 5);
  assert.equal(extractResolutionSequence("CICSSO-RES-2026-005-RE2"), 5);
  assert.equal(extractResolutionSequence(""), 0);
  assert.equal(extractResolutionSequence("not-a-number"), 0);
});
