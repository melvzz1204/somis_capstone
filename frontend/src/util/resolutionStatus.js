// Shared status vocabulary for the Resolution workflow. Mirrors the status
// helpers used elsewhere (see meetingStatus.js) so every resolution surface —
// secretary list, reviewer queues, and the printable document — renders the
// same labels, colors, and stage messaging.

const STATUS_DRAFT = "Draft";
const STATUS_SUBMITTED = "Submitted";
const STATUS_PENDING_ADVISER = "Pending Adviser Review";
const STATUS_PENDING_DEAN = "Pending Dean Review";
const STATUS_PENDING_DIRECTOR = "Pending Director Review";
const STATUS_PENDING_OVPSAS = "Pending OVPSAS Approval";
const STATUS_ADOPTED = "Adopted";
const STATUS_REJECTED = "Rejected";

const RESOLUTION_STATUSES = [
  STATUS_DRAFT,
  STATUS_SUBMITTED,
  STATUS_PENDING_ADVISER,
  STATUS_PENDING_DEAN,
  STATUS_PENDING_DIRECTOR,
  STATUS_PENDING_OVPSAS,
  STATUS_ADOPTED,
  STATUS_REJECTED,
];

const STATUS_LABELS = {
  [STATUS_DRAFT]: "Draft",
  [STATUS_SUBMITTED]: "Submitted",
  [STATUS_PENDING_ADVISER]: "Pending Adviser Review",
  [STATUS_PENDING_DEAN]: "Pending Dean Review",
  [STATUS_PENDING_DIRECTOR]: "Pending Director Review",
  [STATUS_PENDING_OVPSAS]: "Pending OVPSAS Approval",
  [STATUS_ADOPTED]: "Adopted",
  [STATUS_REJECTED]: "Rejected",
};

const STATUS_CLASSES = {
  [STATUS_DRAFT]: "border-slate-200 bg-slate-50 text-slate-700",
  [STATUS_SUBMITTED]: "border-amber-200 bg-amber-50 text-amber-800",
  [STATUS_PENDING_ADVISER]: "border-blue-200 bg-blue-50 text-blue-800",
  [STATUS_PENDING_DEAN]: "border-violet-200 bg-violet-50 text-violet-800",
  [STATUS_PENDING_DIRECTOR]: "border-indigo-200 bg-indigo-50 text-indigo-800",
  [STATUS_PENDING_OVPSAS]: "border-orange-200 bg-orange-50 text-orange-800",
  [STATUS_ADOPTED]: "border-emerald-200 bg-emerald-50 text-emerald-800",
  [STATUS_REJECTED]: "border-rose-200 bg-rose-50 text-rose-800",
};

// Which reviewer currently holds a resolution at each pending stage.
const PENDING_REVIEWER_BY_STATUS = {
  [STATUS_SUBMITTED]: "president",
  [STATUS_PENDING_ADVISER]: "adviser",
  [STATUS_PENDING_DEAN]: "dean",
  [STATUS_PENDING_DIRECTOR]: "director",
  [STATUS_PENDING_OVPSAS]: "ovpsas",
};

const TERMINAL_STATUSES = [STATUS_ADOPTED, STATUS_REJECTED];

const isTerminal = (status) => TERMINAL_STATUSES.includes(status);

// Activity categories are a fixed list plus an "Others" escape hatch, where the
// secretary types the actual category in a second field. Keep the display
// consistent everywhere the proposal is shown.
const formatActivityCategory = (proposal) => {
  const category = proposal?.activityCategory || "";
  if (category !== "Others") return category;
  const detail = String(proposal?.activityCategoryOther || "").trim();
  return detail ? `Others: ${detail}` : "Others";
};

// Target venue follows the same fixed-list-plus-"Others" pattern.
const formatTargetVenue = (proposal) => {
  const venue = proposal?.targetVenue || "";
  if (venue !== "Others") return venue;
  const detail = String(proposal?.targetVenueOther || "").trim();
  return detail ? `Others: ${detail}` : "Others";
};

const toMoney = (value) => {
  const amount = Number(String(value ?? "").replace(/,/g, ""));
  return Number.isFinite(amount) && amount >= 0 ? amount : 0;
};

const FUND_SOURCE_BASES = ["Collected", "Expected", "Manual", "Borrowed"];
const FUND_SOURCE_TYPES = ["Dues", "Rate", "Manual", "Borrowed"];
const BORROWED_FROM_TYPES = ["Dues", "External"];

const toBorrowedFromType = (value) => {
  const type = String(value || "").trim().toLowerCase();
  return (
    BORROWED_FROM_TYPES.find((item) => item.toLowerCase() === type) || null
  );
};

// Unknown or missing bases fall back to Manual so legacy rows never claim to
// be collected money.
const toFundSourceBasis = (value) => {
  const basis = String(value || "").trim().toLowerCase();
  return (
    FUND_SOURCE_BASES.find((item) => item.toLowerCase() === basis) ||
    "Manual"
  );
};

const toFundSourceType = (value) => {
  const type = String(value || "").trim().toLowerCase();
  return (
    FUND_SOURCE_TYPES.find((item) => item.toLowerCase() === type) || "Manual"
  );
};

const toCount = (value) => {
  const count = Number(value);
  return Number.isFinite(count) && count >= 0 ? Math.round(count) : 0;
};

// Funding breakdown for display: prefer the structured rows, then fall back to
// the legacy names-only string. Old records put the stored total on the first
// row so the budget is never shown as zero.
const getFundSources = (proposal) => {
  const rows = Array.isArray(proposal?.fundSources)
    ? proposal.fundSources
        .map((row) => ({
          name: String(row?.name || "").trim(),
          amount: toMoney(row?.amount),
          basis: toFundSourceBasis(row?.basis),
          sourceType: toFundSourceType(row?.sourceType),
          studentCount: toCount(row?.studentCount),
          collectedAmount: toMoney(row?.collectedAmount),
          expectedCollection: toMoney(row?.expectedCollection),
          ratePerStudent: toMoney(row?.ratePerStudent),
          linkedToDuesPlan: Boolean(row?.linkedToDuesPlan),
          borrowedFromType: toBorrowedFromType(row?.borrowedFromType),
          borrowedFromFee: row?.borrowedFromFee || null,
          borrowedFromName: String(row?.borrowedFromName || "").trim(),
          borrowedFromContact: String(row?.borrowedFromContact || "").trim(),
          borrowedFromReference: String(
            row?.borrowedFromReference || "",
          ).trim(),
          repaymentDueDate: row?.repaymentDueDate || null,
          borrowingNotes: String(row?.borrowingNotes || "").trim(),
        }))
        .filter((row) => row.name)
    : [];
  if (rows.length > 0) return rows;

  const names = String(proposal?.sourceOfFunds || "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  if (names.length === 0) return [];

  const legacyTotal = toMoney(proposal?.totalBudgetAllocation);
  return names.map((name, index) => ({
    name,
    amount: index === 0 ? legacyTotal : 0,
    basis: "Manual",
    sourceType: "Manual",
    studentCount: 0,
    collectedAmount: 0,
    expectedCollection: 0,
    ratePerStudent: 0,
    linkedToDuesPlan: false,
    borrowedFromType: null,
    borrowedFromFee: null,
    borrowedFromName: "",
    borrowedFromContact: "",
    borrowedFromReference: "",
    repaymentDueDate: null,
    borrowingNotes: "",
  }));
};

const getFundingTotal = (proposal) =>
  getFundSources(proposal).reduce((sum, row) => sum + row.amount, 0);

const FUND_SOURCE_BASIS_CLASSES = {
  Collected: "border-emerald-200 bg-emerald-50 text-emerald-700",
  Expected: "border-amber-200 bg-amber-50 text-amber-800",
  Manual: "border-slate-200 bg-slate-50 text-slate-600",
  Borrowed: "border-violet-200 bg-violet-50 text-violet-700",
};

const getFundSourceBasisClass = (basis) =>
  FUND_SOURCE_BASIS_CLASSES[toFundSourceBasis(basis)] ||
  FUND_SOURCE_BASIS_CLASSES.Manual;

// Review stages that can reject a resolution, in chain order.
const REVIEW_STAGE_FIELDS = [
  ["presidentReview", "Organization President"],
  ["adviserReview", "Faculty Adviser"],
  ["deanReview", "Department Dean"],
  ["directorReview", "Director"],
  ["ovpsasReview", "OVPSAS"],
];

const getRejectionReview = (resolution) => {
  for (const [field, label] of REVIEW_STAGE_FIELDS) {
    const review = resolution?.[field];
    if (review?.decision === "Rejected") {
      return { field, label, review };
    }
  }
  return null;
};

const REJECTION_REASONS = [
  "Incomplete requirements",
  "Wrong document",
  "Unclear file",
  "Needs signature",
];

// The reason dropdown writes straight into the remarks field, so a known preset
// shows itself while any custom entry is treated as "Others".
const getRejectionReasonValue = (remarks) => {
  const value = String(remarks || "").trim();
  if (!value) return "";
  return REJECTION_REASONS.includes(value) ? value : "Others";
};

const getStatusClass = (status) =>
  STATUS_CLASSES[status] || "border-slate-200 bg-slate-50 text-slate-700";

export {
  STATUS_DRAFT,
  STATUS_SUBMITTED,
  STATUS_PENDING_ADVISER,
  STATUS_PENDING_DEAN,
  STATUS_PENDING_DIRECTOR,
  STATUS_PENDING_OVPSAS,
  STATUS_ADOPTED,
  STATUS_REJECTED,
  RESOLUTION_STATUSES,
  STATUS_LABELS,
  STATUS_CLASSES,
  PENDING_REVIEWER_BY_STATUS,
  TERMINAL_STATUSES,
  isTerminal,
  formatActivityCategory,
  formatTargetVenue,
  getFundSources,
  getFundingTotal,
  getFundSourceBasisClass,
  BORROWED_FROM_TYPES,
  toBorrowedFromType,
  getRejectionReview,
  REJECTION_REASONS,
  getRejectionReasonValue,
  getStatusClass,
};
