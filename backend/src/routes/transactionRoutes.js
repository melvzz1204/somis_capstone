const express = require("express");
const {
  listTransactions,
  createTransaction,
  attachExpenseReceipt,
  updateExpenseTransaction,
  reviewExpenseTransaction,
} = require("../controllers/transactionController");
const { protect, authorize } = require("../middleware/authMiddileware");
const {
  receiptUpload,
  validateReceiptSignature,
} = require("../middleware/receiptUpload");

const router = express.Router();

router.get(
  "/",
  protect,
  authorize("treasurer", "adviser"),
  listTransactions,
);
router.post(
  "/",
  protect,
  authorize("treasurer"),
  receiptUpload.single("receipt"),
  (req, res, next) => {
    if (String(req.body?.type || "").toLowerCase() !== "expense") return next();
    if (!req.file) return next();
    return validateReceiptSignature(req, res, next);
  },
  createTransaction,
);
router.patch(
  "/:id/receipt",
  protect,
  authorize("treasurer"),
  receiptUpload.single("receipt"),
  validateReceiptSignature,
  attachExpenseReceipt,
);
router.patch(
  "/:id/review",
  protect,
  authorize("adviser"),
  reviewExpenseTransaction,
);
router.patch(
  "/:id",
  protect,
  authorize("treasurer"),
  receiptUpload.single("receipt"),
  (req, res, next) => {
    if (!req.file) return next();
    return validateReceiptSignature(req, res, next);
  },
  updateExpenseTransaction,
);

module.exports = router;
