const mongoose = require("mongoose");

// Shared enums mirror the standalone Proposal model so an embedded activity
// proposal carries the exact same option sets as a legacy Proposal document.
const ACTIVITY_CATEGORIES = [
  "Academic",
  "Non-Academic",
  "Community Service",
  "Fundraiser",
  "Sports & Recreation",
  "General Assembly / Meeting",
  "Others",
];
const TARGET_VENUES = [
  "AVR",
  "Gymnasium",
  "Student Center",
  "Classroom",
  "Outdoor Grounds",
  "Off-Campus / Virtual",
  "Others",
];
const RESOLUTION_STATUSES = [
  "Draft",
  "Submitted",
  "Pending Adviser Review",
  "Pending Dean Review",
  "Pending Director Review",
  "Pending OVPSAS Approval",
  "Adopted",
  "Rejected",
];

const attachmentSchema = new mongoose.Schema(
  {
    originalName: String,
    filename: String,
    path: String,
    mimetype: String,
    size: Number,
  },
  { _id: true },
);

const reviewSchema = new mongoose.Schema(
  {
    decision: { type: String, enum: ["Approved", "Rejected"] },
    digitalSignature: { type: String, trim: true, maxlength: 150 },
    remarks: { type: String, trim: true, maxlength: 500, default: "" },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    reviewedAt: Date,
  },
  { _id: false },
);

// One funding source and the amount allocated from it. Multiple rows are
// allowed so a proposal can be funded by dues, org funds, and fundraisers.
// `basis` tells the signatory chain whether the amount is already collected,
// still expected, or manually declared. The remaining fields are a snapshot of
// the computation (member count, collected, expected, rate) so reviewers can
// expand the row and see how the amount was derived.
const FUND_SOURCE_BASES = ["Collected", "Expected", "Manual", "Borrowed"];
const FUND_SOURCE_TYPES = ["Dues", "Rate", "Manual", "Borrowed"];
const BORROWED_FROM_TYPES = ["Dues", "External"];

const fundSourceSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 200 },
    amount: { type: Number, required: true, min: 0, default: 0 },
    basis: {
      type: String,
      enum: FUND_SOURCE_BASES,
      default: "Manual",
    },
    sourceType: {
      type: String,
      enum: FUND_SOURCE_TYPES,
      default: "Manual",
    },
    studentCount: { type: Number, min: 0, default: 0 },
    collectedAmount: { type: Number, min: 0, default: 0 },
    expectedCollection: { type: Number, min: 0, default: 0 },
    ratePerStudent: { type: Number, min: 0, default: 0 },
    // True for the row automatically derived from the resolution's dues plan.
    linkedToDuesPlan: { type: Boolean, default: false },
    // Borrowed source details. Borrowing can come from another dues collection
    // or from an outside entity. The row amount is the principal.
    borrowedFromType: {
      type: String,
      enum: BORROWED_FROM_TYPES,
      default: null,
    },
    borrowedFromFee: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Fee",
      default: null,
    },
    borrowedFromName: { type: String, trim: true, maxlength: 200, default: "" },
    borrowedFromContact: {
      type: String,
      trim: true,
      maxlength: 150,
      default: "",
    },
    borrowedFromReference: {
      type: String,
      trim: true,
      maxlength: 150,
      default: "",
    },
    repaymentDueDate: { type: Date, default: null },
    borrowingNotes: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },
  },
  { _id: false },
);

const activityProposalSchema = new mongoose.Schema(
  {
    proposalTitle: { type: String, required: true, trim: true, maxlength: 150 },
    activityCategory: {
      type: String,
      required: true,
      enum: ACTIVITY_CATEGORIES,
    },
    // Free-text detail used only when activityCategory === "Others".
    activityCategoryOther: {
      type: String,
      trim: true,
      maxlength: 100,
      default: "",
      validate: {
        validator(value) {
          return (
            this.activityCategory !== "Others" ||
            Boolean(String(value || "").trim())
          );
        },
        message:
          "Specify the activity category when Others is selected.",
      },
    },
    projectObjectives: { type: String, required: true, trim: true },
    projectDescription: { type: String, required: true, trim: true },
    requestedStartDateTime: { type: Date, required: true },
    requestedEndDateTime: { type: Date, required: true },
    targetVenue: {
      type: String,
      required: true,
      enum: TARGET_VENUES,
    },
    // Free-text detail used only when targetVenue === "Others".
    targetVenueOther: {
      type: String,
      trim: true,
      maxlength: 150,
      default: "",
      validate: {
        validator(value) {
          return (
            this.targetVenue !== "Others" || Boolean(String(value || "").trim())
          );
        },
        message: "Specify the target venue when Others is selected.",
      },
    },
    expectedAttendees: { type: Number, required: true, min: 0 },
    // The audience follows the organization's actual roster (all members or
    // one year level), so the value is not restricted to a fixed list.
    targetAudience: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    // The three columns behind targetAudience. They stay optional so records
    // saved with the old one-column control keep validating.
    targetProgram: { type: String, trim: true, maxlength: 100, default: "" },
    targetYearLevel: { type: String, trim: true, maxlength: 100, default: "" },
    targetSection: { type: String, trim: true, maxlength: 100, default: "" },
    totalBudgetAllocation: { type: Number, required: true, min: 0 },
    // Structured breakdown of the budget: one row per funding source.
    // `sourceOfFunds`/`totalBudgetAllocation` stay as derived/legacy mirrors.
    fundSources: { type: [fundSourceSchema], default: [] },
    sourceOfFunds: { type: String, required: true, trim: true, maxlength: 500 },
    projectLeadPerson: { type: String, required: true, trim: true },
    projectLeadContact: { type: String, required: true, trim: true },
    // Hints fee linkage; optional guard for the fee-collection step.
    requiresFeeCollection: { type: Boolean, default: false },
    // "collection" resolutions authorize a dues collection only, with no
    // activity dates, venue, or attendees. Existing records default to
    // "activity" so the original workflow is unchanged.
    proposalType: {
      type: String,
      enum: ["activity", "collection"],
      default: "activity",
    },
    // Dues collection plan captured with the resolution so the dues creation
    // step can inherit the approved title, category, and per-student amount.
    duesCollectionTitle: {
      type: String,
      trim: true,
      maxlength: 150,
      default: "",
    },
    duesCollectionCategory: {
      type: String,
      trim: true,
      maxlength: 100,
      default: "",
    },
    duesCollectionCategoryLabel: {
      type: String,
      trim: true,
      maxlength: 150,
      default: "",
    },
    duesCollectionAmount: { type: Number, min: 0, default: 0 },
    // Snapshot of the suggested contribution shown while drafting. The actual
    // collection amount stays in duesCollectionAmount and remains editable.
    duesSuggestedRate: { type: Number, min: 0, default: 0 },
    duesSuggestedTargetCount: { type: Number, min: 0, default: 0 },
    duesSuggestedBudget: { type: Number, min: 0, default: 0 },
    duesSuggestedOtherFunding: { type: Number, min: 0, default: 0 },
    duesManualOverride: { type: Boolean, default: false },
    duesCollectionTargetYearLevel: {
      type: String,
      enum: ["All", "1st Year", "2nd Year", "3rd Year", "4th Year", "5th Year+"],
      default: "All",
    },
    // Why the organization needs to collect without holding an activity. Only
    // used by collection-only resolutions; the custom text applies when the
    // choice is "Others".
    duesCollectionReason: {
      type: String,
      trim: true,
      maxlength: 100,
      default: "",
    },
    duesCollectionReasonOther: {
      type: String,
      trim: true,
      maxlength: 150,
      default: "",
    },
    attachments: { type: [attachmentSchema], default: [] },
  },
  { _id: false },
);

const resolutionSchema = new mongoose.Schema(
  {
    org: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
      index: true,
    },
    // Meeting-first: a resolution is grounded in exactly one prior meeting.
    meeting: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Meeting",
      required: true,
      index: true,
    },
    resolutionNumber: {
      type: String,
      trim: true,
      uppercase: true,
      default: "",
    },
    seriesYear: { type: Number },
    title: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      maxlength: 200,
    },
    subject: { type: String, trim: true, maxlength: 300, default: "" },
    whereasClauses: { type: [String], default: [] },
    // The full resolution text lives in the uploaded attachment; clauses are
    // kept only for older records and are no longer collected on create.
    resolvedClauses: { type: [String], default: [] },
    activityProposal: { type: activityProposalSchema, required: true },
    // Optional link to one project in the approved annual Organization Plan.
    // The title and academic year are snapshotted so the resolution keeps its
    // context even if the plan is later revised.
    plan: {
      document: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "OrganizationDocument",
        default: null,
      },
      projectId: { type: mongoose.Schema.Types.ObjectId, default: null },
      programService: { type: String, trim: true, maxlength: 200, default: "" },
      projectTitle: { type: String, trim: true, maxlength: 2000, default: "" },
      academicYear: { type: String, trim: true, default: "" },
    },
    attachments: { type: [attachmentSchema], default: [] },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    status: {
      type: String,
      enum: RESOLUTION_STATUSES,
      default: "Draft",
    },
    submittedAt: Date,

    // Resubmission lineage: a rejected resolution can be revised and
    // resubmitted instead of recreated. The resubmission keeps pointing at
    // the original record and carries an -REn suffixed number on submit.
    resubmissionOf: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Resolution",
      default: null,
      index: true,
    },
    resubmitCount: { type: Number, default: 0, min: 0 },
    baseResolutionNumber: { type: String, trim: true, uppercase: true, default: "" },

    presidentReview: reviewSchema, // step 2 (org_admin / president)
    adviserReview: reviewSchema, // step 3
    deanReview: reviewSchema, // step 4 -> director
    directorReview: reviewSchema, // step 5 -> OVPSAS
    ovpsasReview: reviewSchema, // step 6 -> Adopted

    adoptedAt: Date,
    adoptedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

resolutionSchema.index({ org: 1, status: 1, createdAt: -1 });
resolutionSchema.index(
  { org: 1, resolutionNumber: 1 },
  {
    unique: true,
    partialFilterExpression: { resolutionNumber: { $type: "string", $ne: "" } },
  },
);

resolutionSchema.pre("validate", function normalizeAndValidate() {
  // Trim clause arrays and drop blank entries before the built-in validators run.
  if (Array.isArray(this.whereasClauses)) {
    this.whereasClauses = this.whereasClauses
      .map((clause) => String(clause).trim())
      .filter(Boolean);
  }
  if (Array.isArray(this.resolvedClauses)) {
    this.resolvedClauses = this.resolvedClauses
      .map((clause) => String(clause).trim())
      .filter(Boolean);
  }

  // 1. Embedded proposal end must be after its start.
  const proposal = this.activityProposal;
  if (
    proposal?.requestedStartDateTime &&
    proposal?.requestedEndDateTime &&
    proposal.requestedEndDateTime <= proposal.requestedStartDateTime
  ) {
    this.invalidate(
      "activityProposal.requestedEndDateTime",
      "End date and time must be after the start date and time.",
    );
  }

  // 3. A resolution number is mandatory once it leaves the draft stage.
  if (this.status !== "Draft" && !String(this.resolutionNumber || "").trim()) {
    this.invalidate(
      "resolutionNumber",
      "A resolution number is required once a resolution is submitted.",
    );
  }

  // 4. Adoption requires an approved OVPSAS review with a timestamp.
  // Full chain: president -> adviser -> dean -> director -> OVPSAS.
  if (
    this.status === "Adopted" &&
    !(
      this.ovpsasReview?.decision === "Approved" &&
      this.ovpsasReview?.reviewedAt
    )
  ) {
    this.invalidate(
      "status",
      "A resolution can only be adopted after OVPSAS approves it.",
    );
  }
});

const Resolution = mongoose.model("Resolution", resolutionSchema);

Resolution.ACTIVITY_CATEGORIES = ACTIVITY_CATEGORIES;
Resolution.TARGET_VENUES = TARGET_VENUES;
Resolution.RESOLUTION_STATUSES = RESOLUTION_STATUSES;

module.exports = Resolution;
