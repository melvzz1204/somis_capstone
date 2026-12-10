const express = require("express");
const router = express.Router();
const {
  createFee,
  createDirectFee,
  previewFeeTargets,
  getFees,
  getBorrowingSources,
  getClearanceFees,
  updateFee,
  updateFeeDueDate,
  reviewFee,
  archiveFee,
  restoreFee,
  closeFee,
} = require("../controllers/feeController");
const {
  listCollectibleFees,
} = require("../controllers/classCollectionController");
const { protect, authorize } = require("../middleware/authMiddileware");

// Route: /api/v1/fees
// The Organization President initiates and sets dues; the Faculty Adviser
// must approve a collection before it is finalized.
router
  .route("/")
  .post(protect, authorize("org_admin"), createFee)
  .get(protect, getFees);

router.get(
  "/target-preview",
  protect,
  authorize("org_admin"),
  previewFeeTargets,
);

// Direct/standalone collection created by the organization leader from a
// configured dues type. It still needs adviser approval.
router.post(
  "/direct",
  protect,
  authorize("org_admin"),
  createDirectFee,
);

// Active dues collections a secretary can borrow from when drafting a
// resolution. Aggregate amounts only, no per-member payment details.
router.get(
  "/borrowing-sources",
  protect,
  authorize("secretary", "org_admin"),
  getBorrowingSources,
);

// Approved parent dues a class treasurer may collect from classmates.
router.get(
  "/collectible",
  protect,
  authorize("treasurer"),
  listCollectibleFees,
);

router.get(
  "/clearance",
  protect,
  authorize("student", "org_admin", "secretary", "treasurer", "pio"),
  getClearanceFees,
);

router.route("/:id").patch(protect, authorize("org_admin"), updateFee);

// The president can adjust the deadline of a dues collection even after it
// has been approved or payments have started.
router.patch(
  "/:id/due-date",
  protect,
  authorize("org_admin"),
  updateFeeDueDate,
);

router.patch("/:id/review", protect, authorize("adviser"), reviewFee);

router.patch("/:id/archive", protect, authorize("org_admin"), archiveFee);
router.patch("/:id/restore", protect, authorize("org_admin"), restoreFee);
router.patch("/:id/close", protect, authorize("org_admin"), closeFee);

module.exports = router;
