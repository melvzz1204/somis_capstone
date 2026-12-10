const Fee = require("../models/Fee");
const Member = require("../models/MemberOrganization");
const Payment = require("../models/Payment");
const Transaction = require("../models/Transaction");
const FundBorrowing = require("../models/FundBorrowing");
const StudentProfile = require("../models/studentProfile");
const Resolution = require("../models/Resolution");
const DuesCollectionType = require("../models/DuesCollectionType");
const {
  getCurrentAcademicPeriod,
  getAcademicPeriodFilter,
  SEMESTERS,
} = require("../util/academicPeriod");
const {
  getMemberOrganizationIds,
  getOrganizationWithChildrenIds,
} = require("../util/memberOrganizations");
const User = require("../models/User");
const { getPaymentFeeAllocations } = require("../util/paymentAllocations");
const {
  getFeeBorrowingBreakdown,
  roundMoney,
} = require("../util/fundBorrowings");
const { markNotificationSeen } = require("./notificationController");
const { composeAudienceLabel } = require("../util/audienceLabel");

const markDuesSeen = (userId) =>
  markNotificationSeen(userId, ["dues"]).catch(() => {});

const TARGET_LEVELS = [
  "All",
  "1st Year",
  "2nd Year",
  "3rd Year",
  "4th Year",
  "5th Year+",
];

const normalizeEmail = (value) =>
  String(value || "")
    .trim()
    .toLowerCase();

// Roster rows are one per entry, but an officer can also have a leftover
// "Member" row with the same email. Keep one row per email, preferring the
// officer row, so dues targets match the unique head count.
const dedupeRosterByEmail = (members = []) => {
  const roleRank = (member) => (member.role === "Member" ? 1 : 0);
  const seen = new Set();
  const unique = [];
  [...members]
    .sort((left, right) => roleRank(left) - roleRank(right))
    .forEach((member) => {
      const key = normalizeEmail(member.email);
      if (key) {
        if (seen.has(key)) return;
        seen.add(key);
      }
      unique.push(member);
    });
  return unique;
};

const resolveTargetMembers = async (orgId, targetYearLevel) => {
  const scopedOrganizationIds = await getOrganizationWithChildrenIds(orgId);
  const rosterQuery = {
    organization: { $in: scopedOrganizationIds },
    role: { $nin: ["Faculty Adviser", "Department Dean"] },
    // Pending or rejected registrations are not billed yet.
    verificationStatus: { $nin: ["Pending", "Rejected"] },
  };
  if (targetYearLevel !== "All") rosterQuery.year = targetYearLevel;

  const rosterMembers = dedupeRosterByEmail(
    await Member.find(rosterQuery)
      .select("idNumber name email year program section role")
      .lean(),
  );
  const rosterEmails = rosterMembers.map((member) =>
    normalizeEmail(member.email),
  );
  const linkedUsers = await User.find({
    organization: { $in: scopedOrganizationIds },
    email: { $in: rosterEmails },
    status: "Active",
  })
    .select("email")
    .lean();
  const usersByEmail = new Map(
    linkedUsers.map((user) => [normalizeEmail(user.email), user]),
  );

  const targetMembers = rosterMembers
    .map((member) => ({
      member: member._id,
      student: usersByEmail.get(normalizeEmail(member.email))?._id || null,
      name: member.name,
      email: member.email,
      studentIdNumber: member.idNumber,
      yearLevel: member.year,
      program: member.program,
      section: member.section,
      role: member.role,
    }))
    .sort((left, right) => left.name.localeCompare(right.name));

  return {
    targetMembers,
    diagnostics: {
      rosterMemberCount: targetMembers.length,
      linkedAccountCount: targetMembers.filter((member) => member.student)
        .length,
      excludedRoleCount: await Member.countDocuments({
        organization: orgId,
        role: { $in: ["Faculty Adviser", "Department Dean"] },
        ...(targetYearLevel === "All" ? {} : { year: targetYearLevel }),
      }),
    },
  };
};

const ALL_PERIOD_ROLES = ["treasurer", "org_admin", "adviser"];

const programLabel = (value) => {
  const text = String(value || "").trim();
  if (!text) return "";
  const capitals = (text.match(/[A-Z0-9]/g) || []).join("");
  if (capitals.length >= 2) return capitals;
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length > 1) {
    const initials = words
      .map((word) => (word.match(/[A-Za-z0-9]/) || [""])[0])
      .join("")
      .toUpperCase();
    if (initials.length >= 2) return initials;
  }
  return (text.match(/[A-Za-z0-9]/g) || []).join("").toUpperCase();
};

const AUDIENCE_ALL_MEMBERS = "All org members";
const AUDIENCE_ORG_OFFICERS = "All Org Officers";
const AUDIENCE_YEAR_LABELS = [
  "1st Year",
  "2nd Year",
  "3rd Year",
  "4th Year",
  "5th Year+",
];

// Resolve a collection audience on top of the existing year-level roster
// resolver. Programs use their short label (BSIT, BSIS) and the officers
// option keeps only non-Member roster rows. The year level may also come from
// the audience label itself, which is how the resolution form stores it.
const resolveAudienceTargetMembers = async (
  orgId,
  { targetAudience = "", targetProgram = "", targetYearLevel = "All" } = {},
) => {
  const audience = String(targetAudience || "").trim();
  const normalized = audience.replace(/^all\s+/i, "").trim();
  const audienceYear = AUDIENCE_YEAR_LABELS.find(
    (label) => label.toLowerCase() === normalized.toLowerCase(),
  );
  const effectiveYear = targetYearLevel || audienceYear || "All";

  const result = await resolveTargetMembers(orgId, effectiveYear);
  if (!audience) return result;

  if (/^(org members only|org members|members)$/i.test(normalized)) {
    return result;
  }
  if (/^(org officers|officers)$/i.test(normalized)) {
    return {
      ...result,
      targetMembers: result.targetMembers.filter(
        (member) =>
          String(member.role || "").trim().toLowerCase() !== "member",
      ),
    };
  }
  if (audienceYear) {
    return {
      ...result,
      targetMembers: result.targetMembers.filter(
        (member) => String(member.yearLevel || "").trim() === audienceYear,
      ),
    };
  }

  // "BSIT 1st Year" stores the program and year separately, but an older label
  // may only carry the composed text. Prefer the explicit program column and
  // fall back to the first word of the label.
  const explicitProgram = String(targetProgram || "").trim();
  const program = (
    explicitProgram ||
    normalized.replace(/\s+(1st|2nd|3rd|4th|5th\+?)\s+year.*$/i, "").trim() ||
    normalized
  ).toUpperCase();
  return {
    ...result,
    targetMembers: result.targetMembers.filter(
      (member) => programLabel(member.program) === program,
    ),
  };
};

// Financial snapshot per dues collection for the treasurer ledger. Expenses
// charged to a collection and amounts lent out through internal borrowings
// reduce what is still available from that collection.
const addCollectionLedger = async (fees, period) => {
  if (!fees.length) return fees;
  const feeIds = fees.map((fee) => fee._id);
  const [expenseRows, borrowingRows] = await Promise.all([
    Transaction.aggregate([
      {
        $match: {
          fundingFee: { $in: feeIds },
          type: "expense",
          status: { $ne: "Rejected" },
          ...getAcademicPeriodFilter(period),
        },
      },
      { $group: { _id: "$fundingFee", total: { $sum: "$amount" } } },
    ]),
    FundBorrowing.aggregate([
      {
        $match: {
          sourceFee: { $in: feeIds },
          sourceType: "Dues",
          status: { $in: ["Active", "Partially repaid", "Overdue"] },
        },
      },
      {
        $group: {
          _id: "$sourceFee",
          total: {
            $sum: {
              $max: [
                0,
                {
                  $subtract: [
                    { $ifNull: ["$principal", 0] },
                    { $ifNull: ["$amountRepaid", 0] },
                  ],
                },
              ],
            },
          },
        },
      },
    ]),
  ]);
  const expensesByFee = new Map(
    expenseRows.map((row) => [String(row._id), Number(row.total || 0)]),
  );
  const borrowingsByFee = new Map(
    borrowingRows.map((row) => [String(row._id), Number(row.total || 0)]),
  );

  // Link each borrowing to the dues collection it was raised for. The fee and
  // the borrowing share the same adopted resolution, so no title matching is
  // needed. If several fees share a resolution, the first one owns the link.
  const resolutionToFee = new Map();
  fees.forEach((fee) => {
    const resolutionId = String(fee.resolution || "");
    if (resolutionId && !resolutionToFee.has(resolutionId)) {
      resolutionToFee.set(resolutionId, String(fee._id));
    }
  });
  const resolutionIds = [...resolutionToFee.keys()];
  const borrowedFundRows = resolutionIds.length
    ? await FundBorrowing.find({
        resolution: { $in: resolutionIds },
        ...getAcademicPeriodFilter(period),
      })
        .select("_id resolution principal amountRepaid status")
        .lean()
    : [];
  const borrowedIds = borrowedFundRows.map((row) => row._id);
  const borrowedExpenseRows = borrowedIds.length
    ? await Transaction.aggregate([
        {
          $match: {
            fundingBorrowing: { $in: borrowedIds },
            type: "expense",
            status: { $ne: "Rejected" },
            ...getAcademicPeriodFilter(period),
          },
        },
        {
          $group: {
            _id: "$fundingBorrowing",
            total: { $sum: "$amount" },
          },
        },
      ])
    : [];
  const chargedByBorrowing = new Map(
    borrowedExpenseRows.map((row) => [
      String(row._id),
      Number(row.total || 0),
    ]),
  );
  const borrowedByFee = new Map();
  borrowedFundRows.forEach((row) => {
    const feeId = resolutionToFee.get(String(row.resolution));
    if (!feeId) return;
    const principal = Number(row.principal || 0);
    const repaid = Number(row.amountRepaid || 0);
    const charged = Number(chargedByBorrowing.get(String(row._id)) || 0);
    const outstanding = Math.max(0, principal - repaid);
    const current = borrowedByFee.get(feeId) || {
      amount: 0,
      spent: 0,
      available: 0,
    };
    current.amount += principal;
    current.spent += charged;
    if (row.status !== "Pending receipt") {
      current.available += Math.max(0, outstanding - charged);
    }
    borrowedByFee.set(feeId, current);
  });

  return fees.map((fee) => {
    const postedExpenses = roundMoney(expensesByFee.get(String(fee._id)) || 0);
    const outstandingBorrowings = roundMoney(
      borrowingsByFee.get(String(fee._id)) || 0,
    );
    const borrowed = borrowedByFee.get(String(fee._id)) || {
      amount: 0,
      spent: 0,
      available: 0,
    };
    return {
      ...fee,
      postedExpenses,
      outstandingBorrowings,
      borrowedAmount: roundMoney(borrowed.amount),
      borrowedSpent: roundMoney(borrowed.spent),
      borrowedAvailable: roundMoney(borrowed.available),
      availableAmount: roundMoney(
        Number(fee.collectedAmount || 0) -
          postedExpenses -
          outstandingBorrowings,
      ),
    };
  });
};

// Only organization staff can request a cross-period dues list. Member views
// stay scoped to the active academic period.
const canBypassAcademicPeriod = ({ role, isMemberView, allPeriods }) =>
  !isMemberView &&
  String(allPeriods) === "true" &&
  ALL_PERIOD_ROLES.includes(role);

const getVerifiedPaymentAmount = (payment) =>
  payment?.status === "VERIFIED" ? Number(payment.claimedAmount || 0) : 0;

const addCollectionProgress = async (fees) => {
  if (!fees.length) return fees;
  const feeIds = fees.map((fee) => fee._id);
  const payments = await Payment.find({
    $or: [
      { fee: { $in: feeIds } },
      { "feeAllocations.fee": { $in: feeIds } },
    ],
    status: { $in: ["VERIFIED", "PENDING_MANUAL_REVIEW"] },
  })
    .select(
      "fee feeAllocations student member claimedAmount status paymentMethod verifiedAt createdAt",
    )
    .lean();
  const paymentsByFee = new Map();
  payments.forEach((payment) => {
    getPaymentFeeAllocations(payment).forEach((allocation) => {
      const key = String(allocation.fee);
      if (!paymentsByFee.has(key)) paymentsByFee.set(key, []);
      paymentsByFee.get(key).push({
        ...payment,
        fee: allocation.fee,
        claimedAmount: allocation.amount,
      });
    });
  });

  return fees.map((feeDocument) => {
    const fee = feeDocument.toObject ? feeDocument.toObject() : feeDocument;
    const feePayments = paymentsByFee.get(String(fee._id)) || [];
    const paymentsByTarget = new Map();
    feePayments.forEach((payment) => {
      if (payment.member) {
        paymentsByTarget.set(`member:${payment.member}`, payment);
      }
      if (payment.student) {
        paymentsByTarget.set(`student:${payment.student}`, payment);
      }
    });
    const verifiedPayments = feePayments.filter(
      (payment) => payment.status === "VERIFIED",
    );
    const collectedAmount = verifiedPayments.reduce(
      (total, payment) => total + Number(payment.claimedAmount || 0),
      0,
    );
    const targetMembers = (fee.targetMembers || []).map((member) => {
      const payment =
        (member.member &&
          paymentsByTarget.get(`member:${String(member.member)}`)) ||
        (member.student &&
          paymentsByTarget.get(`student:${String(member.student)}`));
      return {
        ...member,
        paymentStatus: payment?.status || "UNPAID",
        paymentMethod: payment?.paymentMethod || null,
        paidAt: payment?.verifiedAt || payment?.createdAt || null,
        paidAmount: getVerifiedPaymentAmount(payment),
      };
    });
    const targetMemberCount = fee.targetMemberCount || targetMembers.length;
    const expectedCollection =
      fee.expectedCollection || targetMemberCount * Number(fee.amount || 0);

    return {
      ...fee,
      targetMembers,
      targetMemberCount,
      expectedCollection,
      paidMemberCount: verifiedPayments.length,
      pendingMemberCount: feePayments.filter(
        (payment) => payment.status === "PENDING_MANUAL_REVIEW",
      ).length,
      unpaidMemberCount: Math.max(0, targetMemberCount - feePayments.length),
      collectedAmount,
      remainingAmount: Math.max(0, expectedCollection - collectedAmount),
      collectionPercentage:
        expectedCollection > 0
          ? Math.min(
              100,
              Math.round((collectedAmount / expectedCollection) * 100),
            )
          : 0,
    };
  });
};

/**
 * @desc    Create a new Fee Drive
 * @route   POST /api/fees
 * @access  Private (Organization President)
 */
const normalizeFeeFields = (body = {}) => {
  const normalizedTitle = String(body.title || "").trim();
  const numericAmount = Number(body.amount);
  const parsedDueDate = body.dueDate ? new Date(body.dueDate) : null;

  if (
    !normalizedTitle ||
    !Number.isFinite(numericAmount) ||
    numericAmount <= 0 ||
    !body.academicYear ||
    !body.semester ||
    !parsedDueDate ||
    Number.isNaN(parsedDueDate.getTime())
  ) {
    return null;
  }

  const targetYearLevel = String(body.targetYearLevel || "All").trim();
  if (!TARGET_LEVELS.includes(targetYearLevel)) return null;

  return {
    title: normalizedTitle,
    category: String(body.category || "general").trim(),
    amount: numericAmount,
    academicYear: body.academicYear,
    semester: body.semester,
    targetAudience: String(body.targetAudience || "").trim(),
    targetProgram: String(body.targetProgram || "").trim(),
    targetYearLevel,
    dueDate: parsedDueDate,
    description: String(body.description || "").trim(),
    requiresClearance:
      body.requiresClearance === true || body.requiresClearance === "true",
  };
};

const getDuesPlanFromResolution = (resolution) => {
  const proposal = resolution?.activityProposal || {};
  if (!proposal.requiresFeeCollection) return null;

  const title = String(proposal.duesCollectionTitle || "").trim();
  const category = String(proposal.duesCollectionCategory || "").trim();
  const amount = Number(proposal.duesCollectionAmount);

  if (!title || !category || !Number.isFinite(amount) || amount <= 0) {
    return null;
  }

  // Collection-only resolutions own the target year level. Activity
  // resolutions keep the existing fee-creation target picker.
  const isCollectionOnly = proposal.proposalType === "collection";
  const targetYearLevel = [
    "All",
    "1st Year",
    "2nd Year",
    "3rd Year",
    "4th Year",
    "5th Year+",
  ].includes(proposal.duesCollectionTargetYearLevel)
    ? proposal.duesCollectionTargetYearLevel
    : "All";

  return {
    title,
    category,
    amount,
    ...(isCollectionOnly ? { targetYearLevel } : {}),
  };
};

// The resolution audience is authoritative for a resolution-based collection.
// Collection-only resolutions target all members for the dues-specific year;
// activity resolutions carry the program/year chosen on the proposal.
const getDuesAudienceFromResolution = (resolution) => {
  const proposal = resolution?.activityProposal;
  if (!proposal) return null;

  const isCollectionOnly = proposal.proposalType === "collection";
  if (isCollectionOnly) {
    return {
      targetAudience: AUDIENCE_ALL_MEMBERS,
      targetProgram: "",
      targetYearLevel: TARGET_LEVELS.includes(
        proposal.duesCollectionTargetYearLevel,
      )
        ? proposal.duesCollectionTargetYearLevel
        : "All",
    };
  }

  const targetProgram = String(proposal.targetProgram || "").trim();
  const targetYearLevel = AUDIENCE_YEAR_LABELS.includes(
    String(proposal.targetYearLevel || "").trim(),
  )
    ? String(proposal.targetYearLevel).trim()
    : "All";
  const targetAudience =
    String(proposal.targetAudience || "").trim() ||
    composeAudienceLabel({
      program: targetProgram,
      year: targetYearLevel === "All" ? "" : targetYearLevel,
      section: proposal.targetSection,
    });

  return { targetAudience, targetProgram, targetYearLevel };
};

// Overlay the resolution audience on a collection request so the stored target
// always matches what the resolution authorized.
const withResolutionAudienceFields = (body = {}, resolution) => {
  const audience = getDuesAudienceFromResolution(resolution);
  return audience ? { ...body, ...audience } : body;
};

// The adopted resolution's dues plan is authoritative. Any client supplied
// title, category, or amount is replaced so the collection cannot drift from
// what the signatories approved.
const withDuesPlanFields = (body = {}, plan) =>
  plan
    ? {
        ...body,
        title: plan.title,
        category: plan.category,
        amount: plan.amount,
        ...(plan.targetYearLevel
          ? { targetYearLevel: plan.targetYearLevel }
          : {}),
      }
    : body;

// Academic periods are controlled by OVPSAS. New collections always use the
// active period, while edits keep the period the collection was created with.
const withAcademicPeriodFields = (body = {}, period) => ({
  ...body,
  academicYear: period?.academicYear || body.academicYear,
  semester: period?.semester || body.semester,
});

const archiveExpiredFees = async (orgId) => {
  const now = new Date();
  await Fee.updateMany(
    { org: orgId, status: "active", dueDate: { $lte: now } },
    { $set: { status: "archived" } },
  );
};

/**
 * @desc    Preview all roster members except advisers and deans
 * @route   GET /api/v1/fees/target-preview
 * @access  Private (Organization President)
 */
const previewFeeTargets = async (req, res) => {
  try {
    const targetYearLevel = String(req.query.targetYearLevel || "All").trim();
    const targetAudience = String(req.query.targetAudience || "").trim();
    const targetProgram = String(req.query.targetProgram || "").trim();

    if (!TARGET_LEVELS.includes(targetYearLevel)) {
      return res.status(400).json({
        success: false,
        message: "Invalid target level.",
      });
    }

    const { targetMembers, diagnostics } =
      await resolveAudienceTargetMembers(req.user.organization, {
        targetAudience,
        targetProgram,
        targetYearLevel,
      });

    return res.status(200).json({
      success: true,
      data: {
        targetAudience,
        targetProgram,
        targetYearLevel,
        targetMemberCount: targetMembers.length,
        targetMembers,
        diagnostics,
      },
    });
  } catch (error) {
    console.error("Error previewing fee targets:", error);
    return res.status(500).json({
      success: false,
      message: "Server Error: Could not fetch collection targets.",
      error: error.message,
    });
  }
};

const createFee = async (req, res) => {
  try {
    const targetOrgId = req.user?.organization;

    if (!targetOrgId) {
      return res.status(400).json({
        success: false,
        message:
          "Organization ID is required. Could not associate fee with an organization.",
      });
    }

    // A fee drive must be authorized by an adopted resolution from this org.
    const resolutionId = req.body.resolutionId || req.body.resolution;
    if (!resolutionId) {
      return res.status(409).json({
        success: false,
        message: "A fee drive requires an adopted resolution from this organization.",
      });
    }

    let resolution = null;
    try {
      resolution = await Resolution.findOne({
        _id: resolutionId,
        org: targetOrgId,
      }).select(
        "status resolutionNumber adviserReview activityProposal.requiresFeeCollection activityProposal.duesCollectionTitle activityProposal.duesCollectionCategory activityProposal.duesCollectionAmount activityProposal.proposalType activityProposal.duesCollectionTargetYearLevel activityProposal.targetAudience activityProposal.targetProgram activityProposal.targetYearLevel activityProposal.targetSection",
      );
    } catch (_error) {
      resolution = null;
    }

    if (!resolution) {
      return res.status(404).json({
        success: false,
        message:
          "The selected resolution was not found for this organization.",
      });
    }

    if (resolution.status !== "Adopted") {
      return res.status(409).json({
        success: false,
        message: `Resolution ${
          resolution.resolutionNumber || ""
        } must be adopted before it can fund a fee drive (current status: ${
          resolution.status
        }).`.replace(/\s+/g, " ").trim(),
      });
    }

    // The associated resolution must carry an explicit adviser approval.
    if (resolution.adviserReview?.decision !== "Approved") {
      return res.status(409).json({
        success: false,
        message: `Resolution ${
          resolution.resolutionNumber || ""
        } must be approved by the faculty adviser before it can fund a fee drive.`.replace(
          /\s+/g,
          " ",
        ).trim(),
      });
    }

    const duesPlan = getDuesPlanFromResolution(resolution);
    if (!duesPlan) {
      return res.status(409).json({
        success: false,
        message:
          "The selected resolution has no complete dues collection plan. Update and re-adopt the resolution before creating this collection.",
      });
    }

    // The plan and the active OVPSAS period control the collection details,
    // not the request body.
    const activePeriod = await getCurrentAcademicPeriod();
    const feeFields = normalizeFeeFields(
      withAcademicPeriodFields(
        withResolutionAudienceFields(
          withDuesPlanFields(req.body, duesPlan),
          resolution,
        ),
        activePeriod,
      ),
    );

    if (!feeFields) {
      return res.status(400).json({
        success: false,
        message:
          "Provide a valid collection amount, academic details, and due date.",
      });
    }

    const { targetMembers } = await resolveAudienceTargetMembers(
      targetOrgId,
      {
        targetAudience: feeFields.targetAudience,
        targetProgram: feeFields.targetProgram,
        targetYearLevel: feeFields.targetYearLevel,
      },
    );
    if (targetMembers.length === 0) {
      return res.status(400).json({
        success: false,
        message: "No eligible roster members match the selected target group.",
      });
    }

    // Snapshot the eligible roster members so the collection target stays exact even
    // when the organization roster changes later. The president initiates the
    // collection; the adviser must approve it before it is finalized.
    const newFee = await Fee.create({
      org: targetOrgId,
      ...feeFields,
      resolution: resolution._id,
      targetMembers,
      targetMemberCount: targetMembers.length,
      expectedCollection: targetMembers.length * feeFields.amount,
      approvalStatus: "pending_adviser",
      createdBy: req.user._id,
      status: feeFields.dueDate <= new Date() ? "archived" : "active",
    });
    const [feeWithProgress] = await addCollectionProgress([newFee]);

    await markDuesSeen(req.user._id);
    res.status(201).json({
      success: true,
      message: `Collection created for ${targetMembers.length} member${targetMembers.length === 1 ? "" : "s"} and submitted for adviser approval.`,
      data: feeWithProgress,
    });
  } catch (error) {
    console.error("Error creating fee record:", error);
    res.status(500).json({
      success: false,
      message: "Server Error: Could not save fee record.",
      error: error.message,
    });
  }
};

const createDirectFee = async (req, res) => {
  try {
    const targetOrgId = req.user?.organization;
    if (!targetOrgId) {
      return res.status(400).json({
        success: false,
        message:
          "Organization ID is required. Could not associate fee with an organization.",
      });
    }

    const duesTypeId = req.body.duesTypeId || req.body.duesType;
    if (!duesTypeId) {
      return res.status(400).json({
        success: false,
        message: "Select a dues type before creating a direct collection.",
      });
    }

    const duesType = await DuesCollectionType.findOne({
      _id: duesTypeId,
      org: targetOrgId,
      status: "active",
    });
    if (!duesType) {
      return res.status(404).json({
        success: false,
        message: "The selected dues type was not found or is archived.",
      });
    }

    const activePeriod = await getCurrentAcademicPeriod();
    const targetAudience = String(
      req.body.targetAudience || duesType.defaultTargetAudience || "All org members",
    ).trim();
    const normalizedAudience = targetAudience
      .replace(/^all\s+/i, "")
      .trim();
    const isAllAudience = /^(org members|all members)$/i.test(
      normalizedAudience,
    );
    const isOfficerAudience = /^(org officers|officers)$/i.test(
      normalizedAudience,
    );
    const isYearAudience = AUDIENCE_YEAR_LABELS.includes(normalizedAudience);
    const targetProgram =
      String(req.body.targetProgram || "").trim() ||
      (!isAllAudience && !isOfficerAudience && !isYearAudience
        ? normalizedAudience
        : "");
    const feeFields = normalizeFeeFields(
      withAcademicPeriodFields(
        {
          title: req.body.title || duesType.name,
          category: req.body.category || duesType.category,
          amount:
            req.body.amount !== undefined
              ? req.body.amount
              : duesType.defaultAmount,
          targetAudience,
          targetProgram,
          targetYearLevel:
            req.body.targetYearLevel ||
            duesType.defaultTargetYearLevel ||
            "All",
          dueDate: req.body.dueDate,
          description:
            req.body.description !== undefined
              ? req.body.description
              : duesType.description,
          requiresClearance:
            req.body.requiresClearance !== undefined
              ? req.body.requiresClearance
              : duesType.defaultRequiresClearance,
        },
        activePeriod,
      ),
    );

    if (!feeFields) {
      return res.status(400).json({
        success: false,
        message:
          "Provide a valid collection amount, target year level, and due date.",
      });
    }

    if (feeFields.dueDate <= new Date()) {
      return res.status(400).json({
        success: false,
        message: "The due date must be in the future.",
      });
    }

    const existing = await Fee.findOne({
      org: targetOrgId,
      duesType: duesType._id,
      academicYear: activePeriod.academicYear,
      status: { $nin: ["archived", "closed"] },
      approvalStatus: { $ne: "rejected" },
    }).select("_id title status approvalStatus");
    if (existing) {
      return res.status(409).json({
        success: false,
        message:
          "A collection for this dues type already exists for the academic year. Edit or archive the existing collection instead.",
      });
    }

    const { targetMembers } = await resolveAudienceTargetMembers(
      targetOrgId,
      {
        targetAudience: feeFields.targetAudience,
        targetProgram: feeFields.targetProgram,
        targetYearLevel: feeFields.targetYearLevel,
      },
    );
    if (targetMembers.length === 0) {
      return res.status(400).json({
        success: false,
        message: "No eligible roster members match the selected target group.",
      });
    }

    const newFee = await Fee.create({
      org: targetOrgId,
      ...feeFields,
      source: "direct",
      duesType: duesType._id,
      resolution: null,
      targetMembers,
      targetMemberCount: targetMembers.length,
      expectedCollection: targetMembers.length * feeFields.amount,
      approvalStatus: "pending_adviser",
      createdBy: req.user._id,
      status: feeFields.dueDate <= new Date() ? "archived" : "active",
    });
    const [feeWithProgress] = await addCollectionProgress([newFee]);

    await markDuesSeen(req.user._id);
    return res.status(201).json({
      success: true,
      message: `Direct collection created for ${targetMembers.length} member${
        targetMembers.length === 1 ? "" : "s"
      } and submitted for adviser approval.`,
      data: feeWithProgress,
    });
  } catch (error) {
    console.error("Error creating direct fee record:", error);
    return res.status(500).json({
      success: false,
      message: "Server Error: Could not save the direct collection.",
      error: error.message,
    });
  }
};

/**
 * @desc    Get fees ONLY for the authenticated or specified organization
 * @route   GET /api/fees
 */
const getFees = async (req, res) => {
  try {
    const orgId = req.user?.organization;

    if (!orgId) {
      return res.status(400).json({
        success: false,
        message: "Organization context required to retrieve fees.",
      });
    }

    // The Member Portal must only return dues that apply to the signed-in
    // member. Organization staff portals keep their broader collection view.
    const isMemberView =
      req.query.memberView === "true" || req.user.role === "student";
    // A class account is scoped to the class organization, but its members
    // also belong to the parent organization and must see the parent dues.
    const scopedOrganizationIds = isMemberView
      ? await getMemberOrganizationIds(orgId)
      : [orgId];

    await archiveExpiredFees(orgId);
    const query = { org: { $in: scopedOrganizationIds } };
    const activePeriod = await getCurrentAcademicPeriod();
    const requestedYear = String(req.query.academicYear || "").trim();
    const requestedSemester = String(req.query.semester || "").trim();
    const requestedPeriod =
      requestedYear && SEMESTERS.includes(requestedSemester)
        ? { academicYear: requestedYear, semester: requestedSemester }
        : null;
    const includeAllPeriods = canBypassAcademicPeriod({
      role: req.user.role,
      isMemberView,
      allPeriods: req.query.allPeriods,
    });

    if (requestedPeriod) {
      Object.assign(query, getAcademicPeriodFilter(requestedPeriod));
    } else if (
      !includeAllPeriods &&
      (isMemberView || ALL_PERIOD_ROLES.includes(req.user.role))
    ) {
      Object.assign(query, getAcademicPeriodFilter(activePeriod));
    }

    if (
      !isMemberView &&
      (req.user.role === "treasurer" ||
        req.user.role === "org_admin" ||
        req.user.role === "adviser") &&
      req.query.includeArchived !== "true"
    ) {
      query.treasurerArchived = { $ne: true };
    }

    // Organization staff can filter by adviser approval state.
    if (
      !isMemberView &&
      ["org_admin", "adviser", "treasurer"].includes(req.user.role) &&
      req.query.approvalStatus
    ) {
      query.approvalStatus = String(req.query.approvalStatus);
    }

    if (isMemberView) {
      const studentProfile = await StudentProfile.findOne({
        user: req.user._id,
      }).select("yearLevel");

      query.status = { $in: ["active", "archived", "closed"] };
      // Members only see finalized (adviser-approved) collections.
      // `{ $in: ["approved", null] }` keeps legacy fees (no approval field)
      // visible while new collections require explicit adviser approval.
      // Members can no longer hide fees via a personal archive.
      query.approvalStatus = { $in: ["approved", null] };
      const memberEmail = normalizeEmail(req.user.email);
      query.$or = [
        { "targetMembers.student": req.user._id },
        ...(memberEmail ? [{ "targetMembers.email": memberEmail }] : []),
        {
          targetMembers: { $size: 0 },
          targetYearLevel: {
            $in: ["All", studentProfile?.yearLevel].filter(Boolean),
          },
        },
      ];
    }

    const feeQuery = Fee.find(query).sort({ dueDate: 1, createdAt: -1 });
    if (isMemberView) {
      // A class member may be paying a parent-organization collection, so the
      // payment dialog needs the parent's e-wallet channels, not the class's.
      feeQuery
        .select("-targetMembers")
        .populate(
          "org",
          "name acronym gcashNumber paymayaNumber gcashQrImage",
        );
    }
    if (!isMemberView) {
      feeQuery
        .populate("adviserReview.reviewedBy", "name email")
        .populate("duesType", "name category");
    }
    const fees = await feeQuery;
    const isStaffView =
      !isMemberView &&
      ["treasurer", "org_admin", "adviser"].includes(req.user.role);
    let data = isStaffView ? await addCollectionProgress(fees) : fees;
    if (isStaffView) {
      data = await addCollectionLedger(data, activePeriod);
    }

    res.status(200).json({
      success: true,
      count: data.length,
      data,
    });
  } catch (error) {
    console.error("Error fetching fees:", error);
    res.status(500).json({
      success: false,
      message: "Server Error: Could not fetch fee records.",
      error: error.message,
    });
  }
};

/**
 * Returns clearance fee definitions for the authenticated student, including
 * archived terms. Target rosters are reduced to an applicability flag so no
 * other student's information is exposed.
 */
const getClearanceFees = async (req, res) => {
  try {
    const orgId = req.user?.organization;
    if (!orgId) {
      return res.status(400).json({
        success: false,
        message: "Organization context required to retrieve clearance fees.",
      });
    }

    const studentProfile = await StudentProfile.findOne({
      user: req.user._id,
    })
      .select("studentIdNumber yearLevel")
      .lean();
    const studentEmail = normalizeEmail(req.user.email);
    const studentIdNumber = String(
      studentProfile?.studentIdNumber || "",
    ).trim();
    const scopedOrganizationIds = await getMemberOrganizationIds(orgId);
    // Clearance is annual, so every collection in the academic year counts,
    // not only the current semester.
    const currentPeriod = await getCurrentAcademicPeriod();
    const requestedYear = String(req.query.academicYear || "").trim();
    const clearanceYear =
      requestedYear && Number(requestedYear.slice(0, 4)) >= 2026
        ? requestedYear
        : currentPeriod.academicYear;
    const fees = await Fee.find({
      org: { $in: scopedOrganizationIds },
      approvalStatus: { $in: ["approved", null] },
      academicYear: clearanceYear,
      status: { $ne: "closed" },
    })
      .select(
        "title category amount academicYear semester status targetYearLevel targetMembers requiresClearance",
      )
      .sort({ createdAt: -1 })
      .lean();

    const data = fees.map((fee) => {
      const hasTargetSnapshot = fee.targetMembers.length > 0;
      const applicableToStudent = hasTargetSnapshot
        ? fee.targetMembers.some(
            (target) =>
              String(target.student || "") === String(req.user._id) ||
              normalizeEmail(target.email) === studentEmail ||
              (studentIdNumber &&
                String(target.studentIdNumber || "").trim() ===
                  studentIdNumber),
          )
        : ["All", studentProfile?.yearLevel]
            .filter(Boolean)
            .includes(fee.targetYearLevel);

      return {
        _id: fee._id,
        title: fee.title,
        category: fee.category,
        amount: fee.amount,
        academicYear: fee.academicYear,
        semester: fee.semester,
        status: fee.status,
        requiresClearance: Boolean(fee.requiresClearance),
        applicableToStudent,
      };
    });

    return res.status(200).json({
      success: true,
      count: data.length,
      data,
    });
  } catch (error) {
    console.error("Error fetching student clearance fees:", error);
    return res.status(500).json({
      success: false,
      message: "Server Error: Could not fetch clearance fee records.",
    });
  }
};

const updateFee = async (req, res) => {
  try {
    const fee = await Fee.findOne({
      _id: req.params.id,
      org: req.user.organization,
    });

    if (!fee) {
      return res
        .status(404)
        .json({ success: false, message: "Fee collection not found." });
    }

    if (fee.status !== "active") {
      return res.status(400).json({
        success: false,
        message: "Archived or closed fee collections cannot be edited.",
      });
    }
    if (fee.treasurerArchived) {
      return res.status(400).json({
        success: false,
        message: "Restore this dues collection before editing it.",
      });
    }

    // Keep an existing collection aligned with its adopted resolution plan.
    let duesPlan = null;
    let linkedResolution = null;
    const resolutionRef = fee.resolution?._id || fee.resolution;
    if (resolutionRef) {
      try {
        const resolution = await Resolution.findById(resolutionRef).select(
          "activityProposal.requiresFeeCollection activityProposal.duesCollectionTitle activityProposal.duesCollectionCategory activityProposal.duesCollectionAmount activityProposal.proposalType activityProposal.duesCollectionTargetYearLevel activityProposal.targetAudience activityProposal.targetProgram activityProposal.targetYearLevel activityProposal.targetSection",
        );
        linkedResolution = resolution;
        duesPlan = getDuesPlanFromResolution(resolution);
      } catch (_error) {
        duesPlan = null;
        linkedResolution = null;
      }
    }

    const feeFields = normalizeFeeFields(
      withAcademicPeriodFields(
        withResolutionAudienceFields(
          withDuesPlanFields(req.body, duesPlan),
          linkedResolution,
        ),
        fee,
      ),
    );
    if (!feeFields) {
      return res.status(400).json({
        success: false,
        message:
          "Provide a valid collection amount, academic details, and due date.",
      });
    }

    if (fee.approvalStatus === "approved") {
      return res.status(409).json({
        success: false,
        message:
          "An adviser-approved dues collection cannot be edited. Ask the adviser to reject it first if changes are needed.",
      });
    }

    const existingPayments = await Payment.countDocuments({
      fee: fee._id,
      status: "VERIFIED",
    });
    if (existingPayments > 0) {
      return res.status(409).json({
        success: false,
        message:
          "This fee collection cannot be edited because a student or member has already paid.",
      });
    }

    const targetChanged =
      feeFields.targetYearLevel !== fee.targetYearLevel ||
      feeFields.targetAudience !== fee.targetAudience ||
      feeFields.targetProgram !== fee.targetProgram;
    let targetMembers = fee.targetMembers;
    if (targetChanged || !targetMembers.length) {
      const resolvedTargets = await resolveAudienceTargetMembers(
        req.user.organization,
        {
          targetAudience: feeFields.targetAudience,
          targetProgram: feeFields.targetProgram,
          targetYearLevel: feeFields.targetYearLevel,
        },
      );
      targetMembers = resolvedTargets.targetMembers;
      if (targetMembers.length === 0) {
        return res.status(400).json({
          success: false,
          message:
            "No eligible roster members match the selected target group.",
        });
      }
    }

    Object.assign(fee, feeFields, {
      targetMembers,
      targetMemberCount: targetMembers.length,
      expectedCollection: targetMembers.length * feeFields.amount,
      // Editing re-submits the collection for adviser approval. A full edit
      // replaces any standalone due-date change request.
      approvalStatus: "pending_adviser",
      adviserReview: undefined,
      pendingDueDateChange: undefined,
      status: feeFields.dueDate <= new Date() ? "archived" : "active",
    });
    await fee.save();
    const [feeWithProgress] = await addCollectionProgress([fee]);

    await markDuesSeen(req.user._id);
    res.json({
      success: true,
      message: "Fee collection updated successfully.",
      data: feeWithProgress,
    });
  } catch (error) {
    console.error("Error updating fee record:", error);
    res.status(500).json({
      success: false,
      message: "Server Error: Could not update fee record.",
      error: error.message,
    });
  }
};

/**
 * @desc    Request a due-date change for a dues collection. The Organization
 *          President can request a new deadline even after approval or after
 *          students have paid, but the new date only takes effect once the
 *          Faculty Adviser approves it.
 * @route   PATCH /api/fees/:id/due-date
 * @access  Private (Organization President)
 */
const updateFeeDueDate = async (req, res) => {
  try {
    const fee = await Fee.findOne({
      _id: req.params.id,
      org: req.user.organization,
    });

    if (!fee) {
      return res
        .status(404)
        .json({ success: false, message: "Fee collection not found." });
    }

    if (fee.status === "closed") {
      return res.status(400).json({
        success: false,
        message: "Closed dues collections cannot be edited.",
      });
    }

    if (fee.treasurerArchived) {
      return res.status(400).json({
        success: false,
        message: "Restore this dues collection before editing its due date.",
      });
    }

    const parsedDueDate = req.body?.dueDate
      ? new Date(req.body.dueDate)
      : null;
    if (!parsedDueDate || Number.isNaN(parsedDueDate.getTime())) {
      return res.status(400).json({
        success: false,
        message: "Provide a valid due date.",
      });
    }

    const dateKey = (value) =>
      value ? new Date(value).toISOString().slice(0, 10) : "";
    if (dateKey(fee.dueDate) === dateKey(parsedDueDate)) {
      return res.status(400).json({
        success: false,
        message: "The due date is already set to that date.",
      });
    }
    // Mongoose exposes an empty object for this nested path even when no
    // request exists, so only a stored dueDate counts as a live request.
    const existingPendingChange = fee.pendingDueDateChange?.dueDate
      ? fee.pendingDueDateChange
      : null;
    if (
      existingPendingChange &&
      dateKey(existingPendingChange.dueDate) === dateKey(parsedDueDate)
    ) {
      return res.status(400).json({
        success: false,
        message: "That due date change is already awaiting adviser approval.",
      });
    }

    // Hold the change for adviser review. The current dueDate and collection
    // status stay as-is until the adviser approves the request. When the
    // president edits the request before the adviser acts, keep the original
    // approval status so rejecting it cannot demote an approved collection.
    // Clear any earlier review so a stale rejection badge does not linger
    // while the new request is pending.
    fee.adviserReview = undefined;
    fee.pendingDueDateChange = {
      dueDate: parsedDueDate,
      previousDueDate: fee.dueDate,
      previousApprovalStatus:
        existingPendingChange?.previousApprovalStatus || fee.approvalStatus,
      requestedAt: new Date(),
      requestedBy: req.user._id,
    };
    fee.approvalStatus = "pending_adviser";
    await fee.save();
    const [feeWithProgress] = await addCollectionProgress([fee]);

    await markDuesSeen(req.user._id);
    return res.json({
      success: true,
      message: "Due date change submitted for adviser approval.",
      data: feeWithProgress,
    });
  } catch (error) {
    console.error("Error updating fee due date:", error);
    return res.status(500).json({
      success: false,
      message: "Server Error: Could not update due date.",
      error: error.message,
    });
  }
};

const archiveFee = async (req, res) => {
  try {
    const fee = await Fee.findOne({
      _id: req.params.id,
      org: req.user.organization,
    });
    if (!fee) {
      return res.status(404).json({
        success: false,
        message: "Fee collection not found.",
      });
    }
    if (fee.status === "closed") {
      return res.status(409).json({
        success: false,
        message: "Closed dues collections cannot be archived again.",
      });
    }
    if (fee.treasurerArchived) {
      return res.status(409).json({
        success: false,
        message: "This fee collection is already archived.",
      });
    }

    fee.treasurerArchived = true;
    await fee.save();

    await markDuesSeen(req.user._id);
    return res.json({
      success: true,
      message: "Fee collection archived for the organization president.",
      data: fee,
    });
  } catch (error) {
    console.error("Error archiving fee record:", error);
    return res.status(500).json({
      success: false,
      message: "Server Error: Could not archive fee record.",
      error: error.message,
    });
  }
};

const restoreFee = async (req, res) => {
  const fee = await Fee.findOne({
    _id: req.params.id,
    org: req.user.organization,
    treasurerArchived: true,
  });
  if (!fee)
    return res
      .status(404)
      .json({ success: false, message: "Archived fee collection not found." });
  if (fee.status === "closed") {
    return res.status(409).json({
      success: false,
      message: "Closed dues collections cannot be restored.",
    });
  }
  fee.treasurerArchived = false;
  await fee.save();
  await markDuesSeen(req.user._id);
  return res.json({
    success: true,
    message: "Fee collection restored.",
    data: fee,
  });
};

const closeFee = async (req, res) => {
  try {
    const fee = await Fee.findOne({
      _id: req.params.id,
      org: req.user.organization,
    });
    if (!fee) {
      return res
        .status(404)
        .json({ success: false, message: "Fee collection not found." });
    }
    if (fee.status === "closed") {
      return res.status(409).json({
        success: false,
        message: "This dues collection is already closed.",
      });
    }

    fee.status = "closed";
    fee.treasurerArchived = true;
    fee.closedAt = new Date();
    fee.closedBy = req.user._id;
    await fee.save();

    await markDuesSeen(req.user._id);
    return res.json({
      success: true,
      message:
        "Dues collection closed. Payment records are kept for audit.",
      data: fee,
    });
  } catch (error) {
    console.error("Error closing fee record:", error);
    return res.status(500).json({
      success: false,
      message: "Server Error: Could not close fee record.",
      error: error.message,
    });
  }
};

// Applies an adviser decision to a fee. Due-date change requests are special:
// approving applies the requested date, while rejecting keeps the original
// approved collection and its original deadline intact.
const applyFeeReviewDecision = (fee, decision, remarks, reviewedBy, now = new Date()) => {
  // A persisted fee always exposes `pendingDueDateChange` as an object, even
  // when empty, so only a stored dueDate means the president requested a
  // change. Without this guard a normal approval clears the required dueDate
  // and fails validation.
  const pendingChange = fee.pendingDueDateChange?.dueDate
    ? fee.pendingDueDateChange
    : null;
  let message;
  if (pendingChange) {
    if (decision === "Approved") {
      fee.dueDateExtendedFrom = pendingChange.previousDueDate || fee.dueDate;
      fee.dueDate = pendingChange.dueDate;
      fee.status = pendingChange.dueDate <= now ? "archived" : "active";
      fee.approvalStatus = "approved";
      message = "Requested due date approved and applied.";
    } else {
      fee.approvalStatus =
        pendingChange.previousApprovalStatus === "approved"
          ? "approved"
          : "rejected";
      message = "Due date change rejected. The original due date was kept.";
    }
    fee.pendingDueDateChange = undefined;
  } else {
    fee.approvalStatus = decision === "Approved" ? "approved" : "rejected";
    // Clear any empty nested object left by Mongoose so it cannot be mistaken
    // for a pending request on a later save.
    fee.pendingDueDateChange = undefined;
    message =
      decision === "Approved"
        ? "Dues collection approved and finalized."
        : "Dues collection rejected by the faculty adviser.";
  }
  fee.adviserReview = {
    decision,
    remarks: String(remarks).trim(),
    reviewType: pendingChange ? "due_date_change" : "collection",
    previousDueDate: pendingChange?.previousDueDate || undefined,
    requestedDueDate: pendingChange?.dueDate || undefined,
    reviewedBy,
    reviewedAt: now,
  };
  return message;
};

// Adds currently eligible students to a fee's target roster when an adviser
// approves a deadline extension. Existing targets are kept so a student is
// never silently removed by a transient profile/status change. `resolve` is
// injectable for unit tests.
const refreshFeeTargetRoster = async (fee, resolve = resolveTargetMembers) => {
  const { targetMembers } = await resolve(fee.org, fee.targetYearLevel || "All");
  const existing = Array.isArray(fee.targetMembers) ? fee.targetMembers : [];
  const keyFor = (entry) =>
    normalizeEmail(entry.email) || String(entry.student || entry.member || "");
  const seen = new Set();
  const merged = [];
  // Fresh entries come first so their up-to-date student links win.
  [...targetMembers, ...existing].forEach((entry) => {
    const key = keyFor(entry);
    if (!key || seen.has(key)) return;
    seen.add(key);
    merged.push(entry);
  });
  fee.targetMembers = merged;
  fee.targetMemberCount = merged.length;
  // Keep the expected collection in step with the target list; adding members
  // without updating the expected total would leave the fee showing a stale
  // amount.
  const amount = Number(fee.amount);
  if (Number.isFinite(amount) && amount >= 0) {
    fee.expectedCollection =
      Math.round(merged.length * amount * 100) / 100;
  }
  return merged.length;
};

/**
 * @desc    Adviser approves or rejects a dues collection before it is finalized
 * @route   PATCH /api/fees/:id/review
 * @access  Private (Adviser)
 */
const reviewFee = async (req, res) => {
  const { decision, remarks = "" } = req.body;

  if (!["Approved", "Rejected"].includes(decision)) {
    return res.status(400).json({
      success: false,
      message: "A valid approval decision is required.",
    });
  }

  try {
    const fee = await Fee.findOne({
      _id: req.params.id,
      org: req.user.organization,
    });

    if (!fee) {
      return res
        .status(404)
        .json({ success: false, message: "Fee collection not found." });
    }

    if (fee.status === "closed") {
      return res.status(409).json({
        success: false,
        message: "Closed dues collections cannot be reviewed.",
      });
    }
    if (fee.treasurerArchived) {
      return res.status(409).json({
        success: false,
        message: "Archived dues collections cannot be reviewed.",
      });
    }

    if (fee.approvalStatus !== "pending_adviser") {
      return res.status(409).json({
        success: false,
        message: "This dues collection has already received a final decision.",
      });
    }

    // The associated resolution must itself carry adviser approval.
    if (fee.resolution) {
      const linkedResolution = await Resolution.findOne({
        _id: fee.resolution,
        org: fee.org,
      }).select("status adviserReview resolutionNumber");
      if (!linkedResolution || linkedResolution.status !== "Adopted") {
        return res.status(409).json({
          success: false,
          message:
            "The linked resolution must be adopted before the dues collection can be approved.",
        });
      }
      if (linkedResolution.adviserReview?.decision !== "Approved") {
        return res.status(409).json({
          success: false,
          message:
            "The linked resolution must be approved by the faculty adviser before the dues collection can be approved.",
        });
      }
    }

    // An approved deadline extension re-opens the collection, so refresh the
    // target roster to include students who joined since the fee was created.
    // Otherwise they would never see the extended date or be able to pay.
    const hasDueDateChange = Boolean(fee.pendingDueDateChange?.dueDate);
    const message = applyFeeReviewDecision(
      fee,
      decision,
      remarks,
      req.user._id,
    );
    if (hasDueDateChange && decision === "Approved") {
      await refreshFeeTargetRoster(fee);
    }
    await fee.save();
    const [feeWithProgress] = await addCollectionProgress([fee]);

    await markDuesSeen(req.user._id);
    return res.json({
      success: true,
      message,
      data: feeWithProgress,
    });
  } catch (error) {
    console.error("Error reviewing fee record:", error);
    return res.status(500).json({
      success: false,
      message: "Server Error: Could not review fee record.",
      error: error.message,
    });
  }
};

// A dues collection can be a borrowing source only while it is active,
// approved, not archived, and not past its due date. These pure helpers keep
// the eligibility rules and response shape testable without a database.
const isBorrowingSourceEligible = (fee, now = new Date()) => {
  if (!fee) return false;
  const status = String(fee.status || "").trim().toLowerCase();
  if (["archived", "closed"].includes(status)) return false;
  if (fee.treasurerArchived === true) return false;
  const approval = String(fee.approvalStatus || "").trim().toLowerCase();
  if (approval && approval !== "approved") return false;
  if (fee.dueDate && new Date(fee.dueDate).getTime() < now.getTime()) {
    return false;
  }
  return true;
};

const toBorrowingSourceSummary = (fee, breakdown = {}) => {
  const targetMemberCount = Number(
    fee.targetMemberCount || (fee.targetMembers || []).length || 0,
  );
  const amount = roundMoney(fee.amount);
  const expectedCollection = roundMoney(
    fee.expectedCollection || targetMemberCount * amount,
  );
  return {
    _id: fee._id,
    title: fee.title,
    amount,
    targetMemberCount,
    expectedCollection,
    collectedAmount: roundMoney(breakdown.verifiedAmount),
    availableForBorrowing: roundMoney(breakdown.availableAmount),
  };
};

/**
 * @desc    Active dues collections the secretary can borrow from
 * @route   GET /api/v1/fees/borrowing-sources
 * @access  Private (Secretary, Organization President)
 */
const getBorrowingSources = async (req, res) => {
  try {
    const period = await getCurrentAcademicPeriod();
    const now = new Date();
    const fees = await Fee.find({
      org: req.user.organization,
      ...getAcademicPeriodFilter(period),
      status: { $nin: ["archived", "closed"] },
      approvalStatus: { $in: ["approved", null] },
      treasurerArchived: { $ne: true },
      dueDate: { $gte: now },
    })
      .select(
        "org title amount targetMemberCount targetMembers expectedCollection status approvalStatus dueDate treasurerArchived academicYear semester",
      )
      .sort({ dueDate: 1, createdAt: -1 })
      .lean();

    const data = await Promise.all(
      fees
        .filter((fee) => isBorrowingSourceEligible(fee, now))
        .map(async (fee) => {
          const breakdown = await getFeeBorrowingBreakdown({
            organizationId: fee.org,
            feeId: fee._id,
          });
          return toBorrowingSourceSummary(fee, breakdown);
        }),
    );

    return res.json({ success: true, count: data.length, data });
  } catch (error) {
    console.error("Error fetching borrowing sources:", error);
    return res.status(500).json({
      success: false,
      message: "Could not retrieve borrowing sources.",
    });
  }
};

module.exports = {
  createFee,
  createDirectFee,
  previewFeeTargets,
  getFees,
  getBorrowingSources,
  isBorrowingSourceEligible,
  toBorrowingSourceSummary,
  getClearanceFees,
  updateFee,
  updateFeeDueDate,
  reviewFee,
  applyFeeReviewDecision,
  refreshFeeTargetRoster,
  resolveTargetMembers,
  resolveAudienceTargetMembers,
  dedupeRosterByEmail,
  getDuesPlanFromResolution,
  withDuesPlanFields,
  withAcademicPeriodFields,
  normalizeFeeFields,
  canBypassAcademicPeriod,
  getVerifiedPaymentAmount,
  archiveFee,
  restoreFee,
  closeFee,
};
