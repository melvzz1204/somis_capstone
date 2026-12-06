const fs = require("fs");
const path = require("path");
const mongoose = require("mongoose");
const OrganizationDocument = require("../models/OrganizationDocument");
const { DOCUMENT_TYPES, SEMESTERS } = require("../models/OrganizationDocument");
const Organization = require("../models/OrganizationModels");
const { getCurrentAcademicPeriod } = require("../util/academicPeriod");
const {
  MAX_DOCUMENT_FILES,
} = require("../middleware/organizationDocumentUpload");
const { markNotificationSeen } = require("./notificationController");

const documentNotificationKey = (document) =>
  document.documentType === "Activity Plan" ? "activityPlan" : "annualReport";
const markDocumentSeen = (userId, document) =>
  markNotificationSeen(userId, [documentNotificationKey(document)]).catch(
    () => {},
  );

const SUBMITTER_ROLES = new Set(["secretary", "org_admin", "treasurer"]);

// The ordered reviewer roles for each document type. Activity Plans must clear
// the organization president and the department dean before OVPSAS grants final
// approval; Annual Reports go straight to the faculty adviser.
const REVIEW_CHAINS = {
  "Annual Report": ["adviser", "admin"],
  "Activity Plan": ["org_admin", "adviser", "dean", "admin"],
};

// The status a submission holds while each reviewer role holds the pen.
const REVIEWER_STATUS = {
  org_admin: "Pending President Review",
  adviser: "Pending Adviser Review",
  dean: "Pending Dean Review",
  admin: "Pending OVPSAS Review",
};

const REVIEW_RULES = {
  org_admin: {
    reviewField: "presidentReview",
    reviewerLabel: "organization president",
  },
  adviser: {
    reviewField: "adviserReview",
    reviewerLabel: "faculty adviser",
  },
  dean: {
    reviewField: "deanReview",
    reviewerLabel: "department dean",
  },
  admin: {
    reviewField: "ovpsasReview",
    reviewerLabel: "OVPSAS administrator",
  },
};

// Document types begin their approval chain at the first reviewer's status.
const INITIAL_STATUS = {
  "Annual Report": "Pending Adviser Review",
  "Activity Plan": "Pending President Review",
};

const getInitialStatus = (documentType) =>
  INITIAL_STATUS[documentType] || INITIAL_STATUS["Annual Report"];

// A submission stays editable and removable until a non-first reviewer acts on
// it (or it is rejected and needs revision).
const OPEN_STATUSES = [
  "Pending President Review",
  "Pending Adviser Review",
  "Rejected",
];

const getNextStage = (documentType, role) => {
  const chain = REVIEW_CHAINS[documentType] || REVIEW_CHAINS["Annual Report"];
  const nextRole = chain[chain.indexOf(role) + 1];
  return {
    nextStatus: nextRole ? REVIEWER_STATUS[nextRole] : "Approved",
    nextReviewerLabel: nextRole ? REVIEW_RULES[nextRole].reviewerLabel : "",
  };
};

const editableFields = ["title"];

const getDocumentPeriodFilter = (period) => ({
  schoolYear: period.academicYear,
  semester: period.semester,
});

const normalizeDocumentType = (value) => {
  const normalized = String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, " ");

  if (normalized === "annual report") return "Annual Report";
  if (
    normalized === "activity plan" ||
    normalized === "organization plan" ||
    normalized === "organisational plan"
  ) {
    return "Activity Plan";
  }
  return "";
};

const isValidSchoolYear = (value) => {
  const match = /^(\d{4})-(\d{4})$/.exec(String(value || "").trim());
  return Boolean(match && Number(match[2]) === Number(match[1]) + 1);
};

const uploadedAttachments = (files = []) =>
  files.map((file) => ({
    originalName: file.originalname,
    filename: file.filename,
    path: `/uploads/organization-documents/${file.filename}`,
    mimetype: file.mimetype,
    size: file.size,
  }));

const attachmentPath = (attachment) => {
  const filename = path.basename(String(attachment?.filename || ""));
  if (!filename) return "";
  return path.join(
    process.cwd(),
    "uploads",
    "organization-documents",
    filename,
  );
};

const removeFiles = (attachments = []) => {
  attachments.forEach((attachment) => {
    const filePath = attachmentPath(attachment);
    if (filePath && fs.existsSync(filePath)) {
      try {
        fs.unlinkSync(filePath);
      } catch (error) {
        console.error(`Could not remove uploaded file ${filePath}:`, error);
      }
    }
  });
};

const parseRetainedAttachmentIds = (value) => {
  if (value === undefined) return null;
  try {
    const parsed = typeof value === "string" ? JSON.parse(value) : value;
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch (_error) {
    return [];
  }
};

const sendValidationError = (res, error, fallbackMessage) =>
  res.status(400).json({
    success: false,
    message:
      Object.values(error?.errors || {})[0]?.message ||
      fallbackMessage ||
      "The organization document contains invalid information.",
  });

const validateFields = ({ documentType, title, schoolYear, semester }) => {
  const normalizedType = normalizeDocumentType(documentType);
  const normalizedTitle = String(title || "").trim();
  const normalizedSchoolYear = String(schoolYear || "").trim();
  const normalizedSemester = String(semester || "").trim();

  if (!DOCUMENT_TYPES.includes(normalizedType)) {
    return { error: "Select Annual Report or Activity Plan." };
  }
  if (!normalizedTitle) return { error: "Title is required." };
  if (normalizedTitle.length > 150) {
    return { error: "Title cannot exceed 150 characters." };
  }
  if (!isValidSchoolYear(normalizedSchoolYear)) {
    return {
      error:
        "School year must use consecutive years in YYYY-YYYY format, for example 2026-2027.",
    };
  }
  if (!SEMESTERS.includes(normalizedSemester)) {
    return { error: "Select a valid semester." };
  }

  return {
    data: {
      documentType: normalizedType,
      title: normalizedTitle,
      schoolYear: normalizedSchoolYear,
      semester: normalizedSemester,
    },
  };
};

const populateDocument = (query) =>
  query
    .populate("org", "name acronym college")
    .populate("createdBy", "name email role")
    .populate("presidentReview.reviewedBy", "name email role")
    .populate("adviserReview.reviewedBy", "name email role")
    .populate("deanReview.reviewedBy", "name email role")
    .populate("ovpsasReview.reviewedBy", "name email role");

const populateSavedDocument = (document) =>
  document.populate([
    { path: "org", select: "name acronym college" },
    { path: "createdBy", select: "name email role" },
    { path: "presidentReview.reviewedBy", select: "name email role" },
    { path: "adviserReview.reviewedBy", select: "name email role" },
    { path: "deanReview.reviewedBy", select: "name email role" },
    { path: "ovpsasReview.reviewedBy", select: "name email role" },
  ]);

const ensureOrganizationContext = (req, res) => {
  if (req.user.organization) return true;
  res.status(400).json({
    success: false,
    message: "Organization context is required.",
  });
  return false;
};

const createOrganizationDocument = async (req, res) => {
  const newAttachments = uploadedAttachments(req.files);

  try {
    if (!ensureOrganizationContext(req, res)) {
      removeFiles(newAttachments);
      return undefined;
    }

    const activePeriod = await getCurrentAcademicPeriod();
    const validation = validateFields({
      ...req.body,
      schoolYear: activePeriod.academicYear,
      semester: activePeriod.semester,
    });
    if (validation.error) {
      removeFiles(newAttachments);
      return res
        .status(400)
        .json({ success: false, message: validation.error });
    }

    if (!newAttachments.length) {
      return res.status(400).json({
        success: false,
        message: "Attach at least one document before submitting.",
      });
    }

    const initialStatus = getInitialStatus(validation.data.documentType);
    const document = await OrganizationDocument.create({
      ...validation.data,
      ...getDocumentPeriodFilter(activePeriod),
      org: req.user.organization,
      createdBy: req.user._id,
      status: initialStatus,
      attachments: newAttachments,
    });
    await populateSavedDocument(document);

    await markDocumentSeen(req.user._id, document);
    return res.status(201).json({
      success: true,
      message:
        initialStatus === "Pending President Review"
          ? `${document.documentType} submitted for organization president review.`
          : `${document.documentType} submitted for faculty adviser validation.`,
      data: document,
    });
  } catch (error) {
    removeFiles(newAttachments);
    if (error.name === "ValidationError")
      return sendValidationError(res, error);
    console.error("Error creating organization document:", error);
    return res.status(500).json({
      success: false,
      message: "Could not create the organization document submission.",
    });
  }
};

const getOrganizationDocuments = async (req, res) => {
  try {
    const isOvpsas = req.user.role === "admin";
    if (!isOvpsas && !ensureOrganizationContext(req, res)) return undefined;

    const activePeriod = await getCurrentAcademicPeriod();
    const query = {
      ...(isOvpsas ? {} : { org: req.user.organization }),
      ...getDocumentPeriodFilter(activePeriod),
    };
    const documentType = normalizeDocumentType(req.query.documentType);
    if (req.query.documentType && !documentType) {
      return res.status(400).json({
        success: false,
        message: "Invalid document type filter.",
      });
    }
    if (documentType) query.documentType = documentType;

    // OVPSAS administrators can narrow the directory to a single college.
    const requestedCollege = req.query.college
      ? String(req.query.college).trim()
      : "";
    if (isOvpsas && requestedCollege) {
      const orgIds = await Organization.find({ college: requestedCollege })
        .select("_id")
        .lean();
      query.org = { $in: orgIds.map((organization) => organization._id) };
    }

    if (req.user.role === "admin") {
      query.status = { $in: ["Pending OVPSAS Review", "Approved", "Rejected"] };
    }

    const documents = await populateDocument(
      OrganizationDocument.find(query).sort({ createdAt: -1 }),
    );

    return res.json({
      success: true,
      count: documents.length,
      data: documents,
    });
  } catch (error) {
    console.error("Error retrieving organization documents:", error);
    return res.status(500).json({
      success: false,
      message: "Could not retrieve organization documents.",
    });
  }
};

const updateOrganizationDocument = async (req, res) => {
  const newAttachments = uploadedAttachments(req.files);

  try {
    if (!ensureOrganizationContext(req, res)) {
      removeFiles(newAttachments);
      return undefined;
    }

    const document = await OrganizationDocument.findOne({
      _id: req.params.id,
      org: req.user.organization,
    });

    if (!document) {
      removeFiles(newAttachments);
      return res.status(404).json({
        success: false,
        message: "Organization document not found.",
      });
    }

    if (!OPEN_STATUSES.includes(document.status)) {
      removeFiles(newAttachments);
      return res.status(409).json({
        success: false,
        message:
          "Only submissions still awaiting their first reviewers, or rejected submissions, can be edited.",
      });
    }

    const activePeriod = await getCurrentAcademicPeriod();
    const candidate = {
      documentType: document.documentType,
      title: document.title,
      schoolYear: activePeriod.academicYear,
      semester: activePeriod.semester,
    };
    editableFields.forEach((field) => {
      if (Object.prototype.hasOwnProperty.call(req.body, field)) {
        candidate[field] = req.body[field];
      }
    });
    const validation = validateFields(candidate);
    if (validation.error) {
      removeFiles(newAttachments);
      return res
        .status(400)
        .json({ success: false, message: validation.error });
    }

    const retainedIds = parseRetainedAttachmentIds(
      req.body.retainedAttachmentIds,
    );
    const retainedAttachments =
      retainedIds === null
        ? document.attachments
        : document.attachments.filter((attachment) =>
            retainedIds.includes(String(attachment._id)),
          );

    const attachmentCount = retainedAttachments.length + newAttachments.length;
    if (attachmentCount < 1 || attachmentCount > MAX_DOCUMENT_FILES) {
      removeFiles(newAttachments);
      return res.status(400).json({
        success: false,
        message:
          attachmentCount < 1
            ? "At least one attachment is required."
            : `A submission can contain at most ${MAX_DOCUMENT_FILES} attachments.`,
      });
    }

    const removedAttachments = document.attachments.filter(
      (attachment) =>
        !retainedAttachments.some(
          (retained) => String(retained._id) === String(attachment._id),
        ),
    );

    const isResubmission = document.status === "Rejected";
    Object.assign(
      document,
      validation.data,
      getDocumentPeriodFilter(activePeriod),
    );
    document.attachments = [...retainedAttachments, ...newAttachments];
    if (isResubmission) {
      document.status = getInitialStatus(document.documentType);
      document.presidentReview = undefined;
      document.adviserReview = undefined;
      document.deanReview = undefined;
      document.ovpsasReview = undefined;
    }
    await document.save();
    removeFiles(removedAttachments);
    await populateSavedDocument(document);

    await markDocumentSeen(req.user._id, document);
    return res.json({
      success: true,
      message: isResubmission
        ? `${document.documentType} revised and resubmitted for review.`
        : `${document.documentType} updated successfully.`,
      data: document,
    });
  } catch (error) {
    removeFiles(newAttachments);
    if (error.name === "ValidationError" || error.name === "CastError") {
      return sendValidationError(res, error);
    }
    console.error("Error updating organization document:", error);
    return res.status(500).json({
      success: false,
      message: "Could not update the organization document.",
    });
  }
};

const reviewOrganizationDocument = async (req, res) => {
  const decision = String(req.body.decision || "").trim();
  const remarks = String(req.body.remarks || "").trim();
  const rule = REVIEW_RULES[req.user.role];

  if (!rule) {
    return res.status(403).json({
      success: false,
      message: "This account cannot review organization documents.",
    });
  }
  if (!["Approved", "Rejected"].includes(decision)) {
    return res.status(400).json({
      success: false,
      message: "A valid approval decision is required.",
    });
  }
  if (remarks.length > 500) {
    return res.status(400).json({
      success: false,
      message: "Review remarks cannot exceed 500 characters.",
    });
  }
  if (decision === "Rejected" && !remarks) {
    return res.status(400).json({
      success: false,
      message: "Remarks are required when rejecting a submission.",
    });
  }

  try {
    if (req.user.role !== "admin" && !ensureOrganizationContext(req, res)) {
      return undefined;
    }

    const query = { _id: req.params.id };
    if (req.user.role !== "admin") query.org = req.user.organization;

    const document = await OrganizationDocument.findOne(query);
    if (!document) {
      return res.status(404).json({
        success: false,
        message: "Organization document not found.",
      });
    }
    if (["Approved", "Rejected"].includes(document.status)) {
      return res.status(409).json({
        success: false,
        message: "This submission has already received a final decision.",
      });
    }

    const chain =
      REVIEW_CHAINS[document.documentType] || REVIEW_CHAINS["Annual Report"];
    if (!chain.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: `${rule.reviewerLabel} does not review ${document.documentType.toLowerCase()} submissions.`,
      });
    }
    const expectedStatus = REVIEWER_STATUS[req.user.role];
    if (document.status !== expectedStatus) {
      return res.status(409).json({
        success: false,
        message: `This submission is not ready for ${rule.reviewerLabel} review.`,
      });
    }

    const { nextStatus, nextReviewerLabel } = getNextStage(
      document.documentType,
      req.user.role,
    );
    document.status = decision === "Approved" ? nextStatus : "Rejected";
    document[rule.reviewField] = {
      decision,
      remarks,
      reviewedBy: req.user._id,
      reviewedAt: new Date(),
    };
    await document.save();
    await populateSavedDocument(document);

    await markDocumentSeen(req.user._id, document);
    const message =
      decision === "Rejected"
        ? `${document.documentType} rejected by the ${rule.reviewerLabel}.`
        : req.user.role === "admin"
          ? `${document.documentType} received final OVPSAS approval.`
          : `${document.documentType} approved and forwarded to the ${nextReviewerLabel}.`;

    return res.json({ success: true, message, data: document });
  } catch (error) {
    if (error.name === "ValidationError" || error.name === "CastError") {
      return sendValidationError(res, error);
    }
    console.error("Error reviewing organization document:", error);
    return res.status(500).json({
      success: false,
      message: "Could not review the organization document.",
    });
  }
};

const deleteOrganizationDocument = async (req, res) => {
  try {
    if (!ensureOrganizationContext(req, res)) return undefined;

    const document = await OrganizationDocument.findOne({
      _id: req.params.id,
      org: req.user.organization,
    });
    if (!document) {
      return res.status(404).json({
        success: false,
        message: "Organization document not found.",
      });
    }
    if (!OPEN_STATUSES.includes(document.status)) {
      return res.status(409).json({
        success: false,
        message:
          "Only submissions still awaiting their first reviewers, or rejected submissions, can be deleted.",
      });
    }

    await document.deleteOne();
    removeFiles(document.attachments);
    await markDocumentSeen(req.user._id, document);
    return res.json({
      success: true,
      message: `${document.documentType} deleted successfully.`,
    });
  } catch (error) {
    if (error.name === "CastError") {
      return res.status(400).json({
        success: false,
        message: "Invalid organization document identifier.",
      });
    }
    console.error("Error deleting organization document:", error);
    return res.status(500).json({
      success: false,
      message: "Could not delete the organization document.",
    });
  }
};

const removeOrganizationDocumentFiles = async (organizationId) => {
  if (!mongoose.isValidObjectId(organizationId)) return;
  const documents = await OrganizationDocument.find({ org: organizationId })
    .select("attachments")
    .lean();
  documents.forEach((document) => removeFiles(document.attachments));
};

module.exports = {
  SUBMITTER_ROLES,
  REVIEW_RULES,
  REVIEW_CHAINS,
  REVIEWER_STATUS,
  INITIAL_STATUS,
  OPEN_STATUSES,
  getInitialStatus,
  getNextStage,
  normalizeDocumentType,
  isValidSchoolYear,
  getDocumentPeriodFilter,
  validateFields,
  removeFiles,
  removeOrganizationDocumentFiles,
  createOrganizationDocument,
  getOrganizationDocuments,
  updateOrganizationDocument,
  reviewOrganizationDocument,
  deleteOrganizationDocument,
};
