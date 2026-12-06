const FundBorrowing = require("../models/FundBorrowing");
const Fee = require("../models/Fee");
const Payment = require("../models/Payment");
const Transaction = require("../models/Transaction");
const {
  getCurrentAcademicPeriod,
  getAcademicPeriodFilter,
} = require("./academicPeriod");

const roundMoney = (value) => Math.round(Number(value || 0) * 100) / 100;

const getVerifiedPaymentTotalForFee = async (organizationId, feeId) => {
  const rows = await Payment.aggregate([
    {
      $match: {
        organization: organizationId,
        status: "VERIFIED",
        $or: [{ fee: feeId }, { "feeAllocations.fee": feeId }],
      },
    },
    {
      $project: {
        allocations: {
          $cond: [
            {
              $gt: [{ $size: { $ifNull: ["$feeAllocations", []] } }, 0],
            },
            "$feeAllocations",
            [{ fee: "$fee", amount: "$claimedAmount" }],
          ],
        },
      },
    },
    { $unwind: "$allocations" },
    { $match: { "allocations.fee": feeId } },
    { $group: { _id: null, total: { $sum: "$allocations.amount" } } },
  ]);
  return Number(rows[0]?.total || 0);
};

const getPostedExpensesForFee = async (organizationId, feeId) => {
  const period = await getCurrentAcademicPeriod();
  const rows = await Transaction.aggregate([
    {
      $match: {
        organization: organizationId,
        fundingFee: feeId,
        ...getAcademicPeriodFilter(period),
        type: "expense",
        status: { $ne: "Rejected" },
      },
    },
    { $group: { _id: null, total: { $sum: "$amount" } } },
  ]);
  return Number(rows[0]?.total || 0);
};

const getOutstandingBorrowingsForFee = async (
  organizationId,
  feeId,
  excludeBorrowingId = null,
) => {
  const match = {
    organization: organizationId,
    sourceType: "Dues",
    sourceFee: feeId,
    status: { $in: ["Active", "Partially repaid", "Overdue"] },
  };
  if (excludeBorrowingId) {
    match._id = { $ne: excludeBorrowingId };
  }
  const rows = await FundBorrowing.aggregate([
    { $match: match },
    {
      $group: {
        _id: null,
        total: {
          $sum: {
            $max: [
              0,
              {
                $subtract: [
                  { $ifNull: ["$principal", 0] },
                  { $ifNull: ["$amountRepaid", 0] },
                ],
              },
            ],
          },
        },
      },
    },
  ]);
  return Number(rows[0]?.total || 0);
};

const getFeeBorrowingBreakdown = async ({
  organizationId,
  feeId,
  excludeBorrowingId = null,
}) => {
  const [verified, expenses, outstanding] = await Promise.all([
    getVerifiedPaymentTotalForFee(organizationId, feeId),
    getPostedExpensesForFee(organizationId, feeId),
    getOutstandingBorrowingsForFee(
      organizationId,
      feeId,
      excludeBorrowingId,
    ),
  ]);
  return {
    verifiedAmount: roundMoney(verified),
    postedExpenses: roundMoney(expenses),
    outstandingBorrowings: roundMoney(outstanding),
    availableAmount: roundMoney(verified - expenses - outstanding),
  };
};

const getFeeAvailableForBorrowing = async (args) => {
  const breakdown = await getFeeBorrowingBreakdown(args);
  return breakdown.availableAmount;
};

const createBorrowingsFromResolution = async (resolution, userId) => {
  const sources = (resolution.activityProposal?.fundSources || []).filter(
    (source) => source.sourceType === "Borrowed",
  );
  if (sources.length === 0) return [];

  const period = await getCurrentAcademicPeriod();
  const requiredByFee = new Map();

  for (const source of sources) {
    const amount = Number(source.amount || 0);
    if (!(amount > 0)) {
      throw new Error("Borrowed fund sources must have a positive amount.");
    }
    if (!source.repaymentDueDate) {
      throw new Error(
        "Borrowed fund sources must include a repayment due date.",
      );
    }
    if (source.borrowedFromType === "Dues") {
      if (!source.borrowedFromFee) {
        throw new Error("Select the dues collection to borrow from.");
      }
      const feeId = String(source.borrowedFromFee);
      requiredByFee.set(feeId, (requiredByFee.get(feeId) || 0) + amount);
    } else if (!String(source.borrowedFromName || "").trim()) {
      throw new Error("Enter the lender or source of the borrowed funds.");
    }
  }

  for (const [feeId, required] of requiredByFee.entries()) {
    const fee = await Fee.findOne({
      _id: feeId,
      org: resolution.org,
    }).select("title");
    if (!fee) {
      throw new Error("A selected borrowing source dues collection was not found.");
    }
    const available = await getFeeAvailableForBorrowing({
      organizationId: resolution.org,
      feeId,
    });
    if (available < required) {
      throw new Error(
        `Insufficient available balance in ${fee.title}. Available: PHP ${available.toFixed(2)}.`,
      );
    }
  }

  const borrowings = [];
  for (const source of sources) {
    const sourceType = source.borrowedFromType === "Dues" ? "Dues" : "External";
    let sourceName = String(source.borrowedFromName || "").trim();
    if (sourceType === "Dues") {
      const fee = await Fee.findById(source.borrowedFromFee).select("title");
      sourceName = fee?.title || "Dues collection";
    } else if (!sourceName) {
      throw new Error("Enter the lender or source of the borrowed funds.");
    }

    const borrowing = await FundBorrowing.findOneAndUpdate(
      {
        organization: resolution.org,
        resolution: resolution._id,
        sourceType,
        sourceFee: sourceType === "Dues" ? source.borrowedFromFee : null,
        sourceName,
      },
      {
        $setOnInsert: {
          principal: roundMoney(source.amount),
          amountRepaid: 0,
          dueDate: new Date(source.repaymentDueDate),
          status: sourceType === "Dues" ? "Active" : "Pending receipt",
          receivedAt: sourceType === "Dues" ? new Date() : null,
          notes: String(source.borrowingNotes || "").trim(),
          sourceContact: String(source.borrowedFromContact || "").trim(),
          sourceReference: String(source.borrowedFromReference || "").trim(),
          academicYear: period.academicYear,
          semester: period.semester,
          createdBy: userId || null,
          approvedBy: userId || null,
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
    borrowings.push(borrowing);
  }

  return borrowings;
};

module.exports = {
  roundMoney,
  getVerifiedPaymentTotalForFee,
  getPostedExpensesForFee,
  getOutstandingBorrowingsForFee,
  getFeeBorrowingBreakdown,
  getFeeAvailableForBorrowing,
  createBorrowingsFromResolution,
};
