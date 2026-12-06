const express = require("express");
const {
  listBorrowings,
  confirmBorrowingReceipt,
  recordBorrowingRepayment,
  updateBorrowingRepayment,
} = require("../controllers/borrowingController");
const { protect, authorize } = require("../middleware/authMiddileware");

const router = express.Router();

router.get("/", protect, authorize("treasurer"), listBorrowings);
router.patch(
  "/:id/receive",
  protect,
  authorize("treasurer"),
  confirmBorrowingReceipt,
);
router.post(
  "/:id/repayments",
  protect,
  authorize("treasurer"),
  recordBorrowingRepayment,
);
router.patch(
  "/:id/repayments/:repaymentId",
  protect,
  authorize("treasurer"),
  updateBorrowingRepayment,
);

module.exports = router;
