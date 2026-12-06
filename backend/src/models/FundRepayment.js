const mongoose = require("mongoose");

const fundRepaymentSchema = new mongoose.Schema(
  {
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
      index: true,
    },
    borrowing: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "FundBorrowing",
      required: true,
      index: true,
    },
    amount: { type: Number, required: true, min: 0 },
    date: { type: Date, required: true },
    notes: { type: String, trim: true, maxlength: 500, default: "" },
    recordedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  { timestamps: true },
);

fundRepaymentSchema.index({
  organization: 1,
  borrowing: 1,
  date: -1,
  createdAt: -1,
});

module.exports = mongoose.model("FundRepayment", fundRepaymentSchema);
