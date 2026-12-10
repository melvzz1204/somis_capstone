const EventAttendance = require("../models/EventAttendance");
const Fee = require("../models/Fee");
const Payment = require("../models/Payment");
const User = require("../models/User");
const { getMemberOrganizationIds } = require("./memberOrganizations");

// An approved dues collection targeting the student locks the academic
// details so the collection's target snapshot and reporting stay stable.
const hasApprovedDuesCollection = async (user) => {
  if (!user?._id || !user?.email || !user?.organization) return false;
  const organizationIds = await getMemberOrganizationIds(user.organization);
  if (!organizationIds.length) return false;

  const email = String(user.email).toLowerCase().trim();
  const approvedFee = await Fee.exists({
    org: { $in: organizationIds },
    approvalStatus: "approved",
    $or: [
      { "targetMembers.student": user._id },
      { "targetMembers.email": email },
    ],
  });
  return Boolean(approvedFee);
};

// Returns the individual reasons the academic details are locked.
const getAcademicActivity = async (userId) => {
  if (!userId) {
    return {
      attendance: false,
      payment: false,
      approvedDues: false,
      hasActivity: false,
    };
  }

  const user = await User.findById(userId)
    .select("_id email organization")
    .lean();
  const [attendanceCount, paymentCount, approvedDues] = await Promise.all([
    EventAttendance.countDocuments({ student: userId }),
    Payment.countDocuments({ student: userId, status: "VERIFIED" }),
    hasApprovedDuesCollection(user),
  ]);

  return {
    attendance: attendanceCount > 0,
    payment: paymentCount > 0,
    approvedDues,
    hasActivity: attendanceCount > 0 || paymentCount > 0 || approvedDues,
  };
};

// A student's academic details (section / year level / program) are locked once
// they have attendance, verified dues activity, or an approved dues collection
// targeting them, so historical records and dues targeting stay consistent. An
// adviser can temporarily unlock editing.
const hasAcademicActivity = async (userId) =>
  (await getAcademicActivity(userId)).hasActivity;

// Shapes a StudentProfile for the client, adding derived lock metadata without
// persisting it.
const buildStudentProfilePayload = async (profile) => {
  if (!profile) return null;
  const payload =
    typeof profile.toObject === "function"
      ? profile.toObject()
      : { ...profile };
  const activity = await getAcademicActivity(profile.user);
  payload.hasAcademicActivity = activity.hasActivity;
  payload.academicEditLocked =
    activity.hasActivity && !profile.academicEditUnlocked;
  payload.academicLockReason = activity.approvedDues
    ? "dues_collection"
    : activity.hasActivity
      ? "activity"
      : "";
  return payload;
};

module.exports = {
  getAcademicActivity,
  hasAcademicActivity,
  buildStudentProfilePayload,
};
