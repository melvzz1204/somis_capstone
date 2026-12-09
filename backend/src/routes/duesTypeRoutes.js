const express = require("express");
const {
  listDuesTypes,
  createDuesType,
  updateDuesType,
  archiveDuesType,
  restoreDuesType,
  deleteDuesType,
} = require("../controllers/duesTypeController");
const { protect, authorize } = require("../middleware/authMiddileware");

const router = express.Router();

router
  .route("/")
  .get(protect, authorize("org_admin", "treasurer", "adviser"), listDuesTypes)
  .post(protect, authorize("org_admin"), createDuesType);

router
  .route("/:id")
  .patch(protect, authorize("org_admin"), updateDuesType)
  .delete(protect, authorize("org_admin"), deleteDuesType);

router.patch(
  "/:id/archive",
  protect,
  authorize("org_admin"),
  archiveDuesType,
);
router.patch(
  "/:id/restore",
  protect,
  authorize("org_admin"),
  restoreDuesType,
);

module.exports = router;
