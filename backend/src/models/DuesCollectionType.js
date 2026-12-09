const mongoose = require("mongoose");

const TARGET_LEVELS = [
  "All",
  "1st Year",
  "2nd Year",
  "3rd Year",
  "4th Year",
  "5th Year+",
];

const duesCollectionTypeSchema = new mongoose.Schema(
  {
    org: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
      index: true,
    },
    name: {
      type: String,
      required: [true, "Dues type name is required."],
      trim: true,
      maxlength: 100,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },
    category: {
      type: String,
      trim: true,
      maxlength: 100,
      default: "General",
    },
    defaultAmount: {
      type: Number,
      min: 0,
      default: 0,
    },
    defaultTargetAudience: {
      type: String,
      trim: true,
      default: "All org members",
    },
    defaultTargetYearLevel: {
      type: String,
      enum: TARGET_LEVELS,
      default: "All",
    },
    defaultRequiresClearance: {
      type: Boolean,
      default: false,
    },
    status: {
      type: String,
      enum: ["active", "archived"],
      default: "active",
      index: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  { timestamps: true },
);

duesCollectionTypeSchema.index({ org: 1, status: 1, name: 1 });

module.exports = mongoose.model(
  "DuesCollectionType",
  duesCollectionTypeSchema,
);
module.exports.TARGET_LEVELS = TARGET_LEVELS;
