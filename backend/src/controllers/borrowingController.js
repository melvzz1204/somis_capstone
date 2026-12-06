const mongoose = require("mongoose");
const FundBorrowing = require("../models/FundBorrowing");
const FundRepayment = require("../models/FundRepayment");
const {
  getCurrentAcademicPeriod,
  getAcademicPeriodFilter,
} = require("../util/academicPeriod");

const roundMoney = (value) => Math.round(Number(value || 0) * 100) / 100;

const BORROWING_POPULATE = [
  { path: "sourceFee", select: "title amount" },
  {
    path: "resolution",
    select:
      "resolutionNumber title activityProposal.proposalTitle activityProposal.duesCollectionTitle",
  },
];

const withEffectiveStatus = (borrowing) => {
  const principal = Number(borrowing.principal || 0);
  const repaid = Number(borrowing.amountRepaid || 0);
  const balance = Math.max(0, roundMoney(principal - repaid));
  let status = borrowing.status;
  if (balance <= 0) {
    status = "Repaid";
  } else if (
    ["Active", "Partially repaid", "Overdue"].includes(status) &&
    borrowing.dueDate &&
    new Date(borrowing.dueDate).getTime() < Date.now()
  ) {
    status = "Overdue";
  }
  return { ...borrowing, balance, status };
};

const listBorrowings = async (req, res) => {
  try {
    const period = await getCurrentAcademicPeriod();
    const borrowings = await FundBorrowing.find({
      organization: req.user.organization,
      ...getAcademicPeriodFilter(period),
    })
      .populate(BORROWING_POPULATE)
      .sort({ dueDate: 1, createdAt: -1 })
      .lean();

    const ids = borrowings.map((borrowing) => borrowing._id);
    const repayments = ids.length
      ? await FundRepayment.find({
          organization: req.user.organization,
          borrowing: { $in: ids },
        })
          .sort({ date: 1, createdAt: 1 })
          .lean()
      : [];
    const repaymentsByBorrowing = new Map();
    repayments.forEach((repayment) => {
      const key = String(repayment.borrowing);
      if (!repaymentsByBorrowing.has(key)) {
        repaymentsByBorrowing.set(key, []);
      }
      repaymentsByBorrowing.get(key).push(repayment);
    });

    const data = borrowings.map((borrowing) => {
      const item = withEffectiveStatus(borrowing);
      item.repayments = repaymentsByBorrowing.get(String(borrowing._id)) || [];
      return item;
    });

    return res.json({ success: true, count: data.length, data });
  } catch (error) {
    console.error("Error fetching borrowings:", error);
    return res.status(500).json({
      success: false,
      message: "Could not fetch borrowings.",
    });
  }
};

const confirmBorrowingReceipt = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(String(req.params.id || ""))) {
      return res.status(400).json({
        success: false,
        message: "Invalid borrowing identifier.",
      });
    }
    const borrowing = await FundBorrowing.findOne({
      _id: req.params.id,
      organization: req.user.organization,
    });
    if (!borrowing) {
      return res.status(404).json({
        success: false,
        message: "Borrowing not found for your organization.",
      });
    }
    if (borrowing.sourceType !== "External") {
      return res.status(400).json({
        success: false,
        message: "Only external borrowings require receipt confirmation.",
      });
    }
    if (borrowing.status !== "Pending receipt") {
      return res.status(409).json({
        success: false,
        message: "This borrowing has already been received.",
      });
    }

    borrowing.status = "Active";
    borrowing.receivedAt = new Date();
    await borrowing.save();
    await borrowing.populate(BORROWING_POPULATE);

    return res.json({
      success: true,
      message: "Borrowing marked as received.",
      data: withEffectiveStatus(borrowing.toObject({ virtuals: true })),
    });
  } catch (error) {
    console.error("Error confirming borrowing receipt:", error);
    return res.status(500).json({
      success: false,
      message: "Could not confirm the borrowing receipt.",
    });
  }
};

const recordBorrowingRepayment = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(String(req.params.id || ""))) {
      return res.status(400).json({
        success: false,
        message: "Invalid borrowing identifier.",
      });
    }

    const amount = Number(req.body?.amount);
    const date = new Date();
    const notes = String(req.body?.notes || "").trim();

    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({
        success: false,
        message: "Repayment amount must be greater than zero.",
      });
    }
    if (notes.length > 500) {
      return res.status(400).json({
        success: false,
        message: "Repayment notes must not exceed 500 characters.",
      });
    }

    const borrowing = await FundBorrowing.findOne({
      _id: req.params.id,
      organization: req.user.organization,
    });
    if (!borrowing) {
      return res.status(404).json({
        success: false,
        message: "Borrowing not found for your organization.",
      });
    }
    if (borrowing.status === "Pending receipt") {
      return res.status(409).json({
        success: false,
        message: "Confirm receipt of this borrowing before recording repayments.",
      });
    }

    const balance = Math.max(
      0,
      roundMoney(
        Number(borrowing.principal || 0) - Number(borrowing.amountRepaid || 0),
      ),
    );
    if (balance <= 0) {
      return res.status(409).json({
        success: false,
        message: "This borrowing is already fully repaid.",
      });
    }
    if (amount > balance) {
      return res.status(400).json({
        success: false,
        message: `Repayment cannot exceed the remaining balance of PHP ${balance.toLocaleString(
          "en-PH",
          { minimumFractionDigits: 2, maximumFractionDigits: 2 },
        )}.`,
      });
    }

    const repayment = await FundRepayment.create({
      organization: req.user.organization,
      borrowing: borrowing._id,
      amount: roundMoney(amount),
      date,
      notes,
      recordedBy: req.user._id,
    });

    borrowing.amountRepaid = roundMoney(
      Number(borrowing.amountRepaid || 0) + amount,
    );
    borrowing.status =
      borrowing.amountRepaid >= borrowing.principal
        ? "Repaid"
        : "Partially repaid";
    await borrowing.save();
    await borrowing.populate(BORROWING_POPULATE);

    return res.status(201).json({
      success: true,
      message:
        borrowing.status === "Repaid"
          ? "Borrowing fully repaid."
          : "Repayment recorded.",
      data: {
        borrowing: withEffectiveStatus(borrowing.toObject({ virtuals: true })),
        repayment,
      },
    });
  } catch (error) {
    console.error("Error recording borrowing repayment:", error);
    return res.status(500).json({
      success: false,
      message: "Could not record the borrowing repayment.",
    });
  }
};

const updateBorrowingRepayment = async (req, res) => {
  try {
    if (
      !mongoose.Types.ObjectId.isValid(String(req.params.id || "")) ||
      !mongoose.Types.ObjectId.isValid(String(req.params.repaymentId || ""))
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid repayment identifier.",
      });
    }

    const amount = Number(req.body?.amount);
    const notes = String(req.body?.notes || "").trim();

    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({
        success: false,
        message: "Repayment amount must be greater than zero.",
      });
    }
    if (notes.length > 500) {
      return res.status(400).json({
        success: false,
        message: "Repayment notes must not exceed 500 characters.",
      });
    }

    const borrowing = await FundBorrowing.findOne({
      _id: req.params.id,
      organization: req.user.organization,
    });
    if (!borrowing) {
      return res.status(404).json({
        success: false,
        message: "Borrowing not found for your organization.",
      });
    }

    const repayment = await FundRepayment.findOne({
      _id: req.params.repaymentId,
      borrowing: borrowing._id,
      organization: req.user.organization,
    });
    if (!repayment) {
      return res.status(404).json({
        success: false,
        message: "Repayment record not found.",
      });
    }

    const otherRepaid = roundMoney(
      Number(borrowing.amountRepaid || 0) - Number(repayment.amount || 0),
    );
    const principal = Number(borrowing.principal || 0);
    const maxAmount = Math.max(0, roundMoney(principal - otherRepaid));

    if (amount > maxAmount) {
      return res.status(400).json({
        success: false,
        message: `Repayment cannot exceed PHP ${maxAmount.toLocaleString(
          "en-PH",
          { minimumFractionDigits: 2, maximumFractionDigits: 2 },
        )} for this borrowing.`,
      });
    }

    repayment.amount = roundMoney(amount);
    repayment.notes = notes;
    await repayment.save();

    borrowing.amountRepaid = roundMoney(otherRepaid + amount);
    borrowing.status =
      borrowing.amountRepaid >= principal
        ? "Repaid"
        : borrowing.amountRepaid > 0
          ? "Partially repaid"
          : "Active";
    await borrowing.save();
    await borrowing.populate(BORROWING_POPULATE);

    return res.json({
      success: true,
      message: "Repayment updated.",
      data: {
        borrowing: withEffectiveStatus(borrowing.toObject({ virtuals: true })),
        repayment,
      },
    });
  } catch (error) {
    console.error("Error updating borrowing repayment:", error);
    return res.status(500).json({
      success: false,
      message: "Could not update the borrowing repayment.",
    });
  }
};

module.exports = {
  listBorrowings,
  confirmBorrowingReceipt,
  recordBorrowingRepayment,
  updateBorrowingRepayment,
};
