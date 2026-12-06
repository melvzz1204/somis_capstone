const express = require("express");
const {
  getNotificationCounts,
  markNotificationsSeen,
} = require("../controllers/notificationController");
const { protect } = require("../middleware/authMiddileware");

const router = express.Router();

router.get("/counts", protect, getNotificationCounts);
router.patch("/seen", protect, markNotificationsSeen);

module.exports = router;
