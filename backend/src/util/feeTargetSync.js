const Fee = require("../models/Fee");
const User = require("../models/User");
const { getMemberOrganizationIds } = require("./memberOrganizations");

// Advisers and deans are signatories, not dues-paying roster members.
const EXCLUDED_ROLES = ["Faculty Adviser", "Department Dean"];

const normalizeEmail = (value) => String(value || "").trim().toLowerCase();
const roundMoney = (value) => Math.round(Number(value || 0) * 100) / 100;

const isExcludedRole = (role) =>
  EXCLUDED_ROLES.includes(String(role || "").trim());

const memberYear = (member) =>
  String(member?.year || member?.yearLevel || "")
    .trim()
    .toLowerCase();

const feeMatchesMemberYear = (fee, member) => {
  const target = String(fee?.targetYearLevel || "All")
    .trim()
    .toLowerCase();
  return target === "all" || target === memberYear(member);
};

// Snapshot stored inside Fee.targetMembers. Mirrors resolveTargetMembers so a
// member added later looks identical to the original roster snapshot.
const buildTargetMemberSnapshot = (member, studentId = null) => ({
  member: member?._id || member?.member || null,
  student: studentId || member?.student || null,
  name: String(member?.name || member?.email || "").trim(),
  email: normalizeEmail(member?.email),
  studentIdNumber: String(
    member?.idNumber || member?.studentIdNumber || "",
  ).trim(),
  yearLevel: String(member?.year || member?.yearLevel || "").trim(),
  program: String(member?.program || "").trim(),
  section: String(member?.section || "").trim(),
  role: String(member?.role || "Member").trim() || "Member",
});

// Adds one member to a fee's target snapshot and refreshes the totals. Returns
// false when the member is already listed (dedupe by email).
const mergeMemberIntoFeeTargets = (fee, member, studentId = null) => {
  const email = normalizeEmail(member?.email);
  if (!email) return false;

  const targetMembers = Array.isArray(fee.targetMembers)
    ? fee.targetMembers
    : [];
  const alreadyListed = targetMembers.some(
    (entry) => normalizeEmail(entry?.email) === email,
  );
  if (alreadyListed) return false;

  const nextTargets = [
    ...targetMembers,
    buildTargetMemberSnapshot(member, studentId),
  ];
  fee.targetMembers = nextTargets;
  fee.targetMemberCount = nextTargets.length;
  fee.expectedCollection = roundMoney(
    nextTargets.length * Number(fee.amount || 0),
  );
  return true;
};

// Adds a newly created member to every active dues collection that applies to
// them. Class members also reach parent organization collections because parent
// dues include students registered under their section.
const addMemberToActiveFees = async (member, deps = {}) => {
  const FeeModel = deps.Fee || Fee;
  const UserModel = deps.User || User;
  const resolveOrganizationIds =
    deps.getMemberOrganizationIds || getMemberOrganizationIds;

  if (!member || isExcludedRole(member.role)) {
    return { updated: 0, feeIds: [] };
  }

  const email = normalizeEmail(member.email);
  if (!email || !member.organization) {
    return { updated: 0, feeIds: [] };
  }

  const organizationIds = await resolveOrganizationIds(member.organization);
  if (!organizationIds.length) {
    return { updated: 0, feeIds: [] };
  }

  const fees = await FeeModel.find({
    org: { $in: organizationIds },
    status: { $nin: ["archived", "closed"] },
    approvalStatus: { $in: ["approved", "pending_adviser", null] },
  });
  if (!fees.length) {
    return { updated: 0, feeIds: [] };
  }

  const linkedUser = await UserModel.findOne({
    organization: { $in: organizationIds },
    email,
    status: "Active",
  })
    .select("_id")
    .lean();

  const updatedFeeIds = [];
  for (const fee of fees) {
    if (!feeMatchesMemberYear(fee, member)) continue;
    if (!mergeMemberIntoFeeTargets(fee, member, linkedUser?._id || null)) {
      continue;
    }
    await fee.save();
    updatedFeeIds.push(fee._id);
  }

  return { updated: updatedFeeIds.length, feeIds: updatedFeeIds };
};

// Roster writes should never fail because dues syncing failed. Log and move on.
const addMemberToActiveFeesSafe = async (member, deps = {}) => {
  try {
    return await addMemberToActiveFees(member, deps);
  } catch (error) {
    console.error("Fee target sync after member change failed:", error);
    return { updated: 0, feeIds: [], error };
  }
};

// Removes a member from every open dues collection and refreshes the totals.
// Used when a roster row is deleted so the dues list does not keep a student
// that no longer belongs to the organization.
const removeMemberFromFeeTargets = async (member, deps = {}) => {
  const FeeModel = deps.Fee || Fee;
  const resolveOrganizationIds =
    deps.getMemberOrganizationIds || getMemberOrganizationIds;
  const isEmailOnly = typeof member === "string";
  const email = normalizeEmail(isEmailOnly ? member : member?.email);
  const organizationRef = isEmailOnly ? deps.organization : member?.organization;

  if (!email || !organizationRef) {
    return { updated: 0, feeIds: [] };
  }

  const organizationIds = await resolveOrganizationIds(organizationRef);
  if (!organizationIds.length) {
    return { updated: 0, feeIds: [] };
  }

  const fees = await FeeModel.find({
    org: { $in: organizationIds },
    status: { $nin: ["archived", "closed"] },
    "targetMembers.email": email,
  });
  if (!fees.length) {
    return { updated: 0, feeIds: [] };
  }

  const updatedFeeIds = [];
  for (const fee of fees) {
    const current = Array.isArray(fee.targetMembers) ? fee.targetMembers : [];
    const next = current.filter(
      (entry) => normalizeEmail(entry?.email) !== email,
    );
    if (next.length === current.length) continue;

    fee.targetMembers = next;
    fee.targetMemberCount = next.length;
    fee.expectedCollection = roundMoney(
      next.length * Number(fee.amount || 0),
    );
    await fee.save();
    updatedFeeIds.push(fee._id);
  }

  return { updated: updatedFeeIds.length, feeIds: updatedFeeIds };
};

// Roster writes should never fail because dues syncing failed. Log and move on.
const removeMemberFromFeeTargetsSafe = async (member, deps = {}) => {
  try {
    return await removeMemberFromFeeTargets(member, deps);
  } catch (error) {
    console.error("Fee target cleanup after member deletion failed:", error);
    return { updated: 0, feeIds: [], error };
  }
};

module.exports = {
  EXCLUDED_ROLES,
  normalizeEmail,
  roundMoney,
  isExcludedRole,
  memberYear,
  feeMatchesMemberYear,
  buildTargetMemberSnapshot,
  mergeMemberIntoFeeTargets,
  addMemberToActiveFees,
  addMemberToActiveFeesSafe,
  removeMemberFromFeeTargets,
  removeMemberFromFeeTargetsSafe,
};
