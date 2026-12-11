const fs = require("fs");
const path = require("path");
const mongoose = require("mongoose");
const Resolution = require("../models/Resolution");
const Meeting = require("../models/Meeting");
const Member = require("../models/MemberOrganization");
const Organization = require("../models/OrganizationModels");
const Fee = require("../models/Fee");
const Payment = require("../models/Payment");
const { markNotificationSeen } = require("./notificationController");
const {
  getApprovedOrganizationPlan,
} = require("./organizationDocumentController");
const { getCurrentAcademicPeriod } = require("../util/academicPeriod");
const {
  parseJsonObject,
  resolvePlanLink,
  resolvePlanLinkFromMeeting,
} = require("../util/planLink");
const {
  normalizeOrganizationAcronym,
  getResolutionSeriesYear,
  formatResolutionNumber,
  extractResolutionSequence,
} = require("../util/resolutionNumber");
const { composeAudienceLabel } = require("../util/audienceLabel");

const markResolutionSeen = (userId) =>
  markNotificationSeen(userId, ["resolutions"]).catch(() => {});
const { createBorrowingsFromResolution } = require("../util/fundBorrowings");

// A6: the referenced meeting must have already occurred before its resolution
// can be created or submitted. Kept as a single constant so it can be relaxed.
const REQUIRE_MEETING_ALREADY_OCCURRED = true;

const formatMemberSignature = (member) => {
  if (!member) return "";
  if (member.surname && member.firstName) {
    const givenName = [member.firstName, member.middleInitial]
      .filter(Boolean)
      .join(" ");
    return [`${member.surname}, ${givenName}`, member.suffix]
      .filter(Boolean)
      .join(", ");
  }
  return member.name?.trim() || "";
};

const resolvePresidentSignature = async (user) => {
  const organizationId = user.organization;
  const normalizedEmail = String(user.email || "")
    .toLowerCase()
    .trim();

  let president = normalizedEmail
    ? await Member.findOne({
        organization: organizationId,
        email: normalizedEmail,
      }).select("name surname firstName middleInitial suffix role")
    : null;

  if (!president) {
    president = await Member.findOne({
      organization: organizationId,
      role: "President",
    }).select("name surname firstName middleInitial suffix role");
  }

  // A president must complete the structured name fields before signing. Other
  // legacy officer records may still contain a complete name in one field.
  if (
    president?.role === "President" &&
    !(president.surname && president.firstName)
  )
    return "";
  const memberSignature = formatMemberSignature(president);
  if (memberSignature) return memberSignature;
  if (user.name?.trim()) return user.name.trim();

  const organization =
    await Organization.findById(organizationId).select("president");
  return organization?.president?.trim() || "";
};

const resolveFacultySignature = async (user, memberRole) => {
  const organizationId = user.organization;
  const normalizedEmail = String(user.email || "")
    .toLowerCase()
    .trim();

  let member = normalizedEmail
    ? await Member.findOne({
        organization: organizationId,
        email: normalizedEmail,
        role: memberRole,
      }).select("name surname firstName middleInitial suffix")
    : null;

  if (!member) {
    member = await Member.findOne({
      organization: organizationId,
      role: memberRole,
    }).select("name surname firstName middleInitial suffix");
  }

  return formatMemberSignature(member) || user.name?.trim() || "";
};

const resolveAdviserSignature = (user) =>
  resolveFacultySignature(user, "Faculty Adviser");

const resolveDeanSignature = (user) =>
  resolveFacultySignature(user, "Department Dean");

const resolveGlobalSignature = async (user) => user.name?.trim() || "";

const resolveDirectorSignature = (user) => resolveGlobalSignature(user);

const resolveOvpsasSignature = (user) => resolveGlobalSignature(user);

const PROPOSAL_FIELDS = [
  "proposalTitle",
  "activityCategory",
  "activityCategoryOther",
  "projectObjectives",
  "projectDescription",
  "requestedStartDateTime",
  "requestedEndDateTime",
  "targetVenue",
  "targetVenueOther",
  "expectedAttendees",
  "targetAudience",
  "targetProgram",
  "targetYearLevel",
  "targetSection",
  "totalBudgetAllocation",
  "fundSources",
  "sourceOfFunds",
  "projectLeadPerson",
  "projectLeadContact",
  "duesCollectionTitle",
  "duesCollectionCategory",
  "duesCollectionCategoryLabel",
  "duesCollectionAmount",
  "duesSuggestedRate",
  "duesSuggestedTargetCount",
  "duesSuggestedBudget",
  "duesSuggestedOtherFunding",
  "duesManualOverride",
  "proposalType",
  "duesCollectionTargetYearLevel",
  "duesCollectionReason",
  "duesCollectionReasonOther",
];

const removeFiles = (attachments = []) => {
  attachments.forEach((attachment) => {
    if (!attachment?.filename) return;
    const filePath = path.join(
      process.cwd(),
      "uploads",
      "resolutions",
      attachment.filename,
    );
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  });
};

const uploadedAttachments = (files = []) =>
  files.map((file) => ({
    originalName: file.originalname,
    filename: file.filename,
    path: `/uploads/resolutions/${file.filename}`,
    mimetype: file.mimetype,
    size: file.size,
  }));

const parseJsonArray = (value) => {
  if (Array.isArray(value)) return value;
  if (value === undefined || value === null || value === "") return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch (_error) {
    // Fall back to newline-separated plain text for non-JSON submissions.
    return String(value)
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
  }
};

const parseRetainedAttachmentIds = (value) => {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.map(String) : null;
  } catch (_error) {
    return null;
  }
};

// A resubmission keeps the original number with an -REn suffix so the
// revision stays visibly related instead of looking like a new resolution.
const formatResubmissionNumber = (baseNumber, count) =>
  `${String(baseNumber || "").trim()}-RE${count}`;

const stripResubmissionSuffix = (value) =>
  String(value || "")
    .trim()
    .replace(/-RE\d+$/i, "");

const RESOLUTION_NUMBER_ATTEMPTS = 5;

// Builds the next ORG-RES-YYYY-NNN number for the organization and academic
// year. Each retry re-reads the highest issued sequence so parallel drafts
// cannot collide on the unique index.
const buildNextResolutionNumber = async (orgId, academicYear) => {
  const seriesYear = getResolutionSeriesYear(academicYear);
  const [organization, issued] = await Promise.all([
    Organization.findById(orgId).select("acronym name").lean(),
    Resolution.find({ org: orgId, seriesYear })
      .select("resolutionNumber")
      .lean(),
  ]);
  const highest = (issued || []).reduce(
    (max, item) =>
      Math.max(max, extractResolutionSequence(item.resolutionNumber)),
    0,
  );
  return {
    seriesYear,
    resolutionNumber: formatResolutionNumber({
      acronym: normalizeOrganizationAcronym(
        organization?.acronym || organization?.name,
      ),
      seriesYear,
      sequence: highest + 1,
    }),
  };
};

const roundMoney = (value) => Math.round(value * 100) / 100;

// Read-only preview of the next number, shown in the create form before the
// draft is saved. It does not reserve a sequence; create still assigns the
// authoritative number.
const getNextResolutionNumber = async (req, res) => {
  try {
    if (!req.user.organization) {
      return res.status(400).json({
        success: false,
        message: "Organization context is required.",
      });
    }

    const activePeriod = await getCurrentAcademicPeriod();
    const { seriesYear, resolutionNumber } =
      await buildNextResolutionNumber(
        req.user.organization,
        activePeriod.academicYear,
      );

    return res.json({
      success: true,
      data: { seriesYear, resolutionNumber },
    });
  } catch (error) {
    console.error("Error previewing resolution number:", error);
    return res.status(500).json({
      success: false,
      message: "Could not generate a resolution number.",
    });
  }
};

const FUND_SOURCE_BASES = ["Collected", "Expected", "Manual", "Borrowed"];
const FUND_SOURCE_TYPES = ["Dues", "Rate", "Manual", "Borrowed"];
const BORROWED_FROM_TYPES = ["Dues", "External"];

// Invalid or missing bases fall back to Manual so legacy rows and hand-typed
// amounts never claim to be collected money.
const normalizeFundSourceBasis = (value) => {
  const basis = String(value || "").trim().toLowerCase();
  return (
    FUND_SOURCE_BASES.find((item) => item.toLowerCase() === basis) ||
    "Manual"
  );
};

const normalizeFundSourceType = (value) => {
  const type = String(value || "").trim().toLowerCase();
  return (
    FUND_SOURCE_TYPES.find((item) => item.toLowerCase() === type) || "Manual"
  );
};

const toDetailNumber = (value) => {
  const number = Number(String(value ?? "").replace(/,/g, ""));
  return Number.isFinite(number) && number >= 0 ? roundMoney(number) : 0;
};

// Accepts the structured funding rows from the client (array or JSON string)
// and returns clean fund source objects. Blank rows are dropped and unusable
// amounts fall back to 0.
const normalizeFundSources = (value) => {
  let rows = value;
  if (typeof rows === "string") {
    try {
      rows = JSON.parse(rows);
    } catch (_error) {
      rows = [];
    }
  }
  if (!Array.isArray(rows)) return [];

  return rows
    .map((row) => {
      if (typeof row === "string") {
        return { name: row, amount: 0, basis: "Manual" };
      }
      return {
        name: row?.name,
        amount: row?.amount,
        basis: row?.basis,
        sourceType: row?.sourceType,
        studentCount: row?.studentCount,
        collectedAmount: row?.collectedAmount,
        expectedCollection: row?.expectedCollection,
        ratePerStudent: row?.ratePerStudent,
        linkedToDuesPlan: row?.linkedToDuesPlan,
        borrowedFromType: row?.borrowedFromType,
        borrowedFromFee: row?.borrowedFromFee,
        borrowedFromName: row?.borrowedFromName,
        borrowedFromContact: row?.borrowedFromContact,
        borrowedFromReference: row?.borrowedFromReference,
        repaymentDueDate: row?.repaymentDueDate,
        borrowingNotes: row?.borrowingNotes,
      };
    })
    .map((row) => ({
      ...row,
      name: String(row.name || "").trim(),
      rawAmount: row.amount,
      rawBasis: row.basis,
      rawType: row.sourceType,
      rawBorrowedFromType: row.borrowedFromType,
      rawBorrowedFromFee: row.borrowedFromFee,
      borrowedFromName: String(row.borrowedFromName || "").trim(),
      borrowedFromContact: String(row.borrowedFromContact || "").trim(),
      borrowedFromReference: String(row.borrowedFromReference || "").trim(),
      rawRepaymentDueDate: row.repaymentDueDate,
      borrowingNotes: String(row.borrowingNotes || "").trim(),
    }))
    .filter(
      (row) =>
        row.name || row.borrowedFromName || row.rawBorrowedFromFee,
    )
    .map((row) => {
      const amount = Number(String(row.rawAmount ?? "").replace(/,/g, ""));
      const sourceType = normalizeFundSourceType(row.rawType);
      const isBorrowed = sourceType === "Borrowed";
      const borrowedFromType = isBorrowed
        ? BORROWED_FROM_TYPES.find(
            (item) =>
              item.toLowerCase() ===
              String(row.rawBorrowedFromType || "").toLowerCase(),
          ) || (row.rawBorrowedFromFee ? "Dues" : "External")
        : null;
      const borrowedFromFee =
        isBorrowed &&
        borrowedFromType === "Dues" &&
        mongoose.Types.ObjectId.isValid(String(row.rawBorrowedFromFee || ""))
          ? row.rawBorrowedFromFee
          : null;
      const borrowedFromName = isBorrowed
        ? row.borrowedFromName ||
          (borrowedFromType === "Dues" ? "Dues collection" : "")
        : "";
      const repaymentDate = row.rawRepaymentDueDate
        ? new Date(row.rawRepaymentDueDate)
        : null;
      const normalized = {
        name:
          row.name ||
          (isBorrowed
            ? `Borrowed from ${borrowedFromName || "source"}`
            : ""),
        amount:
          Number.isFinite(amount) && amount >= 0 ? roundMoney(amount) : 0,
        basis: isBorrowed
          ? "Borrowed"
          : normalizeFundSourceBasis(row.rawBasis),
        sourceType,
        studentCount: toDetailNumber(row.studentCount),
        collectedAmount: toDetailNumber(row.collectedAmount),
        expectedCollection: toDetailNumber(row.expectedCollection),
        ratePerStudent: toDetailNumber(row.ratePerStudent),
      };
      if (
        row.linkedToDuesPlan === true ||
        row.linkedToDuesPlan === "true"
      ) {
        normalized.linkedToDuesPlan = true;
      }
      if (isBorrowed) {
        normalized.linkedToDuesPlan = false;
        normalized.borrowedFromType = borrowedFromType;
        normalized.borrowedFromFee = borrowedFromFee;
        normalized.borrowedFromName = borrowedFromName;
        normalized.borrowedFromContact = row.borrowedFromContact;
        normalized.borrowedFromReference = row.borrowedFromReference;
        normalized.repaymentDueDate =
          repaymentDate && !Number.isNaN(repaymentDate.getTime())
            ? repaymentDate
            : null;
        normalized.borrowingNotes = row.borrowingNotes;
      }
      return normalized;
    });
};

const buildActivityProposal = (raw = {}, attachments = []) => {
  const proposal = {};
  PROPOSAL_FIELDS.forEach((field) => {
    if (raw[field] !== undefined) proposal[field] = raw[field];
  });

  // Trim the three audience columns, then derive the readable label when a
  // client only sent the columns. An explicit targetAudience wins so records
  // saved by the old form keep their original wording.
  ["targetProgram", "targetYearLevel", "targetSection"].forEach((field) => {
    if (proposal[field] !== undefined) {
      proposal[field] = String(proposal[field] ?? "").trim();
    }
  });
  const hasAudienceColumns = [
    "targetProgram",
    "targetYearLevel",
    "targetSection",
  ].some((field) => String(proposal[field] ?? "").trim());
  if (hasAudienceColumns && !String(proposal.targetAudience ?? "").trim()) {
    proposal.targetAudience = composeAudienceLabel({
      program: proposal.targetProgram,
      year: proposal.targetYearLevel,
      section: proposal.targetSection,
    });
  }

  if (proposal.expectedAttendees !== undefined) {
    const count = Number(proposal.expectedAttendees);
    proposal.expectedAttendees = Number.isFinite(count)
      ? count
      : proposal.expectedAttendees;
  }
  if (proposal.totalBudgetAllocation !== undefined) {
    const budget = Number(proposal.totalBudgetAllocation);
    proposal.totalBudgetAllocation = Number.isFinite(budget)
      ? budget
      : proposal.totalBudgetAllocation;
  }
  [
    "duesSuggestedRate",
    "duesSuggestedTargetCount",
    "duesSuggestedBudget",
    "duesSuggestedOtherFunding",
  ].forEach((field) => {
    if (proposal[field] === undefined) return;
    const value = Number(proposal[field]);
    proposal[field] = Number.isFinite(value) ? value : 0;
  });
  if (proposal.duesManualOverride !== undefined) {
    proposal.duesManualOverride =
      proposal.duesManualOverride === true ||
      proposal.duesManualOverride === "true";
  }
  if (proposal.sourceOfFunds !== undefined) {
    // Multiple sources are stored one per line; drop blanks so the saved
    // string stays clean no matter how the secretary spaced the input.
    proposal.sourceOfFunds = String(proposal.sourceOfFunds || "")
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .join("\n");
  }

  // Structured funding breakdown is authoritative when present: names are
  // mirrored into `sourceOfFunds` and the total is the sum of the rows.
  const normalizedFundSources = normalizeFundSources(
    Object.prototype.hasOwnProperty.call(raw, "fundSources")
      ? raw.fundSources
      : undefined,
  );
  if (Object.prototype.hasOwnProperty.call(raw, "fundSources")) {
    // Never persist raw client rows that failed normalization.
    proposal.fundSources = normalizedFundSources;
  }
  if (normalizedFundSources.length > 0) {
    proposal.fundSources = normalizedFundSources;
    proposal.sourceOfFunds = normalizedFundSources
      .map((row) => row.name)
      .join("\n");
    proposal.totalBudgetAllocation = roundMoney(
      normalizedFundSources.reduce((sum, row) => sum + row.amount, 0),
    );
  } else if (proposal.sourceOfFunds !== undefined) {
    // Legacy payload: no per-source amounts yet. Split the names and keep the
    // stored total on the first row so editing an old resolution loses nothing.
    const names = proposal.sourceOfFunds
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    if (names.length > 0) {
      const legacyTotal = Number(proposal.totalBudgetAllocation);
      const safeTotal =
        Number.isFinite(legacyTotal) && legacyTotal >= 0
          ? roundMoney(legacyTotal)
          : 0;
      proposal.fundSources = names.map((name, index) => ({
        name: name.slice(0, 200),
        amount: index === 0 ? safeTotal : 0,
        basis: "Manual",
      }));
    }
  }
  if (proposal.activityCategoryOther !== undefined) {
    proposal.activityCategoryOther = String(
      proposal.activityCategoryOther || "",
    ).trim();
  }
  // Keep the free-text detail only when "Others" is the chosen category, so a
  // stale value never leaks into later edits.
  if (
    proposal.activityCategory !== undefined &&
    proposal.activityCategory !== "Others"
  ) {
    proposal.activityCategoryOther = "";
  }
  if (proposal.targetVenueOther !== undefined) {
    proposal.targetVenueOther = String(proposal.targetVenueOther || "").trim();
  }
  // Same cleanup for the venue detail when a fixed venue is chosen.
  if (proposal.targetVenue !== undefined && proposal.targetVenue !== "Others") {
    proposal.targetVenueOther = "";
  }
  proposal.requiresFeeCollection =
    raw.requiresFeeCollection === true || raw.requiresFeeCollection === "true";
  const proposalType = String(raw.proposalType || "activity")
    .trim()
    .toLowerCase();
  proposal.proposalType = proposalType === "collection" ? "collection" : "activity";
  const collectionTargetYear = String(
    raw.duesCollectionTargetYearLevel || "All",
  ).trim();
  proposal.duesCollectionTargetYearLevel = [
    "All",
    "1st Year",
    "2nd Year",
    "3rd Year",
    "4th Year",
    "5th Year+",
  ].includes(collectionTargetYear)
    ? collectionTargetYear
    : "All";
  // A collection-only resolution always needs its dues plan.
  if (proposal.proposalType === "collection") {
    proposal.requiresFeeCollection = true;
  }

  // The dues plan only exists when the activity needs a collection. Store the
  // approved title, category, and per-student amount so the dues creation step
  // can inherit them, and clear stale values when the checkbox is off.
  if (proposal.requiresFeeCollection) {
    proposal.duesCollectionTitle = String(
      proposal.duesCollectionTitle || "",
    )
      .trim()
      .slice(0, 150);
    proposal.duesCollectionCategory = String(
      proposal.duesCollectionCategory || "",
    )
      .trim()
      .slice(0, 100);
    proposal.duesCollectionCategoryLabel = String(
      proposal.duesCollectionCategoryLabel || "",
    )
      .trim()
      .slice(0, 150);
    const duesAmount = Number(
      String(proposal.duesCollectionAmount ?? "")
        .replace(/,/g, "")
        .trim(),
    );
    proposal.duesCollectionAmount =
      Number.isFinite(duesAmount) && duesAmount >= 0
        ? roundMoney(duesAmount)
        : 0;
  } else {
    proposal.duesCollectionTitle = "";
    proposal.duesCollectionCategory = "";
    proposal.duesCollectionCategoryLabel = "";
    proposal.duesCollectionAmount = 0;
  }

  // The reason only applies to a collection-only resolution, which holds no
  // activity. Switching back to an activity clears it.
  if (proposal.proposalType === "collection") {
    proposal.duesCollectionReason = String(
      proposal.duesCollectionReason || "",
    )
      .trim()
      .slice(0, 100);
    proposal.duesCollectionReasonOther = String(
      proposal.duesCollectionReasonOther || "",
    )
      .trim()
      .slice(0, 150);
  } else {
    proposal.duesCollectionReason = "";
    proposal.duesCollectionReasonOther = "";
  }

  proposal.attachments = attachments;
  return proposal;
};

// A resolution that asks for a dues collection must carry a complete plan so
// the dues creation step never has to guess the title, category, or amount.
const validateDuesPlan = (proposal) => {
  if (!proposal?.requiresFeeCollection) return "";
  if (!String(proposal.duesCollectionTitle || "").trim()) {
    return "Enter the dues collection title.";
  }
  if (!String(proposal.duesCollectionCategory || "").trim()) {
    return "Select a dues collection category.";
  }
  if (
    String(proposal.duesCollectionCategory || "").toLowerCase() === "others" &&
    !String(proposal.duesCollectionCategoryLabel || "").trim()
  ) {
    return "Specify the fee category when Others is selected.";
  }
  if (!(Number(proposal.duesCollectionAmount) > 0)) {
    return "Enter the dues collection amount per student.";
  }
  // A collection-only resolution has no activity, so it must say why the
  // organization still needs to collect.
  if (proposal.proposalType === "collection") {
    if (!String(proposal.duesCollectionReason || "").trim()) {
      return "Select a reason for the collection.";
    }
    if (
      String(proposal.duesCollectionReason).toLowerCase() === "others" &&
      !String(proposal.duesCollectionReasonOther || "").trim()
    ) {
      return "Specify the reason when Others is selected.";
    }
  }
  return "";
};

const sendValidationError = (res, error) =>
  res.status(400).json({
    success: false,
    message:
      Object.values(error.errors || {})[0]?.message ||
      "The resolution contains invalid information.",
  });

// Validates the meeting-first rule (A6): the meeting must exist, belong to the
// organization, and (by default) have already occurred.
const findUsableMeeting = async (meetingId, organizationId) => {
  if (!meetingId) {
    return {
      error: "A meeting must be selected before creating a resolution.",
      statusCode: 400,
    };
  }

  let meeting = null;
  try {
    meeting = await Meeting.findOne({
      _id: meetingId,
      organization: organizationId,
    });
  } catch (_error) {
    meeting = null;
  }

  if (!meeting) {
    return {
      error: "The selected meeting was not found for this organization.",
      statusCode: 404,
    };
  }

  if (
    REQUIRE_MEETING_ALREADY_OCCURRED &&
    !meeting.endedAt &&
    new Date(meeting.endDateTime).getTime() > Date.now()
  ) {
    return {
      error:
        "The referenced meeting must be held before its resolution can proceed.",
      statusCode: 400,
    };
  }

  return { meeting };
};

const REVIEW_RULES = {
  org_admin: {
    expectedStatus: "Submitted",
    nextStatus: "Pending Adviser Review",
    reviewField: "presidentReview",
    reviewerLabel: "organization president",
    nextReviewerLabel: "faculty adviser",
    resolveSignature: resolvePresidentSignature,
  },
  adviser: {
    expectedStatus: "Pending Adviser Review",
    nextStatus: "Pending Dean Review",
    reviewField: "adviserReview",
    reviewerLabel: "faculty adviser",
    nextReviewerLabel: "department dean",
    resolveSignature: resolveAdviserSignature,
  },
  dean: {
    expectedStatus: "Pending Dean Review",
    nextStatus: "Pending Director Review",
    reviewField: "deanReview",
    reviewerLabel: "department dean",
    nextReviewerLabel: "director",
    resolveSignature: resolveDeanSignature,
  },
  director: {
    expectedStatus: "Pending Director Review",
    nextStatus: "Pending OVPSAS Approval",
    reviewField: "directorReview",
    reviewerLabel: "director",
    nextReviewerLabel: "OVPSAS",
    resolveSignature: resolveDirectorSignature,
  },
  admin: {
    expectedStatus: "Pending OVPSAS Approval",
    nextStatus: "Adopted",
    reviewField: "ovpsasReview",
    reviewerLabel: "OVPSAS",
    nextReviewerLabel: "",
    resolveSignature: resolveOvpsasSignature,
  },
};

const createResolution = async (req, res) => {
  const newResolutionAttachments = uploadedAttachments(req.files?.attachments);
  const newProposalAttachments = uploadedAttachments(
    req.files?.proposalAttachments,
  );
  const cleanupAll = () =>
    removeFiles([...newResolutionAttachments, ...newProposalAttachments]);

  try {
    if (!req.user.organization) {
      cleanupAll();
      return res
        .status(400)
        .json({ success: false, message: "Organization context is required." });
    }

    const activePeriod = await getCurrentAcademicPeriod();
    const approvedPlan = await getApprovedOrganizationPlan(
      req.user.organization,
      activePeriod.academicYear,
    );
    if (!approvedPlan) {
      cleanupAll();
      return res.status(409).json({
        success: false,
        code: "ORGANIZATION_PLAN_REQUIRED",
        message: `The Organization Plan for AY ${activePeriod.academicYear} must be approved before creating resolutions.`,
      });
    }

    const { meeting, error, statusCode } = await findUsableMeeting(
      req.body.meeting,
      req.user.organization,
    );
    if (error) {
      cleanupAll();
      return res.status(statusCode).json({ success: false, message: error });
    }

    const activityProposal = buildActivityProposal(
      parseJsonObject(req.body.activityProposal),
      newProposalAttachments,
    );

    const duesPlanError = validateDuesPlan(activityProposal);
    if (duesPlanError) {
      cleanupAll();
      return res.status(400).json({ success: false, message: duesPlanError });
    }

    const planLink = resolvePlanLinkFromMeeting(
      meeting,
      approvedPlan,
      activePeriod.academicYear,
      req.body.plan,
    );
    if (planLink.error) {
      cleanupAll();
      return res.status(400).json({ success: false, message: planLink.error });
    }

    // Assign the number at draft creation so the secretary sees it right away.
    // Retry with a freshly computed sequence if a parallel draft wins the race.
    let resolution = null;
    for (
      let attempt = 0;
      attempt < RESOLUTION_NUMBER_ATTEMPTS && !resolution;
      attempt += 1
    ) {
      const { seriesYear, resolutionNumber } =
        await buildNextResolutionNumber(
          req.user.organization,
          activePeriod.academicYear,
        );
      try {
        resolution = await Resolution.create({
          org: req.user.organization,
          meeting: meeting._id,
          seriesYear,
          resolutionNumber,
          baseResolutionNumber: resolutionNumber,
          title: req.body.title,
          subject: req.body.subject,
          whereasClauses: parseJsonArray(req.body.whereasClauses),
          resolvedClauses: parseJsonArray(req.body.resolvedClauses),
          activityProposal,
          plan: planLink.data,
          attachments: newResolutionAttachments,
          createdBy: req.user._id,
          status: "Draft",
        });
      } catch (error) {
        if (
          error?.code === 11000 &&
          attempt < RESOLUTION_NUMBER_ATTEMPTS - 1
        ) {
          continue;
        }
        throw error;
      }
    }

    if (!resolution) {
      cleanupAll();
      return res.status(500).json({
        success: false,
        message: "Could not assign a resolution number. Please try again.",
      });
    }

    await markResolutionSeen(req.user._id);
    return res.status(201).json({
      success: true,
      message: "Resolution created successfully.",
      data: resolution,
    });
  } catch (error) {
    cleanupAll();
    if (error.name === "ValidationError" || error.name === "CastError") {
      return sendValidationError(res, error);
    }
    console.error("Error creating resolution:", error);
    return res
      .status(500)
      .json({ success: false, message: "Could not create resolution." });
  }
};

// Older resolutions stored only the source name and amount. When the basis is
// Collected or Expected, match the row to a fee in the same organization so
// reviewers can still expand the breakdown. This is read-only enrichment; it
// is not persisted until the resolution is saved again.
const enrichLegacyFundSources = async (resolutions) => {
  const list = resolutions.map((resolution) =>
    resolution?.toObject ? resolution.toObject() : resolution,
  );
  const orgIds = new Set();

  list.forEach((resolution) => {
    (resolution?.activityProposal?.fundSources || []).forEach((source) => {
      if (
        source &&
        source.name &&
        (source.basis === "Collected" || source.basis === "Expected") &&
        (!source.sourceType || source.sourceType === "Manual") &&
        !source.studentCount &&
        !source.collectedAmount &&
        !source.expectedCollection &&
        !source.ratePerStudent
      ) {
        orgIds.add(String(resolution.org?._id || resolution.org || ""));
      }
    });
  });
  orgIds.delete("");
  if (orgIds.size === 0) return list;

  const fees = await Fee.find({ org: { $in: [...orgIds] } }).lean();
  if (fees.length === 0) return list;

  const feeIds = fees.map((fee) => fee._id);
  const collectedRows = await Payment.aggregate([
    {
      $match: {
        status: "VERIFIED",
        $or: [
          { fee: { $in: feeIds } },
          { "feeAllocations.fee": { $in: feeIds } },
        ],
      },
    },
    {
      $project: {
        allocations: {
          $cond: [
            {
              $gt: [
                { $size: { $ifNull: ["$feeAllocations", []] } },
                0,
              ],
            },
            "$feeAllocations",
            [{ fee: "$fee", amount: "$claimedAmount" }],
          ],
        },
      },
    },
    { $unwind: "$allocations" },
    { $match: { "allocations.fee": { $in: feeIds } } },
    {
      $group: {
        _id: "$allocations.fee",
        total: { $sum: "$allocations.amount" },
      },
    },
  ]);
  const collectedByFee = new Map(
    collectedRows.map((row) => [String(row._id), Number(row.total) || 0]),
  );

  const feesByOrgTitle = new Map();
  fees.forEach((fee) => {
    const key = `${String(fee.org)}::${String(fee.title || "")
      .trim()
      .toLowerCase()}`;
    if (!feesByOrgTitle.has(key)) feesByOrgTitle.set(key, []);
    feesByOrgTitle.get(key).push(fee);
  });

  list.forEach((resolution) => {
    const orgId = String(resolution.org?._id || resolution.org || "");
    (resolution?.activityProposal?.fundSources || []).forEach((source) => {
      if (
        !source ||
        !source.name ||
        (source.basis !== "Collected" && source.basis !== "Expected") ||
        (source.sourceType && source.sourceType !== "Manual") ||
        source.studentCount ||
        source.collectedAmount ||
        source.expectedCollection ||
        source.ratePerStudent
      ) {
        return;
      }

      const candidates =
        feesByOrgTitle.get(
          `${orgId}::${String(source.name).trim().toLowerCase()}`,
        ) || [];
      const amount = Number(source.amount) || 0;
      const collectedOf = (fee) => collectedByFee.get(String(fee._id)) || 0;
      const expectedOf = (fee) => Number(fee.expectedCollection) || 0;
      const match = candidates.find((fee) => {
        const target =
          source.basis === "Collected" ? collectedOf(fee) : expectedOf(fee);
        return Math.abs(target - amount) < 0.01;
      });
      if (!match) return;

      source.sourceType = "Dues";
      source.studentCount = Number(match.targetMemberCount) || 0;
      source.collectedAmount = collectedOf(match);
      source.expectedCollection = expectedOf(match);
      source.ratePerStudent = Number(match.amount) || 0;
    });
  });

  return list;
};

const getResolutions = async (req, res) => {
  try {
    // OVPSAS administrators and directors oversee every organization, so they
    // are not tied to a single organization context the way officers and
    // earlier reviewers are.
    const isOvpsas = req.user.role === "admin";
    const isDirector = req.user.role === "director";
    const isGlobalReviewer = isOvpsas || isDirector;
    if (!isGlobalReviewer && !req.user.organization) {
      return res
        .status(400)
        .json({ success: false, message: "Organization context is required." });
    }

    const query = isGlobalReviewer ? {} : { org: req.user.organization };

    // Administrators can narrow the directory to a single college.
    const requestedCollege = req.query.college
      ? String(req.query.college).trim()
      : "";
    if (isOvpsas && requestedCollege) {
      const orgIds = await Organization.find({ college: requestedCollege })
        .select("_id")
        .lean();
      query.org = { $in: orgIds.map((organization) => organization._id) };
    }

    const requestedStatus = req.query.status
      ? String(req.query.status)
      : null;

    if (isOvpsas) {
      if (requestedStatus) query.status = requestedStatus;
    } else if (isDirector) {
      const directorStatuses = [
        "Pending Director Review",
        "Pending OVPSAS Approval",
        "Adopted",
        "Rejected",
      ];
      if (requestedStatus && directorStatuses.includes(requestedStatus)) {
        query.status = requestedStatus;
      } else if (!requestedStatus) {
        query.status = { $in: directorStatuses };
      } else {
        query.status = requestedStatus;
      }
    } else {
      const visibleStatusesByRole = {
        adviser: [
          "Pending Adviser Review",
          "Pending Dean Review",
          "Pending Director Review",
          "Pending OVPSAS Approval",
          "Adopted",
          "Rejected",
        ],
        dean: [
          "Pending Dean Review",
          "Pending Director Review",
          "Pending OVPSAS Approval",
          "Adopted",
          "Rejected",
        ],
      };
      const roleStatuses = visibleStatusesByRole[req.user.role];

      if (
        requestedStatus &&
        (!roleStatuses || roleStatuses.includes(requestedStatus))
      ) {
        query.status = requestedStatus;
      } else if (roleStatuses) {
        query.status = { $in: roleStatuses };
      }
    }

    const resolutions = await Resolution.find(query)
      .populate("org", "name acronym college")
      .populate("meeting", "title startDateTime venue audience")
      .populate("plan.document", "title status schoolYear")
      .populate("createdBy", "name email")
      .sort({ createdAt: -1 });

    const data = await enrichLegacyFundSources(resolutions);

    return res.json({
      success: true,
      count: data.length,
      data,
    });
  } catch (error) {
    console.error("Error retrieving resolutions:", error);
    return res
      .status(500)
      .json({ success: false, message: "Could not retrieve resolutions." });
  }
};

const getResolution = async (req, res) => {
  try {
    const isGlobalReviewer = ["admin", "director"].includes(req.user.role);
    const filter = isGlobalReviewer
      ? { _id: req.params.id }
      : { _id: req.params.id, org: req.user.organization };
    const resolution = await Resolution.findOne(filter)
      .populate("org", "name acronym college")
      .populate("meeting", "title startDateTime endDateTime venue audience")
      .populate("plan.document", "title status schoolYear")
      .populate("createdBy", "name email");

    if (!resolution) {
      return res
        .status(404)
        .json({ success: false, message: "Resolution not found." });
    }

    const [data] = await enrichLegacyFundSources([resolution]);
    return res.json({ success: true, data });
  } catch (error) {
    if (error.name === "CastError") {
      return res
        .status(404)
        .json({ success: false, message: "Resolution not found." });
    }
    console.error("Error retrieving resolution:", error);
    return res
      .status(500)
      .json({ success: false, message: "Could not retrieve resolution." });
  }
};

const updateResolution = async (req, res) => {
  const newResolutionAttachments = uploadedAttachments(req.files?.attachments);
  const newProposalAttachments = uploadedAttachments(
    req.files?.proposalAttachments,
  );
  const cleanupAll = () =>
    removeFiles([...newResolutionAttachments, ...newProposalAttachments]);

  try {
    const resolution = await Resolution.findOne({
      _id: req.params.id,
      org: req.user.organization,
    });

    if (!resolution) {
      cleanupAll();
      return res
        .status(404)
        .json({ success: false, message: "Resolution not found." });
    }

    if (!["Draft", "Submitted"].includes(resolution.status)) {
      cleanupAll();
      return res.status(409).json({
        success: false,
        message: "Only draft or submitted resolutions can be edited.",
      });
    }

    // Resolution-level attachments: retain or replace.
    const retainedIds = parseRetainedAttachmentIds(
      req.body.retainedAttachmentIds,
    );
    const retainedAttachments =
      retainedIds === null
        ? resolution.attachments
        : resolution.attachments.filter((attachment) =>
            retainedIds.includes(String(attachment._id)),
          );
    if (retainedAttachments.length + newResolutionAttachments.length > 5) {
      cleanupAll();
      return res.status(400).json({
        success: false,
        message: "A resolution can contain no more than 5 attachments.",
      });
    }
    const removedResolutionAttachments = resolution.attachments.filter(
      (attachment) =>
        !retainedAttachments.some(
          (retained) => String(retained._id) === String(attachment._id),
        ),
    );

    // Embedded proposal attachments: retain or replace.
    const retainedProposalIds = parseRetainedAttachmentIds(
      req.body.retainedProposalAttachmentIds,
    );
    const currentProposalAttachments =
      resolution.activityProposal?.attachments || [];
    const retainedProposalAttachments =
      retainedProposalIds === null
        ? currentProposalAttachments
        : currentProposalAttachments.filter((attachment) =>
            retainedProposalIds.includes(String(attachment._id)),
          );
    if (retainedProposalAttachments.length + newProposalAttachments.length > 5) {
      cleanupAll();
      return res.status(400).json({
        success: false,
        message: "An activity proposal can contain no more than 5 attachments.",
      });
    }
    const removedProposalAttachments = currentProposalAttachments.filter(
      (attachment) =>
        !retainedProposalAttachments.some(
          (retained) => String(retained._id) === String(attachment._id),
        ),
    );

    if (Object.prototype.hasOwnProperty.call(req.body, "title")) {
      resolution.title = req.body.title;
    }
    if (Object.prototype.hasOwnProperty.call(req.body, "subject")) {
      resolution.subject = req.body.subject;
    }
    if (Object.prototype.hasOwnProperty.call(req.body, "whereasClauses")) {
      resolution.whereasClauses = parseJsonArray(req.body.whereasClauses);
    }
    if (Object.prototype.hasOwnProperty.call(req.body, "resolvedClauses")) {
      resolution.resolvedClauses = parseJsonArray(req.body.resolvedClauses);
    }
    let effectiveMeeting = null;
    if (Object.prototype.hasOwnProperty.call(req.body, "meeting")) {
      const meetingResult = await findUsableMeeting(
        req.body.meeting,
        req.user.organization,
      );
      if (meetingResult.error) {
        cleanupAll();
        return res
          .status(meetingResult.statusCode)
          .json({ success: false, message: meetingResult.error });
      }
      effectiveMeeting = meetingResult.meeting;
      resolution.meeting = meetingResult.meeting._id;
    }

    if (Object.prototype.hasOwnProperty.call(req.body, "activityProposal")) {
      resolution.activityProposal = buildActivityProposal(
        parseJsonObject(req.body.activityProposal),
        [...retainedProposalAttachments, ...newProposalAttachments],
      );
    } else {
      resolution.activityProposal.attachments = [
        ...retainedProposalAttachments,
        ...newProposalAttachments,
      ];
    }

    const duesPlanError = validateDuesPlan(resolution.activityProposal);
    if (duesPlanError) {
      cleanupAll();
      return res.status(400).json({ success: false, message: duesPlanError });
    }

    if (
      effectiveMeeting ||
      Object.prototype.hasOwnProperty.call(req.body, "plan")
    ) {
      const activePeriod = await getCurrentAcademicPeriod();
      const approvedPlan = await getApprovedOrganizationPlan(
        req.user.organization,
        activePeriod.academicYear,
      );
      const meetingForPlan =
        effectiveMeeting ||
        (resolution.meeting
          ? await Meeting.findById(resolution.meeting)
          : null);
      const planLink = resolvePlanLinkFromMeeting(
        meetingForPlan,
        approvedPlan,
        activePeriod.academicYear,
        req.body.plan,
      );
      if (planLink.error) {
        cleanupAll();
        return res.status(400).json({ success: false, message: planLink.error });
      }
      resolution.plan = planLink.data;
    }

    resolution.attachments = [
      ...retainedAttachments,
      ...newResolutionAttachments,
    ];

    await resolution.save();
    removeFiles([
      ...removedResolutionAttachments,
      ...removedProposalAttachments,
    ]);

    await markResolutionSeen(req.user._id);
    return res.json({
      success: true,
      message: "Resolution updated successfully.",
      data: resolution,
    });
  } catch (error) {
    cleanupAll();
    if (error.name === "ValidationError" || error.name === "CastError") {
      return sendValidationError(res, error);
    }
    console.error("Error updating resolution:", error);
    return res
      .status(500)
      .json({ success: false, message: "Could not update resolution." });
  }
};

const submitResolution = async (req, res) => {
  try {
    const resolution = await Resolution.findOne({
      _id: req.params.id,
      org: req.user.organization,
    });

    if (!resolution) {
      return res
        .status(404)
        .json({ success: false, message: "Resolution not found." });
    }

    if (resolution.status !== "Draft") {
      return res.status(409).json({
        success: false,
        message: "Only draft resolutions can be submitted.",
      });
    }

    const duesPlanError = validateDuesPlan(resolution.activityProposal);
    if (duesPlanError) {
      return res.status(400).json({ success: false, message: duesPlanError });
    }

    const meetingResult = await findUsableMeeting(
      resolution.meeting,
      req.user.organization,
    );
    if (meetingResult.error) {
      return res
        .status(meetingResult.statusCode)
        .json({ success: false, message: meetingResult.error });
    }

    resolution.status = "Submitted";
    resolution.submittedAt = new Date();

    // A resubmission reuses its original number with an -REn suffix so the
    // revision stays related instead of consuming a new sequence number.
    const effectiveBase =
      resolution.baseResolutionNumber ||
      stripResubmissionSuffix(resolution.resolutionNumber);
    if (resolution.resubmissionOf && effectiveBase) {
      resolution.baseResolutionNumber = effectiveBase;
      if (!resolution.seriesYear) {
        const academicPeriod = await getCurrentAcademicPeriod();
        resolution.seriesYear = getResolutionSeriesYear(
          academicPeriod.academicYear,
        );
      }
      resolution.resolutionNumber = formatResubmissionNumber(
        effectiveBase,
        resolution.resubmitCount || 1,
      );
      const savedResubmission = await resolution.save();
      await markResolutionSeen(req.user._id);
      return res.json({
        success: true,
        message: `Resubmission ${savedResubmission.resolutionNumber} sent for president approval.`,
        data: savedResubmission,
      });
    }

    // New drafts already carry a number from create. Older drafts without one
    // get it here with the same duplicate-key retry.
    if (!String(resolution.resolutionNumber || "").trim()) {
      const academicPeriod = await getCurrentAcademicPeriod();
      let saved = null;
      for (
        let attempt = 0;
        attempt < RESOLUTION_NUMBER_ATTEMPTS && !saved;
        attempt += 1
      ) {
        const { seriesYear, resolutionNumber } =
          await buildNextResolutionNumber(
            resolution.org,
            academicPeriod.academicYear,
          );
        resolution.seriesYear = seriesYear;
        resolution.resolutionNumber = resolutionNumber;
        resolution.baseResolutionNumber = resolutionNumber;
        try {
          saved = await resolution.save();
        } catch (saveError) {
          if (
            saveError?.code === 11000 &&
            attempt < RESOLUTION_NUMBER_ATTEMPTS - 1
          ) {
            continue;
          }
          throw saveError;
        }
      }

      if (!saved) {
        return res.status(500).json({
          success: false,
          message: "Could not assign a resolution number. Please try again.",
        });
      }

      await markResolutionSeen(req.user._id);
      return res.json({
        success: true,
        message: "Resolution submitted for president approval.",
        data: saved,
      });
    }

    if (!resolution.seriesYear) {
      const academicPeriod = await getCurrentAcademicPeriod();
      resolution.seriesYear = getResolutionSeriesYear(
        academicPeriod.academicYear,
      );
    }
    if (!resolution.baseResolutionNumber) {
      resolution.baseResolutionNumber = stripResubmissionSuffix(
        resolution.resolutionNumber,
      );
    }
    const saved = await resolution.save();

    await markResolutionSeen(req.user._id);
    return res.json({
      success: true,
      message: "Resolution submitted for president approval.",
      data: saved,
    });
  } catch (error) {
    if (error.name === "ValidationError" || error.name === "CastError") {
      return sendValidationError(res, error);
    }
    console.error("Error submitting resolution:", error);
    return res
      .status(500)
      .json({ success: false, message: "Could not submit resolution." });
  }
};

// Reopens a rejected resolution for revision so the secretary resubmits the
// same record (with an -REn number on the next submit) instead of recreating
// the proposal from scratch.
const resubmitResolution = async (req, res) => {
  try {
    const resolution = await Resolution.findOne({
      _id: req.params.id,
      org: req.user.organization,
    });

    if (!resolution) {
      return res
        .status(404)
        .json({ success: false, message: "Resolution not found." });
    }

    if (resolution.status !== "Rejected") {
      return res.status(409).json({
        success: false,
        message: "Only rejected resolutions can be resubmitted.",
      });
    }

    // Keep the lineage rooted at the original record across multiple rounds.
    if (!resolution.resubmissionOf) {
      resolution.resubmissionOf = resolution._id;
    }
    resolution.resubmitCount = (resolution.resubmitCount || 0) + 1;
    if (!resolution.baseResolutionNumber) {
      resolution.baseResolutionNumber =
        stripResubmissionSuffix(resolution.resolutionNumber) ||
        resolution.resolutionNumber;
    }

    // Back to draft for revision with a clean review slate for the new cycle.
    resolution.status = "Draft";
    resolution.submittedAt = undefined;
    resolution.adoptedAt = undefined;
    resolution.adoptedBy = undefined;
    resolution.presidentReview = undefined;
    resolution.adviserReview = undefined;
    resolution.deanReview = undefined;
    resolution.directorReview = undefined;
    resolution.ovpsasReview = undefined;

    const saved = await resolution.save();
    await markResolutionSeen(req.user._id);
    return res.json({
      success: true,
      message: `Resolution reopened for revision. It will be submitted as ${formatResubmissionNumber(saved.baseResolutionNumber, saved.resubmitCount)}.`,
      data: saved,
    });
  } catch (error) {
    if (error.name === "ValidationError" || error.name === "CastError") {
      return sendValidationError(res, error);
    }
    console.error("Error resubmitting resolution:", error);
    return res
      .status(500)
      .json({ success: false, message: "Could not resubmit resolution." });
  }
};

// A rejection is only actionable when the reviewer explains it, so the rest of
// the signatory chain knows what has to change.
const getRejectionCommentError = (decision, remarks) =>
  decision === "Rejected" && !String(remarks || "").trim()
    ? "Add a comment explaining the rejection."
    : "";

const reviewResolution = async (req, res) => {
  const { decision, remarks = "" } = req.body;
  const trimmedRemarks = String(remarks).trim();
  const rule = REVIEW_RULES[req.user.role];

  if (!["Approved", "Rejected"].includes(decision)) {
    return res.status(400).json({
      success: false,
      message: "A valid approval decision is required.",
    });
  }

  const rejectionCommentError = getRejectionCommentError(decision, remarks);
  if (rejectionCommentError) {
    return res.status(400).json({
      success: false,
      message: rejectionCommentError,
    });
  }

  if (!rule) {
    return res.status(403).json({
      success: false,
      message: "This account cannot review resolutions.",
    });
  }

  try {
    const digitalSignature = await rule.resolveSignature(req.user);
    if (!digitalSignature) {
      return res.status(400).json({
        success: false,
        message: `Add the ${rule.reviewerLabel}'s full name before reviewing resolutions.`,
      });
    }

    const isGlobalReviewer = ["admin", "director"].includes(req.user.role);
    const reviewFilter = isGlobalReviewer
      ? { _id: req.params.id }
      : { _id: req.params.id, org: req.user.organization };

    const resolution = await Resolution.findOne(reviewFilter);

    if (!resolution) {
      return res
        .status(404)
        .json({ success: false, message: "Resolution not found." });
    }

    if (["Adopted", "Rejected"].includes(resolution.status)) {
      return res.status(409).json({
        success: false,
        message: "This resolution has already received a final decision.",
      });
    }

    if (resolution.status !== rule.expectedStatus) {
      return res.status(409).json({
        success: false,
        message: `This resolution is not ready for ${rule.reviewerLabel} review.`,
      });
    }

    resolution.status = decision === "Approved" ? rule.nextStatus : "Rejected";
    resolution[rule.reviewField] = {
      decision,
      digitalSignature,
      remarks: trimmedRemarks,
      reviewedBy: req.user._id,
      reviewedAt: new Date(),
    };

    if (decision === "Approved" && rule.nextStatus === "Adopted") {
      resolution.adoptedAt = new Date();
      resolution.adoptedBy = req.user._id;
      try {
        await createBorrowingsFromResolution(resolution, req.user._id);
      } catch (error) {
        return res.status(409).json({
          success: false,
          message:
            error.message ||
            "Unable to create the borrowing records for this resolution.",
        });
      }
    }

    await resolution.save();

    await markResolutionSeen(req.user._id);
    const message =
      decision === "Rejected"
        ? `Resolution rejected by the ${rule.reviewerLabel}.`
        : rule.nextStatus === "Adopted"
          ? "Resolution adopted after OVPSAS approval."
          : `Resolution approved and forwarded to the ${rule.nextReviewerLabel}.`;
    return res.json({ success: true, message, data: resolution });
  } catch (error) {
    if (error.name === "CastError" || error.name === "ValidationError") {
      return sendValidationError(res, error);
    }
    console.error("Error reviewing resolution:", error);
    return res
      .status(500)
      .json({ success: false, message: "Could not review resolution." });
  }
};

const getPresidentSignature = async (req, res) => {
  try {
    const digitalSignature = await resolvePresidentSignature(req.user);
    if (!digitalSignature) {
      return res.status(404).json({
        success: false,
        message: "No organization president name is available for signing.",
      });
    }
    return res.json({ success: true, data: { digitalSignature } });
  } catch (error) {
    console.error("Error resolving president signature:", error);
    return res.status(500).json({
      success: false,
      message: "Could not retrieve the organization president signature.",
    });
  }
};

const getAdviserSignature = async (req, res) => {
  try {
    const digitalSignature = await resolveAdviserSignature(req.user);
    if (!digitalSignature) {
      return res.status(404).json({
        success: false,
        message: "No faculty adviser name is available for signing.",
      });
    }
    return res.json({ success: true, data: { digitalSignature } });
  } catch (error) {
    console.error("Error resolving adviser signature:", error);
    return res.status(500).json({
      success: false,
      message: "Could not retrieve the faculty adviser signature.",
    });
  }
};

const getDeanSignature = async (req, res) => {
  try {
    const digitalSignature = await resolveDeanSignature(req.user);
    if (!digitalSignature) {
      return res.status(404).json({
        success: false,
        message: "No department dean name is available for signing.",
      });
    }
    return res.json({ success: true, data: { digitalSignature } });
  } catch (error) {
    console.error("Error resolving dean signature:", error);
    return res.status(500).json({
      success: false,
      message: "Could not retrieve the department dean signature.",
    });
  }
};

const getDirectorSignature = async (req, res) => {
  try {
    const digitalSignature = await resolveDirectorSignature(req.user);
    if (!digitalSignature) {
      return res.status(404).json({
        success: false,
        message: "No director name is available for signing.",
      });
    }
    return res.json({ success: true, data: { digitalSignature } });
  } catch (error) {
    console.error("Error resolving director signature:", error);
    return res.status(500).json({
      success: false,
      message: "Could not retrieve the director signature.",
    });
  }
};

const getOvpsasSignature = async (req, res) => {
  try {
    const digitalSignature = await resolveOvpsasSignature(req.user);
    if (!digitalSignature) {
      return res.status(404).json({
        success: false,
        message: "No OVPSAS name is available for signing.",
      });
    }
    return res.json({ success: true, data: { digitalSignature } });
  } catch (error) {
    console.error("Error resolving OVPSAS signature:", error);
    return res.status(500).json({
      success: false,
      message: "Could not retrieve the OVPSAS signature.",
    });
  }
};

const deleteResolution = async (req, res) => {
  try {
    const resolution = await Resolution.findOne({
      _id: req.params.id,
      org: req.user.organization,
    });

    if (!resolution) {
      return res
        .status(404)
        .json({ success: false, message: "Resolution not found." });
    }

    if (resolution.status !== "Draft") {
      return res.status(409).json({
        success: false,
        message: "Only draft resolutions can be deleted.",
      });
    }

    await resolution.deleteOne();
    removeFiles([
      ...(resolution.attachments || []),
      ...(resolution.activityProposal?.attachments || []),
    ]);
    return res.json({
      success: true,
      message: "Resolution deleted successfully.",
    });
  } catch (error) {
    if (error.name === "CastError") {
      return res
        .status(404)
        .json({ success: false, message: "Resolution not found." });
    }
    console.error("Error deleting resolution:", error);
    return res
      .status(500)
      .json({ success: false, message: "Could not delete resolution." });
  }
};

const getAdoptableResolutions = async (req, res) => {
  try {
    if (!req.user.organization) {
      return res
        .status(400)
        .json({ success: false, message: "Organization context is required." });
    }

    const resolutions = await Resolution.find({
      org: req.user.organization,
      status: "Adopted",
    })
      .select(
        "resolutionNumber title adoptedAt targetYearLevel activityProposal.proposalTitle activityProposal.requiresFeeCollection activityProposal.duesCollectionTitle activityProposal.duesCollectionCategory activityProposal.duesCollectionCategoryLabel activityProposal.duesCollectionAmount activityProposal.duesCollectionTargetYearLevel activityProposal.proposalType activityProposal.targetAudience activityProposal.targetProgram activityProposal.targetYearLevel activityProposal.targetSection",
      )
      .sort({ adoptedAt: -1 })
      .lean();

    return res.json({
      success: true,
      count: resolutions.length,
      data: resolutions,
    });
  } catch (error) {
    console.error("Error retrieving adopted resolutions:", error);
    return res.status(500).json({
      success: false,
      message: "Could not retrieve adopted resolutions.",
    });
  }
};

module.exports = {
  createResolution,
  getResolutions,
  getResolution,
  getNextResolutionNumber,
  updateResolution,
  submitResolution,
  resubmitResolution,
  reviewResolution,
  getPresidentSignature,
  getAdviserSignature,
  getDeanSignature,
  getDirectorSignature,
  getOvpsasSignature,
  deleteResolution,
  getAdoptableResolutions,
  // Exported for unit tests and reuse.
  REVIEW_RULES,
  REQUIRE_MEETING_ALREADY_OCCURRED,
  getRejectionCommentError,
  PROPOSAL_FIELDS,
  buildActivityProposal,
  validateDuesPlan,
  parseJsonArray,
  parseJsonObject,
  parseRetainedAttachmentIds,
  resolvePlanLink,
  resolvePlanLinkFromMeeting,
  formatMemberSignature,
  formatResubmissionNumber,
  stripResubmissionSuffix,
};
