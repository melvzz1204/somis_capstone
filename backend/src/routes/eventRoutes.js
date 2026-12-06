const express = require("express");
const {
  getEvents,
  createEvent,
  deleteEvent,
  configureAttendanceSchedule,
  configureAttendanceFine,
  finalizeEventAttendanceFines,
  generateAttendanceQr,
  getCreatedAttendanceQrs,
  revokeAttendanceQr,
  scanAttendanceQr,
  markManualAttendance,
  getMyAttendance,
  getMyAttendanceFines,
  listOrganizationAttendanceFines,
  waiveAttendanceFine,
  unwaiveAttendanceFine,
  getEventAttendance,
  joinEvent,
} = require("../controllers/eventController");
const { protect, authorize } = require("../middleware/authMiddileware");

const router = express.Router();

router
  .route("/")
  .get(protect, getEvents)
  .post(protect, authorize("secretary"), createEvent);

router.delete("/:id", protect, authorize("secretary"), deleteEvent);

router.post(
  "/attendance/scan",
  protect,
  authorize("student", "org_admin", "secretary", "treasurer", "pio"),
  scanAttendanceQr,
);
router.get(
  "/attendance/mine",
  protect,
  authorize("student", "org_admin", "secretary", "treasurer", "pio"),
  getMyAttendance,
);
router.get(
  "/attendance/fines/mine",
  protect,
  authorize("student", "org_admin", "secretary", "treasurer", "pio"),
  getMyAttendanceFines,
);
router.get(
  "/attendance/fines",
  protect,
  authorize("treasurer", "secretary"),
  listOrganizationAttendanceFines,
);
router.patch(
  "/attendance/fines/:id/waive",
  protect,
  authorize("secretary"),
  waiveAttendanceFine,
);
router.patch(
  "/attendance/fines/:id/unwaive",
  protect,
  authorize("secretary"),
  unwaiveAttendanceFine,
);
router.post(
  "/:id/join",
  protect,
  authorize("student", "org_admin", "secretary", "treasurer", "pio"),
  joinEvent,
);
router.patch(
  "/:id/attendance/fine",
  protect,
  authorize("secretary"),
  configureAttendanceFine,
);
router.post(
  "/:id/attendance/finalize-fines",
  protect,
  authorize("secretary"),
  finalizeEventAttendanceFines,
);
router.patch(
  "/:id/attendance/schedule",
  protect,
  authorize("secretary"),
  configureAttendanceSchedule,
);
router.get(
  "/:id/attendance/qr",
  protect,
  authorize("secretary"),
  getCreatedAttendanceQrs,
);
router.post(
  "/:id/attendance/qr",
  protect,
  authorize("secretary"),
  generateAttendanceQr,
);
router.delete(
  "/:id/attendance/qr",
  protect,
  authorize("secretary"),
  revokeAttendanceQr,
);
router.post(
  "/:id/attendance/manual",
  protect,
  authorize("secretary"),
  markManualAttendance,
);
router.get(
  "/:id/attendance",
  protect,
  authorize("secretary"),
  getEventAttendance,
);

module.exports = router;
