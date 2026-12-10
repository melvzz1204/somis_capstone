const mongoose = require("mongoose");

const feeSchema = new mongoose.Schema(
  {
    // Organization scoping field (CRITICAL FOR MULTI-TENANCY)
    org: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Organization",
      required: [true, "Organization ID is required to create a fee drive"],
      index: true, // Speeds up queries when searching fees by org
    },
    title: {
      type: String,
      required: [true, "Fee title is required"],
      trim: true,
    },
    category: {
      type: String,
      default: "general",
      trim: true,
    },
    amount: {
      type: Number,
      required: [true, "Amount is required"],
      min: [0, "Amount cannot be negative"],
    },
    academicYear: {
      type: String,
      required: [true, "Academic Year is required"],
    },
    semester: {
      type: String,
      required: [true, "Semester is required"],
    },
    targetAudience: {
      type: String,
      trim: true,
      default: "",
    },
    targetProgram: {
      type: String,
      trim: true,
      default: "",
    },
    targetYearLevel: {
      type: String,
      enum: [
        "All",
        "1st Year",
        "2nd Year",
        "3rd Year",
        "4th Year",
        "5th Year+",
      ],
      default: "All",
    },
    targetMembers: [
      {
        _id: false,
        member: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "Member",
          default: null,
        },
        student: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "User",
          default: null,
        },
        name: { type: String, required: true, trim: true },
        email: { type: String, required: true, trim: true, lowercase: true },
        studentIdNumber: { type: String, trim: true, default: "" },
        yearLevel: { type: String, trim: true, default: "" },
        program: { type: String, trim: true, default: "" },
        section: { type: String, trim: true, default: "" },
        role: { type: String, trim: true, default: "Member" },
      },
    ],
    targetMemberCount: {
      type: Number,
      min: 0,
      default: 0,
    },
    expectedCollection: {
      type: Number,
      min: 0,
      default: 0,
    },
    dueDate: {
      type: Date,
      required: [true, "Due date is required"],
    },
    description: {
      type: String,
      trim: true,
    },
    // When true, the collection blocks the annual clearance of every targeted
    // member until it is paid. The clearance checklist is derived from these
    // flagged collections, so no separate requirement record is stored.
    requiresClearance: {
      type: Boolean,
      default: false,
      index: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
    status: {
      type: String,
      enum: ["active", "archived", "closed"],
      default: "active",
    },
    // Closing is terminal and keeps the collection for audit. It stops new
    // payments but never deletes payments, transactions, or archive rows.
    closedAt: Date,
    closedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    // President-only organization view state. This must not hide the fee from students.
    treasurerArchived: {
      type: Boolean,
      default: false,
      index: true,
    },
    // Dues collection approval: the Organization President initiates the
    // collection and the Faculty Adviser must approve it before it is
    // finalized (visible/payable to students).
    approvalStatus: {
      type: String,
      enum: ["pending_adviser", "approved", "rejected"],
      default: "pending_adviser",
      index: true,
    },
    adviserReview: {
      decision: { type: String, enum: ["Approved", "Rejected"] },
      remarks: { type: String, trim: true, maxlength: 500, default: "" },
      // Records whether the review was for the whole collection or only for a
      // due-date change, so a rejected deadline keeps its own badge/comment.
      reviewType: {
        type: String,
        enum: ["collection", "due_date_change"],
      },
      previousDueDate: Date,
      requestedDueDate: Date,
      reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
      reviewedAt: Date,
    },
    // A due-date edit by the president is held until the adviser reviews it.
    // The live dueDate is intentionally left unchanged while this is pending.
    // Set when the adviser approves a president-requested deadline extension,
    // so student/organizer views can flag that the due date was extended.
    dueDateExtendedFrom: Date,
    pendingDueDateChange: {
      // Not marked `required` so legacy fees without a pending request remain
      // valid when Mongoose initializes the nested path.
      dueDate: Date,
      previousDueDate: Date,
      previousApprovalStatus: {
        type: String,
        enum: ["pending_adviser", "approved", "rejected"],
      },
      // No schema default: a default here makes Mongoose re-create an empty
      // pending object on every later save, even after an adviser decision
      // cleared it. updateFeeDueDate sets this explicitly.
      requestedAt: Date,
      requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    },
    // Where the collection came from. Resolution-based collections keep the
    // existing authorization rules; direct collections are created by the
    // organization leader from a configured dues type.
    source: {
      type: String,
      enum: ["resolution", "direct"],
      default: "resolution",
      index: true,
    },
    duesType: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "DuesCollectionType",
      default: null,
      index: true,
    },
    // The adopted resolution that authorizes this fee drive. Kept optional at
    // the schema level so legacy fees remain valid on save(); enforced for new
    // documents via the isNew hook below and in the controller.
    resolution: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Resolution",
      default: null,
      index: true,
    },
  },
  {
    timestamps: true,
  },
);

feeSchema.index({ org: 1, status: 1, dueDate: 1 });
feeSchema.index({ org: 1, "targetMembers.member": 1 });
feeSchema.index({ org: 1, "targetMembers.student": 1 });
feeSchema.index({ org: 1, approvalStatus: 1, "targetMembers.email": 1 });
feeSchema.index({ org: 1, resolution: 1 });
feeSchema.index({ org: 1, duesType: 1 });

feeSchema.pre("validate", function requireAuthorizationForNewFees() {
  if (!this.isNew) return;
  if (this.source === "direct") {
    if (!this.duesType) {
      this.invalidate(
        "duesType",
        "Select a dues type before creating a direct collection.",
      );
    }
    return;
  }
  if (!this.resolution) {
    this.invalidate(
      "resolution",
      "An adopted resolution is required to create a fee drive.",
    );
  }
});

module.exports = mongoose.model("Fee", feeSchema);
