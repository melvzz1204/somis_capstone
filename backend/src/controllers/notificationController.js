const User = require("../models/User");
const Resolution = require("../models/Resolution");
const Fee = require("../models/Fee");
const OrganizationDocument = require("../models/OrganizationDocument");

const NOTIFICATION_KEYS = [
  "resolutions",
  "dues",
  "annualReport",
  "activityPlan",
];

const RESOLUTION_PENDING_STATUS = {
  org_admin: "Submitted",
  adviser: "Pending Adviser Review",
  dean: "Pending Dean Review",
  director: "Pending Director Review",
  admin: "Pending OVPSAS Approval",
};

const DOCUMENT_PENDING_STATUS = {
  org_admin: { "Activity Plan": "Pending President Review" },
  adviser: {
    "Annual Report": "Pending Adviser Review",
    "Activity Plan": "Pending Adviser Review",
  },
  dean: { "Activity Plan": "Pending Dean Review" },
  director: {
    "Annual Report": "Pending Director Review",
    "Activity Plan": "Pending Director Review",
  },
  admin: {
    "Annual Report": "Pending OVPSAS Review",
    "Activity Plan": "Pending OVPSAS Review",
  },
};

const DOCUMENT_SUBMITTER_ROLES = {
  "Annual Report": ["secretary", "org_admin", "treasurer"],
  "Activity Plan": ["secretary", "org_admin"],
};
const GLOBAL_REVIEWER_ROLES = ["admin", "director"];

const getOrganizationId = (user) =>
  user?.organization?._id || user?.organization || null;

const getSeenAt = (user, key, fallback) => {
  const value = user?.notificationSeenAt?.[key];
  return value instanceof Date ? value : value ? new Date(value) : fallback;
};

const persistMissingSeenAt = async (userId, seenAt) => {
  const update = {};
  Object.entries(seenAt).forEach(([key, value]) => {
    update[`notificationSeenAt.${key}`] = value;
  });
  if (Object.keys(update).length > 0) {
    await User.updateOne({ _id: userId }, { $set: update });
  }
};

const countResolutions = async (user, seenAt) => {
  const role = user.role;
  const organizationId = getOrganizationId(user);
  const query = { updatedAt: { $gt: seenAt } };

  if (!GLOBAL_REVIEWER_ROLES.includes(role)) {
    if (!organizationId) return 0;
    query.org = organizationId;
  }

  const pendingStatus = RESOLUTION_PENDING_STATUS[role];
  if (pendingStatus) {
    query.status = pendingStatus;
  } else if (role !== "secretary") {
    return 0;
  }

  return Resolution.countDocuments(query);
};

const countDues = async (user, seenAt) => {
  const role = user.role;
  const organizationId = getOrganizationId(user);
  if (!organizationId) return 0;
  if (!["org_admin", "adviser", "treasurer"].includes(role)) return 0;

  const query = {
    org: organizationId,
    updatedAt: { $gt: seenAt },
  };
  if (role === "adviser") {
    query.approvalStatus = "pending_adviser";
  }
  return Fee.countDocuments(query);
};

const countOrganizationDocuments = async (user, documentType, seenAt) => {
  const role = user.role;
  const organizationId = getOrganizationId(user);
  const query = {
    documentType,
    updatedAt: { $gt: seenAt },
  };

  if (!GLOBAL_REVIEWER_ROLES.includes(role)) {
    if (!organizationId) return 0;
    query.org = organizationId;
  }

  const pendingStatus = DOCUMENT_PENDING_STATUS[role]?.[documentType];
  if (pendingStatus) {
    query.$or = [
      { status: pendingStatus },
      { createdBy: user._id, status: { $in: ["Approved", "Rejected"] } },
    ];
  } else if (
    (DOCUMENT_SUBMITTER_ROLES[documentType] || []).includes(role)
  ) {
    query.createdBy = user._id;
    // Drafts are private work in progress; they should not light a badge.
    query.status = { $ne: "Draft" };
  } else {
    return 0;
  }

  return OrganizationDocument.countDocuments(query);
};

const getNotificationCounts = async (req, res) => {
  try {
    const now = new Date();
    const seenAt = {};
    const missing = {};
    NOTIFICATION_KEYS.forEach((key) => {
      const stored = getSeenAt(req.user, key, null);
      seenAt[key] = stored || now;
      if (!stored) missing[key] = now;
    });
    if (Object.keys(missing).length > 0) {
      await persistMissingSeenAt(req.user._id, missing);
    }

    const [resolutions, dues, annualReport, activityPlan] = await Promise.all([
      countResolutions(req.user, seenAt.resolutions),
      countDues(req.user, seenAt.dues),
      countOrganizationDocuments(req.user, "Annual Report", seenAt.annualReport),
      countOrganizationDocuments(req.user, "Activity Plan", seenAt.activityPlan),
    ]);

    return res.json({
      success: true,
      data: { resolutions, dues, annualReport, activityPlan },
    });
  } catch (error) {
    console.error("Notification count retrieval failed:", error);
    return res.status(500).json({
      success: false,
      message: "Could not retrieve notification counts.",
    });
  }
};

const markNotificationsSeen = async (req, res) => {
  try {
    const requested = Array.isArray(req.body?.keys) ? req.body.keys : [];
    const keys = [...new Set(requested)].filter((key) =>
      NOTIFICATION_KEYS.includes(key),
    );
    if (keys.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Choose at least one notification tab.",
      });
    }

    const now = new Date();
    const update = {};
    keys.forEach((key) => {
      update[`notificationSeenAt.${key}`] = now;
    });
    await User.updateOne({ _id: req.user._id }, { $set: update });

    return res.json({
      success: true,
      data: { keys, seenAt: now },
    });
  } catch (error) {
    console.error("Notification mark-seen failed:", error);
    return res.status(500).json({
      success: false,
      message: "Could not update notification state.",
    });
  }
};

// Controllers that create or act on a record call this so the actor does not
// receive a notification for their own action.
const markNotificationSeen = async (userId, keys = []) => {
  if (!userId) return;
  const validKeys = keys.filter((key) => NOTIFICATION_KEYS.includes(key));
  if (validKeys.length === 0) return;
  const now = new Date();
  const update = {};
  validKeys.forEach((key) => {
    update[`notificationSeenAt.${key}`] = now;
  });
  await User.updateOne({ _id: userId }, { $set: update });
};

module.exports = {
  NOTIFICATION_KEYS,
  getNotificationCounts,
  markNotificationsSeen,
  markNotificationSeen,
};
