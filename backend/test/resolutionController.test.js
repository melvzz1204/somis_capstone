const test = require("node:test");
const assert = require("node:assert/strict");

const {
  REVIEW_RULES,
  REQUIRE_MEETING_ALREADY_OCCURRED,
  buildActivityProposal,
  getRejectionCommentError,
  parseJsonArray,
  parseJsonObject,
  validateDuesPlan,
  formatResubmissionNumber,
  stripResubmissionSuffix,
  resolvePlanLink,
  resolvePlanLinkFromMeeting,
} = require("../src/controllers/resolutionController");

test("REVIEW_RULES defines the president, adviser, dean, director, and OVPSAS stages", () => {
  assert.deepEqual(Object.keys(REVIEW_RULES).sort(), [
    "admin",
    "adviser",
    "dean",
    "director",
    "org_admin",
  ]);
});

test("a rejection requires a comment", () => {
  assert.equal(
    getRejectionCommentError("Rejected", "   "),
    "Add a comment explaining the rejection.",
  );
  assert.equal(getRejectionCommentError("Rejected", "Fix the budget"), "");
  assert.equal(getRejectionCommentError("Approved", ""), "");
});

test("president review moves a submitted resolution to adviser review", () => {
  assert.equal(REVIEW_RULES.org_admin.expectedStatus, "Submitted");
  assert.equal(REVIEW_RULES.org_admin.nextStatus, "Pending Adviser Review");
  assert.equal(REVIEW_RULES.org_admin.reviewField, "presidentReview");
});

test("adviser review forwards an approved resolution to dean review", () => {
  assert.equal(REVIEW_RULES.adviser.expectedStatus, "Pending Adviser Review");
  assert.equal(REVIEW_RULES.adviser.nextStatus, "Pending Dean Review");
  assert.equal(REVIEW_RULES.adviser.reviewField, "adviserReview");
});

test("dean approval forwards the resolution to director review", () => {
  assert.equal(REVIEW_RULES.dean.expectedStatus, "Pending Dean Review");
  assert.equal(REVIEW_RULES.dean.nextStatus, "Pending Director Review");
  assert.equal(REVIEW_RULES.dean.reviewField, "deanReview");
});

test("director approval forwards the resolution to OVPSAS approval", () => {
  assert.equal(REVIEW_RULES.director.expectedStatus, "Pending Director Review");
  assert.equal(
    REVIEW_RULES.director.nextStatus,
    "Pending OVPSAS Approval",
  );
  assert.equal(REVIEW_RULES.director.reviewField, "directorReview");
});

test("OVPSAS approval adopts the resolution as the terminal success state", () => {
  assert.equal(REVIEW_RULES.admin.expectedStatus, "Pending OVPSAS Approval");
  assert.equal(REVIEW_RULES.admin.nextStatus, "Adopted");
  assert.equal(REVIEW_RULES.admin.reviewField, "ovpsasReview");
});

test("each stage resolves a signature server-side", () => {
  for (const rule of Object.values(REVIEW_RULES)) {
    assert.equal(typeof rule.resolveSignature, "function");
  }
});

test("meeting-first enforcement (A6) is enabled by default", () => {
  assert.equal(REQUIRE_MEETING_ALREADY_OCCURRED, true);
});

test("parseJsonArray parses JSON arrays and falls back to newline text", () => {
  assert.deepEqual(parseJsonArray('["a","b"]'), ["a", "b"]);
  assert.deepEqual(parseJsonArray("first\n\nsecond"), ["first", "second"]);
  assert.deepEqual(parseJsonArray(""), []);
  assert.deepEqual(parseJsonArray(["x"]), ["x"]);
});

test("parseJsonObject parses JSON objects and rejects invalid input", () => {
  assert.deepEqual(parseJsonObject('{"a":1}'), { a: 1 });
  assert.deepEqual(parseJsonObject("not json"), {});
  const existing = { already: true };
  assert.equal(parseJsonObject(existing), existing);
});

test("buildActivityProposal coerces numbers, trims funds, and attaches files", () => {
  const attachments = [{ filename: "a.pdf" }];
  const proposal = buildActivityProposal(
    {
      proposalTitle: "Summit",
      expectedAttendees: "45",
      totalBudgetAllocation: "1200.50",
      sourceOfFunds: "  Dues Collection: X  ",
      requiresFeeCollection: "true",
      unknownField: "ignored",
    },
    attachments,
  );

  assert.equal(proposal.expectedAttendees, 45);
  assert.equal(proposal.totalBudgetAllocation, 1200.5);
  assert.equal(proposal.sourceOfFunds, "Dues Collection: X");
  assert.equal(proposal.requiresFeeCollection, true);
  assert.equal(proposal.unknownField, undefined);
  assert.deepEqual(proposal.attachments, attachments);
});

test("buildActivityProposal keeps multiple funding sources one per line", () => {
  const proposal = buildActivityProposal({
    sourceOfFunds: "  Org funds \n\n Dues Collection: X \n ",
  });

  assert.equal(proposal.sourceOfFunds, "Org funds\nDues Collection: X");
});

test("buildActivityProposal derives names and total from fundSources", () => {
  const proposal = buildActivityProposal({
    fundSources: [
      {
        name: "  Organization funds ",
        amount: "600.456",
        basis: "Collected",
        sourceType: "Dues",
        studentCount: "405",
        collectedAmount: "1,000.50",
        expectedCollection: 194400,
        ratePerStudent: 480,
      },
      { name: "Dues Collection: X", amount: 400, basis: "Expected" },
      { name: "", amount: 999 },
    ],
  });

  assert.deepEqual(proposal.fundSources, [
    {
      name: "Organization funds",
      amount: 600.46,
      basis: "Collected",
      sourceType: "Dues",
      studentCount: 405,
      collectedAmount: 1000.5,
      expectedCollection: 194400,
      ratePerStudent: 480,
    },
    {
      name: "Dues Collection: X",
      amount: 400,
      basis: "Expected",
      sourceType: "Manual",
      studentCount: 0,
      collectedAmount: 0,
      expectedCollection: 0,
      ratePerStudent: 0,
    },
  ]);
  assert.equal(
    proposal.sourceOfFunds,
    "Organization funds\nDues Collection: X",
  );
  assert.equal(proposal.totalBudgetAllocation, 1000.46);
});

test("buildActivityProposal keeps the collection-only type and target year", () => {
  const proposal = buildActivityProposal({
    proposalType: "collection",
    requiresFeeCollection: true,
    duesCollectionTitle: "CICSSO Fee",
    duesCollectionCategory: "organization_fee",
    duesCollectionAmount: 480,
    duesCollectionTargetYearLevel: "2nd Year",
  });

  assert.equal(proposal.proposalType, "collection");
  assert.equal(proposal.requiresFeeCollection, true);
  assert.equal(proposal.duesCollectionTargetYearLevel, "2nd Year");
});

test("buildActivityProposal defaults to an activity proposal", () => {
  const proposal = buildActivityProposal({});
  assert.equal(proposal.proposalType, "activity");
  assert.equal(proposal.duesCollectionTargetYearLevel, "All");
});

test("buildActivityProposal composes the audience label from the columns", () => {
  const proposal = buildActivityProposal({
    targetProgram: " BSIT ",
    targetYearLevel: "1st Year",
    targetSection: "BSIT 1-A",
  });

  assert.equal(proposal.targetProgram, "BSIT");
  assert.equal(proposal.targetAudience, "BSIT 1st Year - BSIT 1-A");
});

test("buildActivityProposal keeps an explicit legacy audience label", () => {
  const proposal = buildActivityProposal({
    targetAudience: "Org Members Only",
    targetProgram: "",
  });

  assert.equal(proposal.targetAudience, "Org Members Only");
});

test("buildActivityProposal normalizes a borrowed funding source", () => {
  const lenderFee = "64b7f9c2a1d3e4f5a6b7c8d9";
  const proposal = buildActivityProposal({
    fundSources: [
      {
        name: "Borrowed from Intrams Fee",
        amount: "5,000",
        basis: "Borrowed",
        sourceType: "Borrowed",
        borrowedFromType: "Dues",
        borrowedFromFee: lenderFee,
        repaymentDueDate: "2026-06-30",
        borrowingNotes: "  Repay after the summit. ",
      },
      {
        name: "Borrowed from Alumni Association",
        amount: 2500,
        sourceType: "Borrowed",
        borrowedFromType: "External",
        borrowedFromName: " Alumni Association ",
        repaymentDueDate: "2026-07-15",
      },
    ],
  });

  const [duesBorrowing, externalBorrowing] = proposal.fundSources;
  assert.equal(duesBorrowing.basis, "Borrowed");
  assert.equal(duesBorrowing.sourceType, "Borrowed");
  assert.equal(duesBorrowing.borrowedFromType, "Dues");
  assert.equal(String(duesBorrowing.borrowedFromFee), lenderFee);
  assert.equal(duesBorrowing.borrowingNotes, "Repay after the summit.");
  assert.equal(
    duesBorrowing.repaymentDueDate.toISOString(),
    new Date("2026-06-30").toISOString(),
  );

  assert.equal(externalBorrowing.borrowedFromType, "External");
  assert.equal(externalBorrowing.borrowedFromFee, null);
  assert.equal(externalBorrowing.borrowedFromName, "Alumni Association");
  assert.equal(proposal.totalBudgetAllocation, 7500);
});

test("an unknown funding source type falls back to Manual", () => {
  const proposal = buildActivityProposal({
    fundSources: [
      { name: "Organization funds", amount: 100, sourceType: "Guessed" },
    ],
  });

  assert.equal(proposal.fundSources[0].sourceType, "Manual");
});

test("an unknown funding basis falls back to Manual", () => {
  const proposal = buildActivityProposal({
    fundSources: [
      { name: "Organization funds", amount: 100, basis: "Guessed" },
      { name: "Fundraising", amount: 50 },
    ],
  });

  assert.deepEqual(
    proposal.fundSources.map((row) => row.basis),
    ["Manual", "Manual"],
  );
});

test("buildActivityProposal accepts comma-formatted funding amounts", () => {
  const proposal = buildActivityProposal({
    fundSources: [
      { name: "Organization funds", amount: "1,250.50" },
      { name: "Fundraising", amount: "2,000" },
    ],
  });

  assert.deepEqual(proposal.fundSources, [
    {
      name: "Organization funds",
      amount: 1250.5,
      basis: "Manual",
      sourceType: "Manual",
      studentCount: 0,
      collectedAmount: 0,
      expectedCollection: 0,
      ratePerStudent: 0,
    },
    {
      name: "Fundraising",
      amount: 2000,
      basis: "Manual",
      sourceType: "Manual",
      studentCount: 0,
      collectedAmount: 0,
      expectedCollection: 0,
      ratePerStudent: 0,
    },
  ]);
  assert.equal(proposal.totalBudgetAllocation, 3250.5);
});

test("legacy funding names put the stored total on the first source", () => {
  const proposal = buildActivityProposal({
    sourceOfFunds: "Organization funds\nFundraising",
    totalBudgetAllocation: "1500",
  });

  assert.deepEqual(proposal.fundSources, [
    { name: "Organization funds", amount: 1500, basis: "Manual" },
    { name: "Fundraising", amount: 0, basis: "Manual" },
  ]);
  assert.equal(proposal.totalBudgetAllocation, 1500);
});

test("buildActivityProposal keeps the dues plan only when required", () => {
  const proposal = buildActivityProposal({
    requiresFeeCollection: true,
    duesCollectionTitle: "  Intrams 2026  ",
    duesCollectionCategory: " intrams_fee ",
    duesCollectionCategoryLabel: " CICSSO Intrams Fee ",
    duesCollectionAmount: "100.456",
  });

  assert.equal(proposal.duesCollectionTitle, "Intrams 2026");
  assert.equal(proposal.duesCollectionCategory, "intrams_fee");
  assert.equal(proposal.duesCollectionCategoryLabel, "CICSSO Intrams Fee");
  assert.equal(proposal.duesCollectionAmount, 100.46);
});

test("buildActivityProposal clears the dues plan when not required", () => {
  const proposal = buildActivityProposal({
    requiresFeeCollection: false,
    duesCollectionTitle: "Intrams 2026",
    duesCollectionCategory: "intrams_fee",
    duesCollectionAmount: 100,
  });

  assert.equal(proposal.duesCollectionTitle, "");
  assert.equal(proposal.duesCollectionCategory, "");
  assert.equal(proposal.duesCollectionAmount, 0);
});

test("buildActivityProposal parses a comma-formatted dues amount", () => {
  const proposal = buildActivityProposal({
    requiresFeeCollection: true,
    proposalType: "collection",
    duesCollectionTitle: "Intrams 2026",
    duesCollectionCategory: "intrams_fee",
    duesCollectionAmount: "1,100.50",
    duesCollectionReason: "Annual intramurals",
  });

  assert.equal(proposal.duesCollectionAmount, 1100.5);
});

test("validateDuesPlan requires a complete plan", () => {
  assert.equal(
    validateDuesPlan({ requiresFeeCollection: true }),
    "Enter the dues collection title.",
  );
  assert.equal(
    validateDuesPlan({
      requiresFeeCollection: true,
      duesCollectionTitle: "Intrams 2026",
    }),
    "Select a dues collection category.",
  );
  assert.equal(
    validateDuesPlan({
      requiresFeeCollection: true,
      duesCollectionTitle: "Intrams 2026",
      duesCollectionCategory: "others",
    }),
    "Specify the fee category when Others is selected.",
  );
  assert.equal(
    validateDuesPlan({
      requiresFeeCollection: true,
      duesCollectionTitle: "Intrams 2026",
      duesCollectionCategory: "intrams_fee",
    }),
    "Enter the dues collection amount per student.",
  );
  assert.equal(
    validateDuesPlan({
      requiresFeeCollection: true,
      duesCollectionTitle: "Intrams 2026",
      duesCollectionCategory: "others",
      duesCollectionCategoryLabel: "Cultural Fee",
      duesCollectionAmount: 100,
    }),
    "",
  );
  assert.equal(validateDuesPlan({ requiresFeeCollection: false }), "");
});

test("a collection-only resolution requires a reason", () => {
  const base = {
    requiresFeeCollection: true,
    proposalType: "collection",
    duesCollectionTitle: "CICSSO Fee",
    duesCollectionCategory: "Organization Operations",
    duesCollectionAmount: 100,
  };

  assert.equal(
    validateDuesPlan(base),
    "Select a reason for the collection.",
  );
  assert.equal(
    validateDuesPlan({ ...base, duesCollectionReason: "Others" }),
    "Specify the reason when Others is selected.",
  );
  assert.equal(
    validateDuesPlan({
      ...base,
      duesCollectionReason: "Others",
      duesCollectionReasonOther: "Fine collection",
    }),
    "",
  );
  assert.equal(
    validateDuesPlan({ ...base, duesCollectionReason: "Project Funding" }),
    "",
  );
});

test("an activity with a collection does not need a reason", () => {
  assert.equal(
    validateDuesPlan({
      requiresFeeCollection: true,
      proposalType: "activity",
      duesCollectionTitle: "Intrams 2026",
      duesCollectionCategory: "intrams_fee",
      duesCollectionAmount: 100,
    }),
    "",
  );
});

test("buildActivityProposal keeps the reason for a collection-only filing", () => {
  const proposal = buildActivityProposal({
    proposalType: "collection",
    requiresFeeCollection: true,
    duesCollectionTitle: "CICSSO Fee",
    duesCollectionCategory: "Organization Operations",
    duesCollectionAmount: 100,
    duesCollectionReason: "  Others ",
    duesCollectionReasonOther: "  Fine collection  ",
  });

  assert.equal(proposal.duesCollectionReason, "Others");
  assert.equal(proposal.duesCollectionReasonOther, "Fine collection");
});

test("buildActivityProposal clears the reason for an activity", () => {
  const proposal = buildActivityProposal({
    proposalType: "activity",
    duesCollectionReason: "Project Funding",
    duesCollectionReasonOther: "Legacy",
  });

  assert.equal(proposal.duesCollectionReason, "");
  assert.equal(proposal.duesCollectionReasonOther, "");
});

test("buildActivityProposal keeps the dues-linked marker", () => {
  const proposal = buildActivityProposal({
    fundSources: [
      {
        name: "Intrams 2026",
        amount: 40500,
        basis: "Expected",
        sourceType: "Rate",
        linkedToDuesPlan: true,
      },
    ],
  });

  assert.equal(proposal.fundSources[0].linkedToDuesPlan, true);
});

test("buildActivityProposal defaults requiresFeeCollection to false", () => {
  const proposal = buildActivityProposal({ proposalTitle: "Summit" });
  assert.equal(proposal.requiresFeeCollection, false);
  assert.deepEqual(proposal.attachments, []);
});

test("resubmissions keep the original number with an -REn suffix", () => {
  assert.equal(
    formatResubmissionNumber("RES-2026-005", 1),
    "RES-2026-005-RE1",
  );
  assert.equal(
    formatResubmissionNumber("RES-2026-005", 2),
    "RES-2026-005-RE2",
  );
});

test("stripResubmissionSuffix recovers the base number", () => {
  assert.equal(stripResubmissionSuffix("RES-2026-005-RE1"), "RES-2026-005");
  assert.equal(stripResubmissionSuffix("RES-2026-005-re2"), "RES-2026-005");
  assert.equal(stripResubmissionSuffix("RES-2026-005"), "RES-2026-005");
  assert.equal(stripResubmissionSuffix(""), "");
});

test("resolvePlanLink validates the approved plan and snapshots the project", () => {
  const plan = {
    _id: "plan-1",
    plan: {
      projects: [
        {
          _id: "project-1",
          programService: "Teacher's Day",
          title: "Teacher's Day celebration",
          budgetAmount: 15000,
        },
      ],
    },
  };

  assert.deepEqual(
    resolvePlanLink(
      { document: "plan-1", projectId: "project-1" },
      plan,
      "2026-2027",
    ),
    {
      data: {
        document: "plan-1",
        projectId: "project-1",
        programService: "Teacher's Day",
        projectTitle: "Teacher's Day celebration",
        academicYear: "2026-2027",
      },
    },
  );

  assert.match(
    resolvePlanLink(
      { document: "plan-1", projectId: "missing" },
      plan,
      "2026-2027",
    ).error,
    /not found/i,
  );
  assert.match(
    resolvePlanLink(
      { document: "other", projectId: "project-1" },
      plan,
      "2026-2027",
    ).error,
    /does not belong/i,
  );
  assert.match(
    resolvePlanLink(
      { document: "plan-1", projectId: "project-1" },
      null,
      "2026-2027",
    ).error,
    /approved Organization Plan is required/i,
  );
  assert.deepEqual(resolvePlanLink(null, plan, "2026-2027"), {
    data: {
      document: null,
      projectId: null,
      programService: "",
      projectTitle: "",
      academicYear: "",
    },
  });
});

test("a resolution inherits the plan project already chosen by its meeting", () => {
  const plan = {
    _id: "plan-1",
    plan: {
      projects: [
        { _id: "project-1", programService: "Leadership", title: "Training" },
      ],
    },
  };
  const meeting = {
    plan: {
      document: "plan-1",
      projectId: "project-9",
      programService: "Leadership",
      projectTitle: "Leadership training for officers",
      academicYear: "2026-2027",
    },
  };

  assert.deepEqual(
    resolvePlanLinkFromMeeting(
      meeting,
      plan,
      "2026-2027",
      // A conflicting client payload is ignored in favour of the meeting.
      { document: "plan-1", projectId: "project-1" },
    ),
    {
      data: {
        document: "plan-1",
        projectId: "project-9",
        programService: "Leadership",
        projectTitle: "Leadership training for officers",
        academicYear: "2026-2027",
      },
    },
  );
});

test("a resolution without a meeting plan falls back to the manual picker", () => {
  const plan = {
    _id: "plan-1",
    plan: {
      projects: [
        { _id: "project-1", programService: "Leadership", title: "Training" },
      ],
    },
  };

  assert.deepEqual(
    resolvePlanLinkFromMeeting(
      { plan: {} },
      plan,
      "2026-2027",
      { document: "plan-1", projectId: "project-1" },
    ),
    {
      data: {
        document: "plan-1",
        projectId: "project-1",
        programService: "Leadership",
        projectTitle: "Training",
        academicYear: "2026-2027",
      },
    },
  );
});
