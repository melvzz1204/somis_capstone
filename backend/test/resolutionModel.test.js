const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const Resolution = require("../src/models/Resolution");

const baseProposal = () => ({
  proposalTitle: "Leadership Summit",
  activityCategory: "Academic",
  projectObjectives: "Raise leadership competencies.",
  projectDescription: "A full-day officer training summit.",
  requestedStartDateTime: new Date("2026-03-01T01:00:00.000Z"),
  requestedEndDateTime: new Date("2026-03-01T05:00:00.000Z"),
  targetVenue: "AVR",
  expectedAttendees: 50,
  targetAudience: "Org Members Only",
  totalBudgetAllocation: 1000,
  sourceOfFunds: "Organization funds",
  projectLeadPerson: "Jane Doe",
  projectLeadContact: "jane@example.com",
});

const baseResolution = (overrides = {}) => ({
  org: new mongoose.Types.ObjectId(),
  meeting: new mongoose.Types.ObjectId(),
  title: "A Resolution Adopting the Leadership Summit",
  resolvedClauses: ["RESOLVED, that the leadership summit be adopted."],
  activityProposal: baseProposal(),
  createdBy: new mongoose.Types.ObjectId(),
  status: "Draft",
  ...overrides,
});

test("a well-formed draft resolution passes validation", async () => {
  await new Resolution(baseResolution()).validate();
});

test("a resolution title is stored in uppercase", async () => {
  const doc = new Resolution(
    baseResolution({ title: "  intrams 2026 resolution  " }),
  );
  await doc.validate();
  assert.equal(doc.title, "INTRAMS 2026 RESOLUTION");
});

test("a roster-derived audience is accepted", async () => {
  const doc = new Resolution(
    baseResolution({
      activityProposal: {
        ...baseProposal(),
        targetAudience: "1st Year only",
      },
    }),
  );
  await doc.validate();
  assert.equal(doc.activityProposal.targetAudience, "1st Year only");
});

test("an empty target audience is rejected", async () => {
  const doc = new Resolution(
    baseResolution({
      activityProposal: {
        ...baseProposal(),
        targetAudience: "   ",
      },
    }),
  );

  await assert.rejects(doc.validate(), (error) => {
    assert.ok(error.errors["activityProposal.targetAudience"]);
    return true;
  });
});

test("the three audience columns are stored with the composed label", async () => {
  const doc = new Resolution(
    baseResolution({
      activityProposal: {
        ...baseProposal(),
        targetAudience: "BSIT 1st Year - BSIT 1-A",
        targetProgram: "BSIT",
        targetYearLevel: "1st Year",
        targetSection: "BSIT 1-A",
      },
    }),
  );
  await doc.validate();
  assert.equal(doc.activityProposal.targetProgram, "BSIT");
  assert.equal(doc.activityProposal.targetYearLevel, "1st Year");
  assert.equal(doc.activityProposal.targetSection, "BSIT 1-A");
});

test("audience columns default to empty strings for older records", async () => {
  const doc = new Resolution(baseResolution());
  await doc.validate();
  assert.equal(doc.activityProposal.targetProgram, "");
  assert.equal(doc.activityProposal.targetYearLevel, "");
  assert.equal(doc.activityProposal.targetSection, "");
});

test("new resolutions start with no resubmission lineage", async () => {
  const doc = new Resolution(baseResolution());
  await doc.validate();
  assert.equal(doc.resubmissionOf, null);
  assert.equal(doc.resubmitCount, 0);
  assert.equal(doc.baseResolutionNumber, "");
});

test("embedded proposal end before start is rejected", async () => {
  const doc = new Resolution(
    baseResolution({
      activityProposal: {
        ...baseProposal(),
        requestedStartDateTime: new Date("2026-03-01T05:00:00.000Z"),
        requestedEndDateTime: new Date("2026-03-01T01:00:00.000Z"),
      },
    }),
  );

  await assert.rejects(doc.validate(), (error) => {
    assert.ok(error.errors["activityProposal.requestedEndDateTime"]);
    return true;
  });
});

test("choosing Others requires a typed activity category", async () => {
  const doc = new Resolution(
    baseResolution({
      activityProposal: {
        ...baseProposal(),
        activityCategory: "Others",
        activityCategoryOther: "  ",
      },
    }),
  );

  await assert.rejects(doc.validate(), (error) => {
    assert.ok(error.errors["activityProposal.activityCategoryOther"]);
    return true;
  });
});

test("a typed Others category is saved on the proposal", async () => {
  const doc = new Resolution(
    baseResolution({
      activityProposal: {
        ...baseProposal(),
        activityCategory: "Others",
        activityCategoryOther: "Cultural Presentation",
      },
    }),
  );

  await doc.validate();
  assert.equal(
    doc.activityProposal.activityCategoryOther,
    "Cultural Presentation",
  );
});

test("choosing Others as the venue requires a typed venue", async () => {
  const doc = new Resolution(
    baseResolution({
      activityProposal: {
        ...baseProposal(),
        targetVenue: "Others",
        targetVenueOther: "   ",
      },
    }),
  );

  await assert.rejects(doc.validate(), (error) => {
    assert.ok(error.errors["activityProposal.targetVenueOther"]);
    return true;
  });
});

test("a typed venue is saved on the proposal", async () => {
  const doc = new Resolution(
    baseResolution({
      activityProposal: {
        ...baseProposal(),
        targetVenue: "Others",
        targetVenueOther: "Rooftop Garden",
      },
    }),
  );

  await doc.validate();
  assert.equal(doc.activityProposal.targetVenueOther, "Rooftop Garden");
});

test("funding rows with names and amounts validate", async () => {
  const doc = new Resolution(
    baseResolution({
      activityProposal: {
        ...baseProposal(),
        fundSources: [
          { name: "Organization funds", amount: 600 },
          { name: "Dues Collection: Org Dues", amount: 400 },
        ],
      },
    }),
  );

  await doc.validate();
  assert.equal(doc.activityProposal.fundSources.length, 2);
  assert.equal(doc.activityProposal.fundSources[1].amount, 400);
});

test("a funding row basis defaults to Manual", async () => {
  const doc = new Resolution(
    baseResolution({
      activityProposal: {
        ...baseProposal(),
        fundSources: [{ name: "Organization funds", amount: 100 }],
      },
    }),
  );

  await doc.validate();
  assert.equal(doc.activityProposal.fundSources[0].basis, "Manual");
});

test("a valid funding basis is saved", async () => {
  const doc = new Resolution(
    baseResolution({
      activityProposal: {
        ...baseProposal(),
        fundSources: [
          { name: "Organization funds", amount: 100, basis: "Collected" },
        ],
      },
    }),
  );

  await doc.validate();
  assert.equal(doc.activityProposal.fundSources[0].basis, "Collected");
});

test("an invalid funding basis is rejected", async () => {
  const doc = new Resolution(
    baseResolution({
      activityProposal: {
        ...baseProposal(),
        fundSources: [
          { name: "Organization funds", amount: 100, basis: "Guessed" },
        ],
      },
    }),
  );

  await assert.rejects(doc.validate(), (error) => {
    assert.ok(error.errors["activityProposal.fundSources.0.basis"]);
    return true;
  });
});

test("funding detail fields are saved", async () => {
  const doc = new Resolution(
    baseResolution({
      activityProposal: {
        ...baseProposal(),
        fundSources: [
          {
            name: "CICSSO Intrams Fee",
            amount: 194400,
            basis: "Expected",
            sourceType: "Dues",
            studentCount: 405,
            collectedAmount: 0,
            expectedCollection: 194400,
            ratePerStudent: 480,
          },
        ],
      },
    }),
  );

  await doc.validate();
  const row = doc.activityProposal.fundSources[0];
  assert.equal(row.sourceType, "Dues");
  assert.equal(row.studentCount, 405);
  assert.equal(row.collectedAmount, 0);
  assert.equal(row.expectedCollection, 194400);
  assert.equal(row.ratePerStudent, 480);
});

test("a collection-only proposal stores its type and target year level", async () => {
  const doc = new Resolution(
    baseResolution({
      activityProposal: {
        ...baseProposal(),
        proposalType: "collection",
        requiresFeeCollection: true,
        duesCollectionTitle: "CICSSO Fee",
        duesCollectionCategory: "organization_fee",
        duesCollectionCategoryLabel: "CICSSO Fee",
        duesCollectionAmount: 480,
        duesCollectionTargetYearLevel: "2nd Year",
      },
    }),
  );

  await doc.validate();
  assert.equal(doc.activityProposal.proposalType, "collection");
  assert.equal(
    doc.activityProposal.duesCollectionTargetYearLevel,
    "2nd Year",
  );
});

test("a borrowed funding source stores the lender and due date", async () => {
  const lenderFeeId = new mongoose.Types.ObjectId();
  const dueDate = new Date("2026-06-30T00:00:00.000Z");
  const doc = new Resolution(
    baseResolution({
      activityProposal: {
        ...baseProposal(),
        fundSources: [
          {
            name: "Borrowed from CICSSO Intrams Fee",
            amount: 5000,
            basis: "Borrowed",
            sourceType: "Borrowed",
            borrowedFromType: "Dues",
            borrowedFromFee: lenderFeeId,
            borrowedFromName: "",
            repaymentDueDate: dueDate,
            borrowingNotes: "Repay after the summit.",
          },
        ],
      },
    }),
  );

  await doc.validate();
  const row = doc.activityProposal.fundSources[0];
  assert.equal(row.basis, "Borrowed");
  assert.equal(row.sourceType, "Borrowed");
  assert.equal(row.borrowedFromType, "Dues");
  assert.equal(String(row.borrowedFromFee), String(lenderFeeId));
  assert.equal(row.repaymentDueDate.toISOString(), dueDate.toISOString());
  assert.equal(row.borrowingNotes, "Repay after the summit.");
});

test("an invalid borrowed lender type is rejected", async () => {
  const doc = new Resolution(
    baseResolution({
      activityProposal: {
        ...baseProposal(),
        fundSources: [
          {
            name: "Borrowed from someone",
            amount: 5000,
            sourceType: "Borrowed",
            borrowedFromType: "Relative",
          },
        ],
      },
    }),
  );

  await assert.rejects(doc.validate(), (error) => {
    assert.ok(
      error.errors["activityProposal.fundSources.0.borrowedFromType"],
    );
    return true;
  });
});

test("an invalid funding source type is rejected", async () => {
  const doc = new Resolution(
    baseResolution({
      activityProposal: {
        ...baseProposal(),
        fundSources: [
          {
            name: "Organization funds",
            amount: 100,
            sourceType: "Guessed",
          },
        ],
      },
    }),
  );

  await assert.rejects(doc.validate(), (error) => {
    assert.ok(error.errors["activityProposal.fundSources.0.sourceType"]);
    return true;
  });
});

test("a negative funding amount is rejected", async () => {
  const doc = new Resolution(
    baseResolution({
      activityProposal: {
        ...baseProposal(),
        fundSources: [{ name: "Organization funds", amount: -1 }],
      },
    }),
  );

  await assert.rejects(doc.validate(), (error) => {
    assert.ok(error.errors["activityProposal.fundSources.0.amount"]);
    return true;
  });
});

test("a resolution with no clauses is accepted (text lives in the attachment)", async () => {
  const doc = new Resolution(
    baseResolution({ resolvedClauses: [], whereasClauses: [] }),
  );

  await doc.validate();
  assert.deepEqual(doc.resolvedClauses, []);
});

test("blank clauses are trimmed away, leaving only real clauses", async () => {
  const doc = new Resolution(
    baseResolution({
      whereasClauses: ["  ", "WHEREAS, the org has planned a summit;"],
      resolvedClauses: ["   ", "RESOLVED, that it proceed."],
    }),
  );

  await doc.validate();
  assert.deepEqual(doc.whereasClauses, [
    "WHEREAS, the org has planned a summit;",
  ]);
  assert.deepEqual(doc.resolvedClauses, ["RESOLVED, that it proceed."]);
});

test("a non-draft resolution requires a resolution number", async () => {
  const doc = new Resolution(
    baseResolution({ status: "Submitted", resolutionNumber: "" }),
  );

  await assert.rejects(doc.validate(), (error) => {
    assert.ok(error.errors.resolutionNumber);
    return true;
  });
});

test("adopting a resolution without an approved OVPSAS review is rejected", async () => {
  const doc = new Resolution(
    baseResolution({
      status: "Adopted",
      resolutionNumber: "RES-2026-001",
    }),
  );

  await assert.rejects(doc.validate(), (error) => {
    assert.ok(error.errors.status);
    return true;
  });
});

test("an adopted resolution with an approved OVPSAS review validates", async () => {
  const doc = new Resolution(
    baseResolution({
      status: "Adopted",
      resolutionNumber: "RES-2026-001",
      deanReview: {
        decision: "Approved",
        digitalSignature: "Dean, Alex",
        reviewedAt: new Date("2026-03-02T00:00:00.000Z"),
      },
      directorReview: {
        decision: "Approved",
        digitalSignature: "Director, Sam",
        reviewedAt: new Date("2026-03-03T00:00:00.000Z"),
      },
      ovpsasReview: {
        decision: "Approved",
        digitalSignature: "OVPSAS Admin",
        reviewedAt: new Date("2026-03-04T00:00:00.000Z"),
      },
    }),
  );

  await doc.validate();
});
