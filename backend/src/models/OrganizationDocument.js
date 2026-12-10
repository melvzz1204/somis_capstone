const mongoose = require("mongoose");

const DOCUMENT_TYPES = ["Annual Report", "Activity Plan"];
const SEMESTERS = ["1st Semester", "2nd Semester", "Summer"];
const DOCUMENT_STATUSES = [
  "Draft",
  "Pending President Review",
  "Pending Adviser Review",
  "Pending Dean Review",
  "Pending Director Review",
  "Pending OVPSAS Review",
  "Approved",
  "Rejected",
];

const attachmentSchema = new mongoose.Schema(
  {
    originalName: { type: String, required: true, trim: true },
    filename: { type: String, required: true, trim: true },
    path: { type: String, required: true, trim: true },
    mimetype: { type: String, required: true, trim: true },
    size: { type: Number, required: true, min: 1 },
  },
  { _id: true },
);

// Supporting photo attached to one activity, meeting, or plan project in a
// generated Accomplishment Report.
const accomplishmentPhotoSchema = new mongoose.Schema(
  {
    activityKey: { type: String, trim: true, default: "" },
    activityTitle: { type: String, trim: true, maxlength: 200, default: "" },
    caption: { type: String, trim: true, maxlength: 300, default: "" },
    order: { type: Number, default: 0, min: 0 },
    originalName: { type: String, required: true, trim: true },
    filename: { type: String, required: true, trim: true },
    path: { type: String, required: true, trim: true },
    mimetype: { type: String, required: true, trim: true },
    size: { type: Number, required: true, min: 1 },
  },
  { _id: true },
);

// Officer photo override for the report roster. When absent, the report uses
// the avatar already stored on the member record.
const rosterPhotoSchema = new mongoose.Schema(
  {
    memberId: { type: String, trim: true, default: "" },
    name: { type: String, trim: true, maxlength: 150, default: "" },
    role: { type: String, trim: true, maxlength: 80, default: "" },
    originalName: { type: String, required: true, trim: true },
    filename: { type: String, required: true, trim: true },
    path: { type: String, required: true, trim: true },
    mimetype: { type: String, required: true, trim: true },
    size: { type: Number, required: true, min: 1 },
  },
  { _id: true },
);

// Generated narrative of an Accomplishment Report. Auto sections stay editable
// so the secretary can add context the records cannot capture.
const accomplishmentNarrativeSchema = new mongoose.Schema(
  {
    introduction: { type: String, trim: true, default: "" },
    highlights: { type: String, trim: true, default: "" },
    challenges: { type: String, trim: true, default: "" },
    recommendations: { type: String, trim: true, default: "" },
    conclusion: { type: String, trim: true, default: "" },
    programs: {
      type: [
        {
          key: { type: String, trim: true, default: "" },
          heading: { type: String, trim: true, default: "" },
          paragraph: { type: String, trim: true, default: "" },
        },
      ],
      default: [],
    },
    activities: {
      type: [
        {
          key: { type: String, trim: true, default: "" },
          sentence: { type: String, trim: true, default: "" },
        },
      ],
      default: [],
    },
    meetings: {
      type: [
        {
          key: { type: String, trim: true, default: "" },
          sentence: { type: String, trim: true, default: "" },
        },
      ],
      default: [],
    },
    resolutions: {
      type: [
        {
          key: { type: String, trim: true, default: "" },
          sentence: { type: String, trim: true, default: "" },
        },
      ],
      default: [],
    },
    activityNotes: {
      type: [
        {
          key: { type: String, trim: true, default: "" },
          note: { type: String, trim: true, maxlength: 2000, default: "" },
        },
      ],
      default: [],
    },
  },
  { _id: false },
);

const accomplishmentStatsSchema = new mongoose.Schema(
  {
    programs: { type: Number, min: 0, default: 0 },
    projects: { type: Number, min: 0, default: 0 },
    activities: { type: Number, min: 0, default: 0 },
    meetings: { type: Number, min: 0, default: 0 },
    resolutions: { type: Number, min: 0, default: 0 },
    participants: { type: Number, min: 0, default: 0 },
  },
  { _id: false },
);

const accomplishmentSchema = new mongoose.Schema(
  {
    generatedAt: { type: Date, default: Date.now },
    period: {
      academicYear: { type: String, trim: true, default: "" },
      semester: { type: String, trim: true, default: "" },
    },
    narrative: { type: accomplishmentNarrativeSchema, default: () => ({}) },
    stats: { type: accomplishmentStatsSchema, default: () => ({}) },
    // Snapshot of the generated tables so reviewers see the same report even
    // if the underlying activities or resolutions change later.
    reportSnapshot: { type: mongoose.Schema.Types.Mixed, default: undefined },
    photos: { type: [accomplishmentPhotoSchema], default: [] },
    rosterPhotos: { type: [rosterPhotoSchema], default: [] },
  },
  { _id: false },
);

const reviewSchema = new mongoose.Schema(
  {
    decision: {
      type: String,
      enum: ["Approved", "Rejected"],
    },
    remarks: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
    reviewedAt: Date,
  },
  { _id: false },
);

const budgetItemSchema = new mongoose.Schema(
  {
    description: { type: String, trim: true, maxlength: 200, default: "" },
    amount: { type: Number, min: 0, default: 0 },
  },
  { _id: false },
);

// One row per planned project. The columns mirror the official Organization
// Plan format: project, objectives, target group, activities, time frame,
// budgetary requirement, success indicator, and responsible person. Each
// column that can hold several entries keeps an array of entries for the form
// and a joined string mirror for older records and downstream readers.
const planProjectSchema = new mongoose.Schema(
  {
    programService: { type: String, trim: true, maxlength: 200, default: "" },
    title: { type: String, required: true, trim: true, maxlength: 2000 },
    objectiveItems: { type: [String], default: [] },
    activityItems: { type: [String], default: [] },
    targetGroups: { type: [String], default: [] },
    budgetItems: { type: [budgetItemSchema], default: [] },
    successIndicators: { type: [String], default: [] },
    responsiblePersons: { type: [String], default: [] },
    objectives: { type: String, trim: true, default: "" },
    targetGroup: { type: String, trim: true, default: "" },
    activities: { type: String, trim: true, default: "" },
    timeFrame: { type: String, trim: true, default: "" },
    timeFrameStart: { type: String, trim: true, default: "" },
    timeFrameEnd: { type: String, trim: true, default: "" },
    budgetAmount: { type: Number, min: 0, default: 0 },
    budgetBreakdown: { type: String, trim: true, default: "" },
    successIndicator: { type: String, trim: true, default: "" },
    responsiblePerson: { type: String, trim: true, default: "" },
    // Projects added after the plan was approved. They keep their own approval
    // status so a rejected addition never marks the approved projects as
    // rejected.
    addedAfterApproval: { type: Boolean, default: false },
    addedAt: Date,
    addedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    approvalStatus: {
      type: String,
      enum: ["Approved", "Pending", "Rejected"],
      default: "Approved",
    },
  },
  { _id: true },
);

const planSchema = new mongoose.Schema(
  {
    vision: { type: String, trim: true, maxlength: 2000, default: "" },
    mission: { type: String, trim: true, maxlength: 2000, default: "" },
    backgrounder: { type: String, trim: true, maxlength: 5000, default: "" },
    projects: { type: [planProjectSchema], default: [] },
  },
  { _id: false },
);

const preparerSchema = new mongoose.Schema(
  {
    name: { type: String, trim: true, maxlength: 150, default: "" },
    role: { type: String, trim: true, maxlength: 50, default: "" },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    preparedAt: Date,
  },
  { _id: false },
);

// Copy of the last approved plan, kept while a newly added project batch is
// under review. Meetings, resolutions, and reports keep using this version
// until the batch is approved.
const approvedSnapshotSchema = new mongoose.Schema(
  {
    title: { type: String, trim: true, default: "" },
    plan: { type: planSchema, default: undefined },
    totalBudget: { type: Number, min: 0, default: 0 },
    approvedAt: Date,
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    preparedBy: { type: preparerSchema, default: undefined },
    presidentReview: { type: reviewSchema, default: undefined },
    adviserReview: { type: reviewSchema, default: undefined },
    deanReview: { type: reviewSchema, default: undefined },
    directorReview: { type: reviewSchema, default: undefined },
    ovpsasReview: { type: reviewSchema, default: undefined },
  },
  { _id: false },
);

const organizationDocumentSchema = new mongoose.Schema(
  {
    org: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
      index: true,
    },
    documentType: {
      type: String,
      enum: DOCUMENT_TYPES,
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 150,
    },
    schoolYear: {
      type: String,
      required: true,
      trim: true,
      match: [/^\d{4}-\d{4}$/, "School year must use the YYYY-YYYY format."],
    },
    // Organization Plans cover a whole academic year, so they do not carry a
    // semester. Annual Reports stay semester scoped.
    semester: {
      type: String,
      enum: SEMESTERS,
      required: function requiredSemester() {
        return this.documentType === "Annual Report";
      },
    },
    // Structured Organization Plan content entered in the form.
    plan: { type: planSchema, default: undefined },
    totalBudget: { type: Number, min: 0, default: 0 },
    // Generated Accomplishment Report content. Annual Reports can be submitted
    // from the generated narrative and proof photos without a manual upload.
    accomplishment: { type: accomplishmentSchema, default: undefined },
    attachments: {
      type: [attachmentSchema],
      required: true,
      validate: [
        {
          validator: function validateRequiredAttachments() {
            if (this.documentType === "Activity Plan") return true;
            const hasAttachments =
              Array.isArray(this.attachments) && this.attachments.length >= 1;
            const narrative = this.accomplishment?.narrative;
            const hasNarrative = Boolean(
              String(narrative?.introduction || "").trim(),
            );
            const hasPhotos =
              (this.accomplishment?.photos || []).length > 0 ||
              (this.accomplishment?.rosterPhotos || []).length > 0;
            return hasAttachments || hasNarrative || hasPhotos;
          },
          message:
            "Attach at least one document or generate the accomplishment report content.",
        },
        {
          validator: (attachments) => attachments.length <= 10,
          message: "A submission can contain at most 10 attachments.",
        },
      ],
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    // The officer who prepared the most recent version of the plan. This is the
    // first signatory shown before the review chain.
    preparedBy: { type: preparerSchema, default: undefined },
    status: {
      type: String,
      enum: DOCUMENT_STATUSES,
      default: "Pending Adviser Review",
      index: true,
    },
    presidentReview: {
      type: reviewSchema,
      default: undefined,
    },
    adviserReview: {
      type: reviewSchema,
      default: undefined,
    },
    deanReview: {
      type: reviewSchema,
      default: undefined,
    },
    directorReview: {
      type: reviewSchema,
      default: undefined,
    },
    ovpsasReview: {
      type: reviewSchema,
      default: undefined,
    },
    // Set when the plan first receives final approval. From then on the first
    // lockedProjectCount projects can never be edited or removed.
    projectsLockedAt: Date,
    lockedProjectCount: { type: Number, min: 0, default: 0 },
    approvedSnapshot: {
      type: approvedSnapshotSchema,
      default: undefined,
    },
    approvedAt: Date,
    approvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
  },
  { timestamps: true },
);

organizationDocumentSchema.index({ org: 1, documentType: 1, createdAt: -1 });
organizationDocumentSchema.index({
  org: 1,
  documentType: 1,
  schoolYear: 1,
  status: 1,
});
organizationDocumentSchema.index({ status: 1, createdAt: -1 });

organizationDocumentSchema.pre("validate", function validateSchoolYear() {
  const match = /^(\d{4})-(\d{4})$/.exec(this.schoolYear || "");
  if (match && Number(match[2]) !== Number(match[1]) + 1) {
    this.invalidate(
      "schoolYear",
      "School year must contain consecutive years, for example 2026-2027.",
    );
  }
});

organizationDocumentSchema.pre("validate", function normalizePlanTotals() {
  if (this.documentType === "Activity Plan") {
    const projects = this.plan?.projects || [];
    this.totalBudget = projects.reduce((sum, project) => {
      if (Array.isArray(project?.budgetItems) && project.budgetItems.length) {
        project.budgetAmount = project.budgetItems.reduce(
          (itemSum, item) => itemSum + Number(item?.amount || 0),
          0,
        );
      }
      return sum + Number(project?.budgetAmount || 0);
    }, 0);
  } else {
    this.totalBudget = 0;
  }
});

const OrganizationDocument = mongoose.model(
  "OrganizationDocument",
  organizationDocumentSchema,
);

module.exports = OrganizationDocument;
module.exports.DOCUMENT_TYPES = DOCUMENT_TYPES;
module.exports.SEMESTERS = SEMESTERS;
module.exports.DOCUMENT_STATUSES = DOCUMENT_STATUSES;
