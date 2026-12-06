const express = require("express");
const {
  getMeetings,
  createMeeting,
  updateMeeting,
  deleteMeeting,
  getUnreadCount,
  markMeetingViewed,
  markAllMeetingsViewed,
  joinMeeting,
  leaveMeeting,
  getAttendance,
  saveAttendance,
  endMeeting,
} = require("../controllers/meetingController");
const { protect, authorize } = require("../middleware/authMiddileware");

const router = express.Router();

router
  .route("/")
  .get(protect, getMeetings)
  .post(protect, authorize("org_admin", "admin"), createMeeting);

// Notification endpoints (declared before "/:id" so "unread-count" is not
// mistaken for a meeting id).
router.get("/unread-count", protect, getUnreadCount);
router.patch("/view-all", protect, markAllMeetingsViewed);
router.patch("/:id/view", protect, markMeetingViewed);

// Self RSVP (any member who can see the meeting).
router.post("/:id/join", protect, joinMeeting);
router.delete("/:id/join", protect, leaveMeeting);

// Final attendance record (organization president / OVPSAS admin).
router
  .route("/:id/attendance")
  .get(protect, authorize("org_admin", "admin"), getAttendance)
  .put(protect, authorize("org_admin", "admin"), saveAttendance);

// End a meeting early so it moves to Past and stops accepting RSVPs.
router.patch(
  "/:id/end",
  protect,
  authorize("org_admin", "admin"),
  endMeeting,
);

router
  .route("/:id")
  .patch(protect, authorize("org_admin", "admin"), updateMeeting)
  .delete(protect, authorize("org_admin", "admin"), deleteMeeting);

module.exports = router;
