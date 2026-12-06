const express = require("express");
const {
  createPayment,
  createBulkPayment,
  recordCashPayment,
  recordBulkCashPayments,
  recordStudentBulkCashPayments,
  recordAttendanceFineCashPayments,
  createAttendanceFinePayment,
  verifyBatchPdf,
  getMyPayment,
  listMyPayments,
  listPaymentAudit,
  verifyPayment,
} = require("../controllers/paymentController");
const {
  recordClassPayment,
  listClassCollected,
  remitClassPayment,
} = require("../controllers/classCollectionController");
const { uploadReceipt } = require("../controllers/receiptController");
const { protect, authorize } = require("../middleware/authMiddileware");
const {
  receiptUpload,
  validateReceiptSignature,
} = require("../middleware/receiptUpload");

const {
  statementUpload,
  validatePdfSignature,
} = require("../middleware/statementUpload");

const router = express.Router();

// Officer accounts can also open the Member Portal when they are listed as
// regular members. Treat every member role consistently for the student-facing
// payment endpoints so officers can settle their own dues.
const MEMBER_PORTAL_ROLES = [
  "student",
  "org_admin",
  "secretary",
  "treasurer",
  "pio",
];

router.get("/audit", protect, authorize("treasurer"), listPaymentAudit);
router.post("/cash", protect, authorize("treasurer"), recordCashPayment);
router.post(
  "/cash/bulk",
  protect,
  authorize("treasurer"),
  recordBulkCashPayments,
);
router.post(
  "/cash/bulk-student",
  protect,
  authorize("treasurer"),
  recordStudentBulkCashPayments,
);
router.post(
  "/attendance-fines/cash",
  protect,
  authorize("treasurer"),
  recordAttendanceFineCashPayments,
);
router.post(
  "/attendance-fines",
  protect,
  authorize(...MEMBER_PORTAL_ROLES),
  createAttendanceFinePayment,
);
// Class collection flow: class treasurers record and remit classmate
// payments; the organization treasurer verifies them afterwards.
router.post(
  "/class-collect",
  protect,
  authorize("treasurer"),
  recordClassPayment,
);
router.get(
  "/class-collected",
  protect,
  authorize("treasurer"),
  listClassCollected,
);
router.patch("/:id/remit", protect, authorize("treasurer"), remitClassPayment);
router.patch("/:id/verify", protect, authorize("treasurer"), verifyPayment);
router.post(
  "/verify-batch-pdf",
  protect,
  authorize("treasurer"),
  statementUpload.single("statement"),
  validatePdfSignature,
  verifyBatchPdf,
);
router.get("/mine", protect, authorize(...MEMBER_PORTAL_ROLES), listMyPayments);
router.post(
  "/upload-receipt",
  protect,
  authorize(...MEMBER_PORTAL_ROLES),
  receiptUpload.single("receipt"),
  validateReceiptSignature,
  uploadReceipt,
);
router.post("/", protect, authorize(...MEMBER_PORTAL_ROLES), createPayment);
router.post(
  "/bulk",
  protect,
  authorize(...MEMBER_PORTAL_ROLES),
  createBulkPayment,
);
router.get(
  "/:paymentId",
  protect,
  authorize(...MEMBER_PORTAL_ROLES),
  getMyPayment,
);

module.exports = router;
