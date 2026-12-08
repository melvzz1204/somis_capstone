const mongoose = require("mongoose");
const Transaction = require("../models/Transaction");
const Fee = require("../models/Fee");
const Payment = require("../models/Payment");
const FundBorrowing = require("../models/FundBorrowing");
const { getOutstandingBorrowingsForFee } = require("../util/fundBorrowings");
const { saveReceipt, getPublicReceiptUrl } = require("./receiptController");
const {
  getCurrentAcademicPeriod,
  getAcademicPeriodFilter,
  getAcademicPeriodDateRange,
  SEMESTERS,
} = require("../util/academicPeriod");

const normalizeTransaction = (body = {}) => {
  const title = String(body.title || "").trim();
  const type = String(body.type || "")
    .trim()
    .toLowerCase();
  const category = String(body.category || "").trim();
  const reference = String(body.reference || "").trim();
  const amount = Number(body.amount);
  const date = new Date(body.date);

  if (
    !title ||
    !reference ||
    type !== "expense" ||
    !category ||
    !Number.isFinite(amount) ||
    amount < 0 ||
    !body.date ||
    Number.isNaN(date.getTime())
  ) {
    return null;
  }

  const fundingFeeId = body.fundingFeeId || body.fundingFee;
  const fundingBorrowingId =
    body.fundingBorrowingId || body.fundingBorrowing;
  if (
    !mongoose.Types.ObjectId.isValid(String(fundingFeeId || "")) &&
    !mongoose.Types.ObjectId.isValid(String(fundingBorrowingId || ""))
  ) {
    return null;
  }

  return {
    title,
    type,
    category,
    amount,
    fundingFeeId: fundingBorrowingId ? null : fundingFeeId,
    fundingBorrowingId: fundingBorrowingId ? fundingBorrowingId : null,
    date,
    reference,
    status: "Pending",
  };
};

const listTransactions = async (req, res) => {
  try {
    const requestedYear = String(req.query.academicYear || "").trim();
    const requestedSemester = String(req.query.semester || "").trim();
    const period =
      requestedYear && SEMESTERS.includes(requestedSemester)
        ? { academicYear: requestedYear, semester: requestedSemester }
        : await getCurrentAcademicPeriod();
    const legacyRange = getAcademicPeriodDateRange(period);
    const periodFilter = getAcademicPeriodFilter(period);
    const transactions = await Transaction.find({
      organization: req.user.organization,
      type: "expense",
      $or: [
        periodFilter,
        ...(legacyRange
          ? [
              {
                academicYear: { $exists: false },
                date: { $gte: legacyRange.start, $lt: legacyRange.end },
              },
            ]
          : []),
      ],
    })
      .populate("fee", "title amount status")
      .populate("fundingFee", "title amount status")
      .populate("fundingBorrowing", "sourceName sourceType principal dueDate status")
      .populate("reviewedBy", "name role")
      .sort({ date: -1, createdAt: -1 });

    return res.json({
      success: true,
      count: transactions.length,
      data: transactions,
    });
  } catch (error) {
    console.error("Treasury transaction retrieval failed:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to retrieve treasury transactions.",
    });
  }
};

const createTransaction = async (req, res) => {
  if (String(req.body?.type || "").trim().toLowerCase() === "income") {
    return res.status(400).json({
      success: false,
      message:
        "Income entries are no longer recorded. Collections come from verified payments; record only disbursements here.",
    });
  }

  const fields = normalizeTransaction(req.body);
  if (!fields) {
    return res.status(400).json({
      success: false,
      message:
        "Provide a title, reference/OR number, category, amount, date, and a valid funding source.",
    });
  }

  if (!req.file) {
    return res.status(400).json({
      success: false,
      message: "Attach the official receipt image for this expense.",
    });
  }

  try {
    const period = await getCurrentAcademicPeriod();
    let collectionFields = {};

    if (fields.fundingBorrowingId) {
      // Expense charged to an approved borrowing. The borrowing reserves the
      // principal, so available funds shrink as expenses are posted.
      const borrowing = await FundBorrowing.findOne({
        _id: fields.fundingBorrowingId,
        organization: req.user.organization,
        status: { $in: ["Active", "Partially repaid", "Overdue"] },
      }).select("principal amountRepaid sourceName sourceType");

      if (!borrowing) {
        return res.status(404).json({
          success: false,
          message: "The selected active borrowing was not found.",
        });
      }

      const chargedTotals = await Transaction.aggregate([
        {
          $match: {
            organization: req.user.organization,
            fundingBorrowing: borrowing._id,
            ...getAcademicPeriodFilter(period),
            type: "expense",
            status: { $ne: "Rejected" },
          },
        },
        { $group: { _id: null, total: { $sum: "$amount" } } },
      ]);

      const principal = Number(borrowing.principal || 0);
      const repaid = Number(borrowing.amountRepaid || 0);
      const alreadyCharged = Number(chargedTotals[0]?.total || 0);
      const availableAmount = Math.max(
        0,
        principal - repaid - alreadyCharged,
      );

      if (fields.amount > availableAmount) {
        return res.status(409).json({
          success: false,
          message: `Only ₱${availableAmount.toLocaleString("en-PH", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })} remains available from this borrowing.`,
        });
      }

      collectionFields = {
        fundingBorrowing: borrowing._id,
      };
    } else {
      const fundingFee = await Fee.findOne({
        _id: fields.fundingFeeId,
        org: req.user.organization,
        ...getAcademicPeriodFilter(period),
      }).select("title");

      if (!fundingFee) {
        return res.status(404).json({
          success: false,
          message: "The selected dues collection funding source was not found.",
        });
      }

      const [paymentTotals, expenseTotals, outstandingBorrowings] =
        await Promise.all([
          Payment.aggregate([
            {
              $match: {
                organization: req.user.organization,
                status: "VERIFIED",
                $or: [
                  { fee: fundingFee._id },
                  { "feeAllocations.fee": fundingFee._id },
                ],
              },
            },
            {
              $project: {
                allocations: {
                  $cond: [
                    {
                      $gt: [
                        { $size: { $ifNull: ["$feeAllocations", []] } },
                        0,
                      ],
                    },
                    "$feeAllocations",
                    [{ fee: "$fee", amount: "$claimedAmount" }],
                  ],
                },
              },
            },
            { $unwind: "$allocations" },
            { $match: { "allocations.fee": fundingFee._id } },
            {
              $group: {
                _id: null,
                total: { $sum: "$allocations.amount" },
              },
            },
          ]),
          Transaction.aggregate([
            {
              $match: {
                organization: req.user.organization,
                fundingFee: fundingFee._id,
                ...getAcademicPeriodFilter(period),
                type: "expense",
                status: { $ne: "Rejected" },
              },
            },
            { $group: { _id: null, total: { $sum: "$amount" } } },
          ]),
          getOutstandingBorrowingsForFee(
            req.user.organization,
            fundingFee._id,
          ),
        ]);
      const verifiedAmount = Number(paymentTotals[0]?.total || 0);
      const alreadyAllocated = Number(expenseTotals[0]?.total || 0);
      const reservedForBorrowings = Number(outstandingBorrowings || 0);
      const availableAmount = Math.max(
        0,
        verifiedAmount - alreadyAllocated - reservedForBorrowings,
      );

      if (fields.amount > availableAmount) {
        return res.status(409).json({
          success: false,
          message: `Only ₱${availableAmount.toLocaleString("en-PH", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })} remains available from the selected dues collection.`,
        });
      }

      collectionFields = {
        fundingFee: fundingFee._id,
      };
    }

    let receiptImageUrl = "";
    if (req.file) {
      try {
        const relativeReceiptUrl = await saveReceipt(req.file);
        receiptImageUrl = getPublicReceiptUrl(req, relativeReceiptUrl);
      } catch (error) {
        console.error("Expense receipt storage failed:", error);
        return res.status(500).json({
          success: false,
          message: "Unable to store the expense receipt image.",
        });
      }
    }

    const { fundingFeeId, fundingBorrowingId, ...transactionFields } = fields;
    const transaction = await Transaction.create({
      ...transactionFields,
      ...collectionFields,
      ...(receiptImageUrl ? { receiptImageUrl } : {}),
      ...getAcademicPeriodFilter(period),
      organization: req.user.organization,
      createdBy: req.user._id,
    });
    await Promise.all([
      transaction.populate("fee", "title amount status"),
      transaction.populate("fundingFee", "title amount status"),
      transaction.populate(
        "fundingBorrowing",
        "sourceName sourceType principal dueDate status",
      ),
    ]);

    return res.status(201).json({
      success: true,
      message: "Treasury transaction recorded successfully.",
      data: transaction,
    });
  } catch (error) {
    console.error("Treasury transaction creation failed:", error);
    if (error?.name === "ValidationError") {
      return res.status(400).json({
        success: false,
        message: Object.values(error.errors)
          .map((validationError) => validationError.message)
          .join(" "),
      });
    }
    return res.status(500).json({
      success: false,
      message: "Unable to record the treasury transaction.",
    });
  }
};

const attachExpenseReceipt = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(String(req.params.id || ""))) {
      return res.status(400).json({
        success: false,
        message: "Invalid transaction identifier.",
      });
    }
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Choose a receipt image to attach.",
      });
    }

    const transaction = await Transaction.findOne({
      _id: req.params.id,
      organization: req.user.organization,
      type: "expense",
    });
    if (!transaction) {
      return res.status(404).json({
        success: false,
        message: "Expense entry not found for your organization.",
      });
    }

    let receiptImageUrl;
    try {
      const relativeReceiptUrl = await saveReceipt(req.file);
      receiptImageUrl = getPublicReceiptUrl(req, relativeReceiptUrl);
    } catch (error) {
      console.error("Expense receipt storage failed:", error);
      return res.status(500).json({
        success: false,
        message: "Unable to store the expense receipt image.",
      });
    }

    transaction.receiptImageUrl = receiptImageUrl;
    await transaction.save();
    await Promise.all([
      transaction.populate("fee", "title amount status"),
      transaction.populate("fundingFee", "title amount status"),
      transaction.populate(
        "fundingBorrowing",
        "sourceName sourceType principal dueDate status",
      ),
      transaction.populate("reviewedBy", "name role"),
    ]);

    return res.json({
      success: true,
      message: "Receipt attached to the expense.",
      data: transaction,
    });
  } catch (error) {
    console.error("Expense receipt attachment failed:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to attach the expense receipt.",
    });
  }
};

const updateExpenseTransaction = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(String(req.params.id || ""))) {
      return res.status(400).json({
        success: false,
        message: "Invalid transaction identifier.",
      });
    }

    const fields = normalizeTransaction(req.body);
    if (!fields) {
      return res.status(400).json({
        success: false,
        message:
          "Provide a title, reference/OR number, category, amount, date, and a valid funding source.",
      });
    }

    const transaction = await Transaction.findOne({
      _id: req.params.id,
      organization: req.user.organization,
      type: "expense",
    });
    if (!transaction) {
      return res.status(404).json({
        success: false,
        message: "Expense entry not found for your organization.",
      });
    }
    if (transaction.status !== "Pending") {
      return res.status(409).json({
        success: false,
        message: `Only pending expenses can be edited. This expense is already ${transaction.status.toLowerCase()}.`,
      });
    }
    if (!req.file && !transaction.receiptImageUrl) {
      return res.status(400).json({
        success: false,
        message: "Attach the official receipt image for this expense.",
      });
    }

    const period = await getCurrentAcademicPeriod();
    let collectionFields = {};

    if (fields.fundingBorrowingId) {
      const borrowing = await FundBorrowing.findOne({
        _id: fields.fundingBorrowingId,
        organization: req.user.organization,
        status: { $in: ["Active", "Partially repaid", "Overdue"] },
      }).select("principal amountRepaid sourceName sourceType");
      if (!borrowing) {
        return res.status(404).json({
          success: false,
          message: "The selected active borrowing was not found.",
        });
      }

      const chargedTotals = await Transaction.aggregate([
        {
          $match: {
            organization: req.user.organization,
            fundingBorrowing: borrowing._id,
            ...getAcademicPeriodFilter(period),
            type: "expense",
            status: { $ne: "Rejected" },
            _id: { $ne: transaction._id },
          },
        },
        { $group: { _id: null, total: { $sum: "$amount" } } },
      ]);
      const availableAmount = Math.max(
        0,
        Number(borrowing.principal || 0) -
          Number(borrowing.amountRepaid || 0) -
          Number(chargedTotals[0]?.total || 0),
      );
      if (fields.amount > availableAmount) {
        return res.status(409).json({
          success: false,
          message: `Only ₱${availableAmount.toLocaleString("en-PH", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })} remains available from this borrowing.`,
        });
      }

      collectionFields = {
        fundingBorrowing: borrowing._id,
        fundingFee: null,
      };
    } else {
      const fundingFee = await Fee.findOne({
        _id: fields.fundingFeeId,
        org: req.user.organization,
        ...getAcademicPeriodFilter(period),
      }).select("title");
      if (!fundingFee) {
        return res.status(404).json({
          success: false,
          message: "The selected dues collection funding source was not found.",
        });
      }

      const [paymentTotals, expenseTotals, outstandingBorrowings] =
        await Promise.all([
          Payment.aggregate([
            {
              $match: {
                organization: req.user.organization,
                status: "VERIFIED",
                $or: [
                  { fee: fundingFee._id },
                  { "feeAllocations.fee": fundingFee._id },
                ],
              },
            },
            {
              $project: {
                allocations: {
                  $cond: [
                    {
                      $gt: [
                        { $size: { $ifNull: ["$feeAllocations", []] } },
                        0,
                      ],
                    },
                    "$feeAllocations",
                    [{ fee: "$fee", amount: "$claimedAmount" }],
                  ],
                },
              },
            },
            { $unwind: "$allocations" },
            { $match: { "allocations.fee": fundingFee._id } },
            {
              $group: {
                _id: null,
                total: { $sum: "$allocations.amount" },
              },
            },
          ]),
          Transaction.aggregate([
            {
              $match: {
                organization: req.user.organization,
                fundingFee: fundingFee._id,
                ...getAcademicPeriodFilter(period),
                type: "expense",
                status: { $ne: "Rejected" },
                _id: { $ne: transaction._id },
              },
            },
            { $group: { _id: null, total: { $sum: "$amount" } } },
          ]),
          getOutstandingBorrowingsForFee(
            req.user.organization,
            fundingFee._id,
          ),
        ]);
      const availableAmount = Math.max(
        0,
        Number(paymentTotals[0]?.total || 0) -
          Number(expenseTotals[0]?.total || 0) -
          Number(outstandingBorrowings || 0),
      );
      if (fields.amount > availableAmount) {
        return res.status(409).json({
          success: false,
          message: `Only ₱${availableAmount.toLocaleString("en-PH", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })} remains available from the selected dues collection.`,
        });
      }

      collectionFields = {
        fundingFee: fundingFee._id,
        fundingBorrowing: null,
      };
    }

    let receiptImageUrl = transaction.receiptImageUrl || "";
    if (req.file) {
      try {
        const relativeReceiptUrl = await saveReceipt(req.file);
        receiptImageUrl = getPublicReceiptUrl(req, relativeReceiptUrl);
      } catch (error) {
        console.error("Expense receipt storage failed:", error);
        return res.status(500).json({
          success: false,
          message: "Unable to store the expense receipt image.",
        });
      }
    }

    const { fundingFeeId, fundingBorrowingId, ...transactionFields } = fields;
    Object.assign(transaction, transactionFields, collectionFields);
    transaction.receiptImageUrl = receiptImageUrl;
    transaction.status = "Pending";
    transaction.reviewedAt = null;
    transaction.reviewedBy = null;
    transaction.reviewRemarks = "";
    await transaction.save();

    await Promise.all([
      transaction.populate("fee", "title amount status"),
      transaction.populate("fundingFee", "title amount status"),
      transaction.populate(
        "fundingBorrowing",
        "sourceName sourceType principal dueDate status",
      ),
      transaction.populate("reviewedBy", "name role"),
    ]);

    return res.json({
      success: true,
      message: "Expense updated. It is waiting for adviser approval.",
      data: transaction,
    });
  } catch (error) {
    console.error("Expense transaction update failed:", error);
    if (error?.name === "ValidationError") {
      return res.status(400).json({
        success: false,
        message: Object.values(error.errors)
          .map((validationError) => validationError.message)
          .join(" "),
      });
    }
    return res.status(500).json({
      success: false,
      message: "Unable to update the expense transaction.",
    });
  }
};

const reviewExpenseTransaction = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(String(req.params.id || ""))) {
      return res.status(400).json({
        success: false,
        message: "Invalid transaction identifier.",
      });
    }

    const decision = String(req.body?.decision || "")
      .trim()
      .toLowerCase();
    const reviewRemarks = String(req.body?.remarks || "").trim();
    if (!["approve", "reject"].includes(decision)) {
      return res.status(400).json({
        success: false,
        message: "Choose either approve or reject.",
      });
    }
    if (decision === "reject" && !reviewRemarks) {
      return res.status(400).json({
        success: false,
        message: "Provide a reason for rejecting this expense.",
      });
    }
    if (reviewRemarks.length > 500) {
      return res.status(400).json({
        success: false,
        message: "Review remarks must not exceed 500 characters.",
      });
    }

    const transaction = await Transaction.findOne({
      _id: req.params.id,
      organization: req.user.organization,
    });
    if (!transaction) {
      return res.status(404).json({
        success: false,
        message: "Expense transaction not found for your organization.",
      });
    }
    if (transaction.type !== "expense") {
      return res.status(400).json({
        success: false,
        message: "Only expense transactions require approval or rejection.",
      });
    }
    if (transaction.status !== "Pending") {
      return res.status(409).json({
        success: false,
        message: `This expense was already ${transaction.status.toLowerCase()}.`,
      });
    }

    transaction.status = decision === "approve" ? "Approved" : "Rejected";
    transaction.reviewRemarks = reviewRemarks;
    transaction.reviewedAt = new Date();
    transaction.reviewedBy = req.user._id;
    await transaction.save();
    await Promise.all([
      transaction.populate("fundingFee", "title amount status"),
      transaction.populate(
        "fundingBorrowing",
        "sourceName sourceType principal dueDate status",
      ),
      transaction.populate("reviewedBy", "name role"),
    ]);

    return res.json({
      success: true,
      message: `Expense ${transaction.status.toLowerCase()} successfully.`,
      data: transaction,
    });
  } catch (error) {
    console.error("Expense transaction review failed:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to review the expense transaction.",
    });
  }
};

module.exports = {
  normalizeTransaction,
  listTransactions,
  createTransaction,
  attachExpenseReceipt,
  updateExpenseTransaction,
  reviewExpenseTransaction,
};
