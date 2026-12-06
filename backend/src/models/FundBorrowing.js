const mongoose = require("mongoose");

const BORROWING_STATUSES = [
  "Pending receipt",
  "Active",
  "Partially repaid",
  "Repaid",
  "Overdue",
];

const fundBorrowingSchema = new mongoose.Schema(
  {
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
      index: true,
    },
    resolution: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Resolution",
      default: null,
      index: true,
    },
    sourceType: {
      type: String,
      enum: ["Dues", "External"],
      required: true,
    },
    sourceFee: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Fee",
      default: null,
      index: true,
    },
    sourceName: { type: String, required: true, trim: true, maxlength: 200 },
    sourceContact: { type: String, trim: true, maxlength: 150, default: "" },
    sourceReference: { type: String, trim: true, maxlength: 150, default: "" },
    principal: { type: Number, required: true, min: 0 },
    amountRepaid: { type: Number, min: 0, default: 0 },
    dueDate: { type: Date, required: true },
    status: {
      type: String,
      enum: BORROWING_STATUSES,
      default: "Active",
      index: true,
    },
    receivedAt: { type: Date, default: null },
    notes: { type: String, trim: true, maxlength: 500, default: "" },
    academicYear: { type: String, trim: true, default: "", index: true },
    semester: { type: String, trim: true, default: "", index: true },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    approvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  },
);

fundBorrowingSchema.virtual("balance").get(function getBalance() {
  return Math.max(0, Number(this.principal || 0) - Number(this.amountRepaid || 0));
});

fundBorrowingSchema.index({
  organization: 1,
  status: 1,
  dueDate: 1,
});
fundBorrowingSchema.index({
  organization: 1,
  sourceFee: 1,
  status: 1,
});
fundBorrowingSchema.index({
  organization: 1,
  academicYear: 1,
  semester: 1,
});

module.exports = mongoose.model("FundBorrowing", fundBorrowingSchema);
module.exports.BORROWING_STATUSES = BORROWING_STATUSES;
