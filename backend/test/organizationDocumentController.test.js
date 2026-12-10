const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const {
  DOCUMENT_SUBMITTER_ROLES,
  canSubmitDocument,
  REVIEW_RULES,
  REVIEW_CHAINS,
  REVIEWER_STATUS,
  getInitialStatus,
  getNextStage,
  normalizeDocumentType,
  isValidSchoolYear,
  getDocumentPeriodFilter,
  validateFields,
  validateDraftFields,
  buildAddedProjects,
  markAddedBatchStatus,
  shapeApprovedSnapshot,
  OPEN_STATUSES,
} = require("../src/controllers/organizationDocumentController");
const {
  MAX_DOCUMENT_FILES,
  MAX_DOCUMENT_FILE_SIZE,
  allowedFileTypes,
} = require("../src/middleware/organizationDocumentUpload");
const OrganizationDocument = require("../src/models/OrganizationDocument");

test("normalizeDocumentType returns canonical document categories", () => {
  assert.equal(normalizeDocumentType(" Annual_Report "), "Annual Report");
  assert.equal(normalizeDocumentType("activity-plan"), "Activity Plan");
  assert.equal(normalizeDocumentType("organization plan"), "Activity Plan");
  assert.equal(normalizeDocumentType("organisational plan"), "Activity Plan");
  assert.equal(normalizeDocumentType("financial report"), "");
});

test("isValidSchoolYear accepts only consecutive YYYY-YYYY years", () => {
  assert.equal(isValidSchoolYear("2026-2027"), true);
  assert.equal(isValidSchoolYear(" 2026-2027 "), true);
  assert.equal(isValidSchoolYear("2026-2028"), false);
  assert.equal(isValidSchoolYear("26-27"), false);
  assert.equal(isValidSchoolYear("2026/2027"), false);
  assert.equal(isValidSchoolYear(""), false);
});

test("document period filter is annual for plans and semester scoped for reports", () => {
  assert.deepEqual(
    getDocumentPeriodFilter("Activity Plan", {
      academicYear: "2029-2030",
      semester: "2nd Semester",
    }),
    {
      schoolYear: "2029-2030",
    },
  );
  assert.deepEqual(
    getDocumentPeriodFilter("Annual Report", {
      academicYear: "2029-2030",
      semester: "2nd Semester",
    }),
    {
      schoolYear: "2029-2030",
      semester: "2nd Semester",
    },
  );
});

test("validateFields trims and canonicalizes a valid annual report", () => {
  assert.deepEqual(
    validateFields({
      documentType: "annual report",
      title: "  Semester Accomplishment Report  ",
      schoolYear: " 2026-2027 ",
      semester: " 1st Semester ",
    }),
    {
      data: {
        documentType: "Annual Report",
        title: "Semester Accomplishment Report",
        schoolYear: "2026-2027",
        semester: "1st Semester",
      },
    },
  );
});

test("validateFields requires complete organization plan projects", () => {
  const basePlan = {
    vision: "A united student body.",
    mission: "Serve the students.",
    projects: [
      {
        title: "Teacher's Day",
        objectiveItems: ["Honor the faculty."],
        targetGroups: ["CICS Faculty"],
        timeFrameStart: "2026-10-03",
        timeFrameEnd: "2026-10-05",
        budgetItems: [
          { description: "Materials for the cart", amount: 5000 },
          { description: "Gifts and crowns", amount: 10000 },
        ],
        successIndicators: ["High participation", "Positive feedback"],
        responsiblePersons: ["CICSSO President"],
      },
    ],
  };

  const result = validateFields({
    documentType: "organization plan",
    title: "Organizational Plan AY 2026-2027",
    schoolYear: "2026-2027",
    semester: "1st Semester",
    plan: basePlan,
  });
  assert.equal(result.error, undefined);
  assert.equal(result.data.documentType, "Activity Plan");
  assert.equal(result.data.plan.projects.length, 1);
  assert.equal(result.data.plan.projects[0].budgetAmount, 15000);
  assert.deepEqual(result.data.plan.projects[0].budgetItems, [
    { description: "Materials for the cart", amount: 5000 },
    { description: "Gifts and crowns", amount: 10000 },
  ]);
  assert.equal(
    result.data.plan.projects[0].objectives,
    "Honor the faculty.",
  );
  assert.equal(result.data.plan.projects[0].targetGroup, "CICS Faculty");
  assert.deepEqual(result.data.plan.projects[0].responsiblePersons, [
    "CICSSO President",
  ]);
  assert.deepEqual(result.data.plan.projects[0].successIndicators, [
    "High participation",
    "Positive feedback",
  ]);
  assert.equal(
    result.data.plan.projects[0].successIndicator,
    "High participation\nPositive feedback",
  );
  assert.match(
    result.data.plan.projects[0].budgetBreakdown,
    /Materials for the cart: PHP 5,000\.00/,
  );
  assert.equal(result.data.plan.projects[0].timeFrameStart, "2026-10-03");
  assert.equal(result.data.plan.projects[0].timeFrameEnd, "2026-10-05");
  assert.match(result.data.plan.projects[0].timeFrame, /Oct/);

  assert.match(
    validateFields({
      documentType: "organization plan",
      title: "Organizational Plan AY 2026-2027",
      schoolYear: "2026-2027",
      plan: { ...basePlan, projects: [] },
    }).error,
    /at least one project/i,
  );

  assert.match(
    validateFields({
      documentType: "organization plan",
      title: "Organizational Plan AY 2026-2027",
      schoolYear: "2026-2027",
      plan: {
        ...basePlan,
        projects: [{ ...basePlan.projects[0], responsiblePersons: [] }],
      },
    }).error,
    /responsible person is required/i,
  );

  assert.match(
    validateFields({
      documentType: "organization plan",
      title: "Organizational Plan AY 2026-2027",
      schoolYear: "2026-2027",
      plan: {
        ...basePlan,
        projects: [{ ...basePlan.projects[0], objectiveItems: [] }],
      },
    }).error,
    /at least one objective/i,
  );

  assert.match(
    validateFields({
      documentType: "organization plan",
      title: "Organizational Plan AY 2026-2027",
      schoolYear: "2026-2027",
      plan: {
        ...basePlan,
        projects: [{ ...basePlan.projects[0], budgetItems: [] }],
      },
    }).error,
    /at least one budget item/i,
  );

  assert.match(
    validateFields({
      documentType: "organization plan",
      title: "Organizational Plan AY 2026-2027",
      schoolYear: "2026-2027",
      plan: {
        ...basePlan,
        projects: [
          {
            ...basePlan.projects[0],
            budgetItems: [{ description: "", amount: 1000 }],
          },
        ],
      },
    }).error,
    /every budget item needs a description/i,
  );

  assert.match(
    validateFields({
      documentType: "organization plan",
      title: "Organizational Plan AY 2026-2027",
      schoolYear: "2026-2027",
      plan: {
        ...basePlan,
        projects: [
          {
            ...basePlan.projects[0],
            budgetItems: [{ description: "Negative cost", amount: -1 }],
          },
        ],
      },
    }).error,
    /budget amounts must be zero or more/i,
  );

  assert.match(
    validateFields({
      documentType: "organization plan",
      title: "Organizational Plan AY 2026-2027",
      schoolYear: "2026-2027",
      plan: {
        ...basePlan,
        projects: [
          {
            ...basePlan.projects[0],
            objectiveItems: Array.from(
              { length: 21 },
              (_value, index) => `Objective ${index + 1}`,
            ),
          },
        ],
      },
    }).error,
    /cannot exceed 20 entries/i,
  );
});

test("validateDraftFields allows an incomplete organization plan draft", () => {
  const result = validateDraftFields({
    documentType: "organization plan",
    title: "",
    schoolYear: "2026-2027",
    plan: {
      vision: "",
      mission: "",
      projects: [],
    },
  });

  assert.equal(result.error, undefined);
  assert.equal(result.data.documentType, "Activity Plan");
  assert.equal(result.data.title, "Untitled Organization Plan");
  assert.deepEqual(result.data.plan.projects, []);
});

test("validateDraftFields keeps partial project data without requiring it", () => {
  const result = validateDraftFields({
    documentType: "Activity Plan",
    title: "Organizational Plan AY 2026-2027",
    schoolYear: "2026-2027",
    plan: {
      vision: "A united student body.",
      projects: [{ title: "Teacher's Day" }],
    },
  });

  assert.equal(result.error, undefined);
  assert.equal(result.data.plan.projects.length, 1);
  assert.equal(result.data.plan.projects[0].title, "Teacher's Day");
  assert.deepEqual(result.data.plan.projects[0].objectiveItems, []);
});

test("validateDraftFields rejects drafts for annual reports", () => {
  const result = validateDraftFields({
    documentType: "Annual Report",
    title: "Annual Report AY 2026-2027",
    schoolYear: "2026-2027",
  });

  assert.match(result.error, /only available for Organization Plans/i);
});

test("drafts are editable and excluded from reviewer counts", () => {
  assert.equal(OPEN_STATUSES.includes("Draft"), true);
  assert.equal(OrganizationDocument.DOCUMENT_STATUSES.includes("Draft"), true);
});

test("validateFields upgrades legacy text fields into list entries", () => {
  const result = validateFields({
    documentType: "organization plan",
    title: "Organizational Plan AY 2026-2027",
    schoolYear: "2026-2027",
    plan: {
      vision: "A united student body.",
      mission: "Serve the students.",
      projects: [
        {
          title: "Teacher's Day",
          objectives: "Honor the faculty.\nStrengthen the bond.",
          targetGroup: "CICS Faculty",
          timeFrameStart: "2026-10-03",
          budgetBreakdown: "Materials for the cart",
          budgetAmount: 15000,
          successIndicator: "Positive feedback.",
          responsiblePersons: ["CICSSO President"],
        },
      ],
    },
  });

  assert.equal(result.error, undefined);
  const project = result.data.plan.projects[0];
  assert.deepEqual(project.objectiveItems, [
    "Honor the faculty.",
    "Strengthen the bond.",
  ]);
  assert.equal(
    project.objectives,
    "Honor the faculty.\nStrengthen the bond.",
  );
  assert.deepEqual(project.targetGroups, ["CICS Faculty"]);
  assert.deepEqual(project.budgetItems, [
    { description: "Materials for the cart", amount: 15000 },
  ]);
  assert.equal(project.budgetAmount, 15000);
  assert.deepEqual(project.successIndicators, ["Positive feedback."]);
});

test("a plan project description can hold a long narrative", () => {
  const result = validateFields({
    documentType: "Activity Plan",
    title: "Organizational Plan AY 2026-2027",
    schoolYear: "2026-2027",
    plan: {
      vision: "A united student body.",
      mission: "Serve the students.",
      projects: [
        {
          programService: "Student Services",
          title: "A".repeat(2000),
          objectiveItems: ["Honor the faculty."],
          timeFrameStart: "2026-10-03",
          budgetItems: [{ description: "Materials", amount: 1500 }],
          responsiblePersons: ["CICSSO President"],
        },
      ],
    },
  });

  assert.equal(result.error, undefined);
  assert.equal(result.data.plan.projects[0].title.length, 2000);
});

test("a plan project description over 2000 characters is rejected", () => {
  const result = validateFields({
    documentType: "Activity Plan",
    title: "Organizational Plan AY 2026-2027",
    schoolYear: "2026-2027",
    plan: {
      vision: "A united student body.",
      mission: "Serve the students.",
      projects: [
        {
          programService: "Student Services",
          title: "A".repeat(2001),
          objectiveItems: ["Honor the faculty."],
          timeFrameStart: "2026-10-03",
          budgetItems: [{ description: "Materials", amount: 1500 }],
          responsiblePersons: ["CICSSO President"],
        },
      ],
    },
  });

  assert.match(result.error, /project description cannot exceed 2000 characters/);
});

test("validateFields rejects invalid metadata", () => {
  assert.match(
    validateFields({
      documentType: "memo",
      title: "Title",
      schoolYear: "2026-2027",
      semester: "1st Semester",
    }).error,
    /Annual Report or Organization Plan/,
  );

  assert.equal(
    validateFields({
      documentType: "Annual Report",
      title: "",
      schoolYear: "2026-2027",
      semester: "1st Semester",
    }).error,
    "Title is required.",
  );

  assert.match(
    validateFields({
      documentType: "Annual Report",
      title: "A".repeat(151),
      schoolYear: "2026-2027",
      semester: "1st Semester",
    }).error,
    /150 characters/,
  );

  assert.match(
    validateFields({
      documentType: "Annual Report",
      title: "Annual Accomplishment Report",
      schoolYear: "2026-2028",
      semester: "1st Semester",
    }).error,
    /consecutive years/,
  );

  assert.equal(
    validateFields({
      documentType: "Annual Report",
      title: "Annual Accomplishment Report",
      schoolYear: "2026-2027",
      semester: "Third Semester",
    }).error,
    "Select a valid semester.",
  );
});

test("submitter roles and review chains match the required workflow", () => {
  assert.deepEqual(DOCUMENT_SUBMITTER_ROLES["Annual Report"], [
    "secretary",
    "org_admin",
    "treasurer",
  ]);
  assert.deepEqual(DOCUMENT_SUBMITTER_ROLES["Activity Plan"], [
    "secretary",
    "org_admin",
  ]);
  assert.equal(canSubmitDocument("treasurer", "Activity Plan"), false);
  assert.equal(canSubmitDocument("treasurer", "Annual Report"), true);
  assert.equal(canSubmitDocument("secretary", "Activity Plan"), true);
  assert.equal(canSubmitDocument("org_admin", "Activity Plan"), true);

  assert.deepEqual(REVIEW_CHAINS["Annual Report"], [
    "adviser",
    "director",
    "admin",
  ]);
  assert.deepEqual(REVIEW_CHAINS["Activity Plan"], [
    "org_admin",
    "adviser",
    "dean",
    "director",
    "admin",
  ]);
  assert.deepEqual(REVIEWER_STATUS, {
    org_admin: "Pending President Review",
    adviser: "Pending Adviser Review",
    dean: "Pending Dean Review",
    director: "Pending Director Review",
    admin: "Pending OVPSAS Review",
  });
  assert.deepEqual(getNextStage("Activity Plan", "org_admin"), {
    nextStatus: "Pending Adviser Review",
    nextReviewerLabel: "faculty adviser",
  });
  assert.deepEqual(getNextStage("Activity Plan", "adviser"), {
    nextStatus: "Pending Dean Review",
    nextReviewerLabel: "department dean",
  });
  assert.deepEqual(getNextStage("Activity Plan", "dean"), {
    nextStatus: "Pending Director Review",
    nextReviewerLabel: "SDO director",
  });
  assert.deepEqual(getNextStage("Activity Plan", "director"), {
    nextStatus: "Pending OVPSAS Review",
    nextReviewerLabel: "OVPSAS administrator",
  });
  assert.deepEqual(getNextStage("Activity Plan", "admin"), {
    nextStatus: "Approved",
    nextReviewerLabel: "",
  });
  assert.deepEqual(getNextStage("Annual Report", "adviser"), {
    nextStatus: "Pending Director Review",
    nextReviewerLabel: "SDO director",
  });
  assert.deepEqual(getNextStage("Annual Report", "director"), {
    nextStatus: "Pending OVPSAS Review",
    nextReviewerLabel: "OVPSAS administrator",
  });
  assert.equal(REVIEW_RULES.dean.reviewField, "deanReview");
  assert.equal(REVIEW_RULES.director.reviewField, "directorReview");
  assert.equal(REVIEW_RULES.admin.reviewerLabel, "OVPSAS administrator");
});

test("upload policy supports required formats with ten files at ten MB each", () => {
  assert.equal(MAX_DOCUMENT_FILES, 10);
  assert.equal(MAX_DOCUMENT_FILE_SIZE, 10 * 1024 * 1024);

  for (const extension of [
    ".pdf",
    ".doc",
    ".docx",
    ".xls",
    ".xlsx",
    ".png",
    ".jpg",
    ".jpeg",
    ".gif",
    ".webp",
  ]) {
    assert.equal(
      allowedFileTypes.has(extension),
      true,
      `${extension} is allowed`,
    );
  }

  assert.equal(allowedFileTypes.has(".exe"), false);
  assert.equal(allowedFileTypes.get(".pdf").has("application/pdf"), true);
  assert.equal(allowedFileTypes.get(".png").has("image/png"), true);
});

test("an organization plan validates without a semester and totals its projects", async () => {
  const document = new OrganizationDocument({
    org: new mongoose.Types.ObjectId(),
    documentType: "Activity Plan",
    title: "Organizational Plan AY 2026-2027",
    schoolYear: "2026-2027",
    createdBy: new mongoose.Types.ObjectId(),
    status: "Pending President Review",
    attachments: [],
    plan: {
      vision: "A united student body.",
      mission: "Serve the students.",
      backgrounder: "The official student organization of CICS.",
      projects: [
        {
          title: "Teacher's Day",
          objectiveItems: ["Honor the faculty."],
          targetGroups: ["CICS Faculty"],
          timeFrame: "October 2026",
          budgetItems: [
            { description: "Materials for the cart", amount: 15000 },
          ],
          responsiblePersons: ["CICSSO President"],
        },
        {
          title: "CICS Week",
          objectiveItems: ["Celebrate student achievements."],
          timeFrame: "February 2027",
          budgetItems: [{ description: "Event materials", amount: 5000 }],
          responsiblePersons: ["CICSSO Vice President"],
        },
      ],
    },
  });

  await document.validate();
  assert.equal(document.semester, undefined);
  assert.equal(document.totalBudget, 20000);
  assert.equal(document.plan.projects.length, 2);
  assert.equal(document.attachments.length, 0);
});

test("organization plans start at the creator's review stage", () => {
  assert.equal(
    getInitialStatus("Activity Plan", "secretary"),
    "Pending President Review",
  );
  assert.equal(
    getInitialStatus("Activity Plan", "org_admin"),
    "Pending Adviser Review",
  );
  assert.equal(
    getInitialStatus("Annual Report", "treasurer"),
    "Pending Adviser Review",
  );
});

test("annual reports still require an attachment or generated content", async () => {
  const document = new OrganizationDocument({
    org: new mongoose.Types.ObjectId(),
    documentType: "Annual Report",
    title: "Annual Accomplishment Report",
    schoolYear: "2026-2027",
    semester: "1st Semester",
    createdBy: new mongoose.Types.ObjectId(),
    status: "Pending Adviser Review",
    attachments: [],
  });

  await assert.rejects(
    () => document.validate(),
    /Attach at least one document or generate the accomplishment report content/,
  );
});

test("a generated accomplishment narrative satisfies the attachment rule", async () => {
  const document = new OrganizationDocument({
    org: new mongoose.Types.ObjectId(),
    documentType: "Annual Report",
    title: "Annual Accomplishment Report",
    schoolYear: "2026-2027",
    semester: "1st Semester",
    createdBy: new mongoose.Types.ObjectId(),
    status: "Pending Adviser Review",
    attachments: [],
    accomplishment: {
      generatedAt: new Date(),
      period: { academicYear: "2026-2027", semester: "1st Semester" },
      narrative: {
        introduction: "This report summarizes the semester.",
        highlights: "",
        challenges: "",
        recommendations: "",
        conclusion: "",
      },
      stats: {
        programs: 1,
        projects: 1,
        activities: 2,
        meetings: 1,
        resolutions: 0,
        participants: 40,
      },
      photos: [],
      rosterPhotos: [],
    },
  });

  await document.validate();
  assert.equal(document.accomplishment.stats.activities, 2);
});

const makeProject = (overrides = {}) => ({
  title: "Teacher's Day",
  objectiveItems: ["Honor the faculty."],
  targetGroups: ["CICS Faculty"],
  timeFrameStart: "2026-10-03",
  timeFrameEnd: "2026-10-05",
  budgetItems: [{ description: "Materials", amount: 5000 }],
  successIndicators: ["High participation"],
  responsiblePersons: ["CICSSO President"],
  ...overrides,
});

test("buildAddedProjects appends new projects and locks approved ones", () => {
  const lockedId = new mongoose.Types.ObjectId().toString();
  const existingProjects = [
    { _id: lockedId, ...makeProject(), approvalStatus: "Approved" },
  ];
  const submittedProjects = [
    { _id: lockedId, ...makeProject() },
    {
      ...makeProject({
        title: "Leadership Summit",
        objectiveItems: ["Develop leaders."],
      }),
    },
  ];

  const result = buildAddedProjects({
    existingProjects,
    submittedProjects,
    lockedCount: 1,
    user: { _id: new mongoose.Types.ObjectId() },
    batchStatus: "Pending",
  });

  assert.equal(result.error, undefined);
  assert.equal(result.projects.length, 2);
  assert.equal(result.projects[0]._id.toString(), lockedId);
  assert.equal(result.projects[0].approvalStatus, "Approved");
  assert.equal(result.projects[1].approvalStatus, "Pending");
  assert.equal(result.projects[1].addedAfterApproval, true);
  assert.equal(result.projects[1].title, "Leadership Summit");
});

test("buildAddedProjects rejects edits to an approved project", () => {
  const lockedId = new mongoose.Types.ObjectId().toString();
  const existingProjects = [
    { _id: lockedId, ...makeProject(), approvalStatus: "Approved" },
  ];
  const submittedProjects = [
    { _id: lockedId, ...makeProject({ title: "Edited Teacher's Day" }) },
    { ...makeProject({ title: "Leadership Summit" }) },
  ];

  const result = buildAddedProjects({
    existingProjects,
    submittedProjects,
    lockedCount: 1,
    user: { _id: new mongoose.Types.ObjectId() },
  });

  assert.match(result.error, /Approved projects cannot be edited or removed/);
});

test("buildAddedProjects requires at least one project beyond the locked set", () => {
  const lockedId = new mongoose.Types.ObjectId().toString();
  const result = buildAddedProjects({
    existingProjects: [
      { _id: lockedId, ...makeProject(), approvalStatus: "Approved" },
    ],
    submittedProjects: [{ _id: lockedId, ...makeProject() }],
    lockedCount: 1,
    user: { _id: new mongoose.Types.ObjectId() },
  });

  assert.match(result.error, /Add at least one new project/);
});

test("markAddedBatchStatus only marks projects after the locked count", () => {
  const document = {
    lockedProjectCount: 1,
    plan: {
      projects: [
        { title: "Approved project", approvalStatus: "Approved" },
        { title: "Added project", approvalStatus: "Pending" },
      ],
    },
  };

  markAddedBatchStatus(document, "Rejected");

  assert.equal(document.plan.projects[0].approvalStatus, "Approved");
  assert.equal(document.plan.projects[1].approvalStatus, "Rejected");
});

test("shapeApprovedSnapshot presents the stored plan as the approved version", () => {
  const document = {
    _id: new mongoose.Types.ObjectId(),
    title: "Organization Plan AY 2026-2027",
    documentType: "Activity Plan",
    schoolYear: "2026-2027",
    approvedSnapshot: {
      title: "Organization Plan AY 2026-2027",
      plan: {
        vision: "A united student body.",
        mission: "Serve the students.",
        backgrounder: "The official student organization.",
        projects: [],
      },
      totalBudget: 15000,
      approvedAt: new Date("2026-08-01T00:00:00.000Z"),
      approvedBy: new mongoose.Types.ObjectId(),
    },
  };

  const shaped = shapeApprovedSnapshot(document);

  assert.equal(shaped.status, "Approved");
  assert.equal(shaped.plan.vision, "A united student body.");
  assert.equal(shaped.totalBudget, 15000);
  assert.equal(shaped.isPreviousApprovedVersion, true);
});


