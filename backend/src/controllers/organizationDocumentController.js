const fs = require("fs");
const path = require("path");
const mongoose = require("mongoose");
const OrganizationDocument = require("../models/OrganizationDocument");
const { DOCUMENT_TYPES, SEMESTERS } = require("../models/OrganizationDocument");
const Organization = require("../models/OrganizationModels");
const Meeting = require("../models/Meeting");
const Event = require("../models/Event");
const EventAttendance = require("../models/EventAttendance");
const Resolution = require("../models/Resolution");
const Fee = require("../models/Fee");
const Payment = require("../models/Payment");
const Transaction = require("../models/Transaction");
const {
  getCurrentAcademicPeriod,
  getAcademicPeriodDateRange,
} = require("../util/academicPeriod");
const {
  buildProjectParagraph,
  formatLongDate,
  buildAccomplishmentNarrative,
} = require("../util/accomplishmentNarrative");
const { getPaymentFeeAllocations } = require("../util/paymentAllocations");
const {
  MAX_DOCUMENT_FILES,
  MAX_ACCOMPLISHMENT_PHOTOS,
  MAX_ROSTER_PHOTOS,
} = require("../middleware/organizationDocumentUpload");
const { markNotificationSeen } = require("./notificationController");

const documentNotificationKey = (document) =>
  document.documentType === "Activity Plan" ? "activityPlan" : "annualReport";
const documentTypeLabel = (documentType) =>
  documentType === "Activity Plan" ? "Organization Plan" : documentType;
const markDocumentSeen = (userId, document) =>
  markNotificationSeen(userId, [documentNotificationKey(document)]).catch(
    () => {},
  );

// Only the secretary and the organization president can create an Organization
// Plan. The treasurer can still submit Annual Reports.
const DOCUMENT_SUBMITTER_ROLES = {
  "Annual Report": ["secretary", "org_admin", "treasurer"],
  "Activity Plan": ["secretary", "org_admin"],
};

const canSubmitDocument = (role, documentType) =>
  (DOCUMENT_SUBMITTER_ROLES[documentType] || []).includes(role);

// The ordered reviewer roles for each document type. Organization Plans must
// clear the president, adviser, dean, and SDO director before OVPSAS grants
// final approval. Annual Reports go adviser -> director -> OVPSAS.
const REVIEW_CHAINS = {
  "Annual Report": ["adviser", "director", "admin"],
  "Activity Plan": ["org_admin", "adviser", "dean", "director", "admin"],
};

// The status a submission holds while each reviewer role holds the pen.
const REVIEWER_STATUS = {
  org_admin: "Pending President Review",
  adviser: "Pending Adviser Review",
  dean: "Pending Dean Review",
  director: "Pending Director Review",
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
  director: {
    reviewField: "directorReview",
    reviewerLabel: "SDO director",
  },
  admin: {
    reviewField: "ovpsasReview",
    reviewerLabel: "OVPSAS administrator",
  },
};

// OVPSAS administrators and SDO directors oversee every organization, so they
// are not tied to a single organization context.
const GLOBAL_REVIEWER_ROLES = ["admin", "director"];

// Document types begin their approval chain at the first reviewer's status.
const INITIAL_STATUS = {
  "Annual Report": "Pending Adviser Review",
  "Activity Plan": "Pending President Review",
};

const getInitialStatus = (documentType, creatorRole = "") => {
  // The organization president prepares their own plan, so they cannot review
  // it again. The submission starts with the adviser instead.
  if (documentType === "Activity Plan" && creatorRole === "org_admin") {
    return "Pending Adviser Review";
  }
  return INITIAL_STATUS[documentType] || INITIAL_STATUS["Annual Report"];
};

const buildPreparedBy = (user) => ({
  name: String(user?.name || "").trim(),
  role: String(user?.role || "").trim(),
  userId: user?._id,
  preparedAt: new Date(),
});

// A submission stays editable and removable until a non-first reviewer acts on
// it (or it is rejected and needs revision).
const OPEN_STATUSES = [
  "Draft",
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

// Organization Plans are annual, so they are filtered by school year only.
// Annual Reports keep their semester scope.
const getDocumentPeriodFilter = (documentType, period) =>
  documentType === "Activity Plan"
    ? { schoolYear: period.academicYear }
    : { schoolYear: period.academicYear, semester: period.semester };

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

const fileMetadata = (file) => ({
  originalName: file.originalname,
  filename: file.filename,
  path: `/uploads/organization-documents/${file.filename}`,
  mimetype: file.mimetype,
  size: file.size,
});

const parseMetaList = (value) => {
  if (!value) return [];
  try {
    const parsed = typeof value === "string" ? JSON.parse(value) : value;
    return Array.isArray(parsed) ? parsed : [];
  } catch (_error) {
    return [];
  }
};

const trimField = (value, maxLength) =>
  String(value || "").trim().slice(0, maxLength);

const snapshotRows = (value, fields, maxItems = 300) => {
  if (!Array.isArray(value)) return [];
  return value.slice(0, maxItems).map((row) => {
    const entry = {};
    fields.forEach(([field, maxLength]) => {
      const raw = row?.[field];
      entry[field] =
        typeof raw === "number" ? raw : trimField(raw, maxLength);
    });
    return entry;
  });
};

const sanitizeReportSnapshot = (value) => {
  if (!value || typeof value !== "object") return undefined;
  const numeric = (input) => {
    const parsedValue = Number(input);
    return Number.isFinite(parsedValue) ? parsedValue : 0;
  };
  return {
    projects: snapshotRows(value.projects, [
      ["key", 200],
      ["programService", 200],
      ["title", 2000],
      ["objectives", 4000],
      ["targetGroup", 500],
      ["activities", 4000],
      ["timeFrame", 300],
      ["budget", 20],
    ]),
    activities: snapshotRows(value.activities, [
      ["key", 200],
      ["title", 300],
      ["dateLabel", 100],
      ["venue", 300],
      ["description", 4000],
      ["expectedAttendees", 20],
      ["presentCount", 20],
    ]),
    meetings: snapshotRows(value.meetings, [
      ["key", 200],
      ["title", 300],
      ["dateLabel", 100],
      ["venue", 300],
      ["presentCount", 20],
      ["invitedCount", 20],
    ]),
    resolutions: snapshotRows(value.resolutions, [
      ["key", 200],
      ["number", 100],
      ["title", 500],
      ["dateLabel", 100],
    ]),
    financials: value.financials
      ? {
          totalBudget: numeric(value.financials.totalBudget),
          totalExpected: numeric(value.financials.totalExpected),
          totalCollected: numeric(value.financials.totalCollected),
          totalDisbursed: numeric(value.financials.totalDisbursed),
          available: numeric(value.financials.available),
          utilization: numeric(value.financials.utilization),
        }
      : undefined,
  };
};

const uploadedAccomplishmentPhotos = (files = [], metaValue) => {
  const meta = parseMetaList(metaValue);
  return files.map((file, index) => {
    const entry = meta[index] || {};
    return {
      activityKey: trimField(entry.activityKey, 200),
      activityTitle: trimField(entry.activityTitle, 200),
      caption: trimField(entry.caption, 300),
      order: Number.isFinite(Number(entry.order)) ? Number(entry.order) : index,
      ...fileMetadata(file),
    };
  });
};

const uploadedRosterPhotos = (files = [], metaValue) => {
  const meta = parseMetaList(metaValue);
  return files.map((file, index) => {
    const entry = meta[index] || {};
    return {
      memberId: trimField(entry.memberId, 80),
      name: trimField(entry.name, 150),
      role: trimField(entry.role, 80),
      ...fileMetadata(file),
    };
  });
};

// Annual Reports may be prepared for a past semester, so the payload period is
// honored when valid. Organization Plans stay bound to the active school year.
const resolveDocumentPeriod = (documentType, body, activePeriod) => {
  if (documentType !== "Annual Report") {
    return { academicYear: activePeriod.academicYear };
  }
  const requestedYear = String(body?.schoolYear || "").trim();
  const requestedSemester = String(body?.semester || "").trim();
  return {
    academicYear: isValidSchoolYear(requestedYear)
      ? requestedYear
      : activePeriod.academicYear,
    semester: SEMESTERS.includes(requestedSemester)
      ? requestedSemester
      : activePeriod.semester,
  };
};

const buildAccomplishmentPayload = ({
  body,
  photoFiles = [],
  rosterFiles = [],
  existing = null,
}) => {
  const parsed = parseJsonObject(body?.accomplishment);
  const hasPayload =
    Object.keys(parsed).length > 0 ||
    photoFiles.length > 0 ||
    rosterFiles.length > 0;
  if (!hasPayload) return undefined;

  const narrativeSource =
    parsed.narrative && typeof parsed.narrative === "object"
      ? parsed.narrative
      : {};
  const statsSource =
    parsed.stats && typeof parsed.stats === "object" ? parsed.stats : {};
  const periodSource =
    parsed.period && typeof parsed.period === "object" ? parsed.period : {};

  const narrative = {
    introduction: trimField(narrativeSource.introduction, 12000),
    highlights: trimField(narrativeSource.highlights, 12000),
    challenges: trimField(narrativeSource.challenges, 12000),
    recommendations: trimField(narrativeSource.recommendations, 12000),
    conclusion: trimField(narrativeSource.conclusion, 12000),
    programs: Array.isArray(narrativeSource.programs)
      ? narrativeSource.programs
          .slice(0, 100)
          .map((entry) => ({
            key: trimField(entry?.key, 200),
            heading: trimField(entry?.heading, 300),
            paragraph: trimField(entry?.paragraph, 4000),
          }))
          .filter((entry) => entry.heading || entry.paragraph)
      : [],
    activities: Array.isArray(narrativeSource.activities)
      ? narrativeSource.activities
          .slice(0, 300)
          .map((entry) => ({
            key: trimField(entry?.key, 200),
            sentence: trimField(entry?.sentence, 3000),
          }))
          .filter((entry) => entry.sentence)
      : [],
    meetings: Array.isArray(narrativeSource.meetings)
      ? narrativeSource.meetings
          .slice(0, 300)
          .map((entry) => ({
            key: trimField(entry?.key, 200),
            sentence: trimField(entry?.sentence, 3000),
          }))
          .filter((entry) => entry.sentence)
      : [],
    resolutions: Array.isArray(narrativeSource.resolutions)
      ? narrativeSource.resolutions
          .slice(0, 300)
          .map((entry) => ({
            key: trimField(entry?.key, 200),
            sentence: trimField(entry?.sentence, 3000),
          }))
          .filter((entry) => entry.sentence)
      : [],
    activityNotes: Array.isArray(narrativeSource.activityNotes)
      ? narrativeSource.activityNotes
          .slice(0, 100)
          .map((entry) => ({
            key: trimField(entry?.key, 200),
            note: trimField(entry?.note, 2000),
          }))
          .filter((entry) => entry.key)
      : [],
  };

  const numeric = (value) => {
    const parsedValue = Number(value);
    return Number.isFinite(parsedValue) && parsedValue > 0 ? parsedValue : 0;
  };

  const stats = {
    programs: numeric(statsSource.programs),
    projects: numeric(statsSource.projects),
    activities: numeric(statsSource.activities),
    meetings: numeric(statsSource.meetings),
    resolutions: numeric(statsSource.resolutions),
    participants: numeric(statsSource.participants),
  };

  const retainedPhotoIds =
    parseRetainedAttachmentIds(body?.retainedPhotoIds) ?? null;
  const existingPhotos = Array.isArray(existing?.photos) ? existing.photos : [];
  const keptPhotos =
    retainedPhotoIds === null
      ? existingPhotos
      : existingPhotos.filter((photo) =>
          retainedPhotoIds.includes(String(photo._id)),
        );

  const retainedRosterIds =
    parseRetainedAttachmentIds(body?.retainedRosterPhotoIds) ?? null;
  const existingRosterPhotos = Array.isArray(existing?.rosterPhotos)
    ? existing.rosterPhotos
    : [];
  const keptRosterPhotos =
    retainedRosterIds === null
      ? existingRosterPhotos
      : existingRosterPhotos.filter((photo) =>
          retainedRosterIds.includes(String(photo._id)),
        );

  return {
    generatedAt: parsed.generatedAt ? new Date(parsed.generatedAt) : new Date(),
    period: {
      academicYear: trimField(periodSource.academicYear, 20),
      semester: trimField(periodSource.semester, 20),
    },
    narrative,
    stats,
    reportSnapshot: sanitizeReportSnapshot(parsed.reportSnapshot),
    photos: [
      ...keptPhotos,
      ...uploadedAccomplishmentPhotos(photoFiles, body?.photoMeta),
    ].slice(0, MAX_ACCOMPLISHMENT_PHOTOS),
    rosterPhotos: [
      ...keptRosterPhotos,
      ...uploadedRosterPhotos(rosterFiles, body?.rosterMeta),
    ].slice(0, MAX_ROSTER_PHOTOS),
  };
};

const flattenUploadedFiles = (files) => {
  if (!files) return [];
  if (Array.isArray(files)) return files;
  return Object.values(files).flat();
};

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

const parseJsonObject = (value) => {
  if (!value) return {};
  if (typeof value === "object") return value;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (_error) {
    return {};
  }
};

const isValidPlanDate = (value) => {
  const text = String(value || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
};

const formatPlanDate = (value) => {
  const text = String(value || "").trim();
  if (!isValidPlanDate(text)) return "";
  const [year, month, day] = text.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-PH", {
    month: "long",
    day: "2-digit",
    year: "numeric",
    timeZone: "UTC",
  });
};

const deriveProjectTimeFrame = (start, end) => {
  const startLabel = formatPlanDate(start);
  const endLabel = formatPlanDate(end);
  if (startLabel && endLabel) return `${startLabel} to ${endLabel}`;
  return startLabel || "";
};

const PLAN_LIST_RULES = {
  objectiveItems: { maxEntries: 20, maxLength: 1000 },
  activityItems: { maxEntries: 30, maxLength: 2000 },
  targetGroups: { maxEntries: 10, maxLength: 200 },
  successIndicators: { maxEntries: 10, maxLength: 1000 },
  responsiblePersons: { maxEntries: 10, maxLength: 200 },
};
const MAX_BUDGET_ITEMS = 30;
const MAX_BUDGET_DESCRIPTION_LENGTH = 200;
// The project description comes from the long PROJECTS column of the official
// plan, so it holds a short narrative instead of a single line.
const MAX_PROJECT_DESCRIPTION_LENGTH = 2000;

const splitLegacyEntries = (value) =>
  String(value || "")
    .split(/\r?\n/)
    .map((entry) => entry.trim())
    .filter(Boolean);

const normalizeTextEntries = (value, legacyValue) => {
  if (Array.isArray(value)) {
    return value.map((entry) => String(entry ?? "").trim()).filter(Boolean);
  }
  const singleValue = String(value ?? "").trim();
  if (singleValue) return splitLegacyEntries(singleValue);
  return splitLegacyEntries(legacyValue);
};

const normalizeBudgetItems = (project) => {
  const rawItems = Array.isArray(project?.budgetItems)
    ? project.budgetItems
    : [];
  const items = rawItems
    .map((item) => ({
      description: String(item?.description ?? "").trim(),
      amount: Number(String(item?.amount ?? 0).replace(/,/g, "")) || 0,
    }))
    .filter((item) => item.description || item.amount > 0);
  if (items.length) return items;

  const legacyAmount =
    Number(String(project?.budgetAmount ?? 0).replace(/,/g, "")) || 0;
  const legacyBreakdown = String(project?.budgetBreakdown || "").trim();
  if (legacyAmount > 0 || legacyBreakdown) {
    return [{ description: legacyBreakdown, amount: legacyAmount }];
  }
  return [];
};

const formatPlanAmount = (value) =>
  Number(value || 0).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const normalizePlanProject = (project) => {
  const timeFrameStart = String(project?.timeFrameStart || "").trim();
  const timeFrameEnd = String(project?.timeFrameEnd || "").trim();
  const objectiveItems = normalizeTextEntries(
    project?.objectiveItems,
    project?.objectives,
  );
  const activityItems = normalizeTextEntries(
    project?.activityItems,
    project?.activities,
  );
  const targetGroups = normalizeTextEntries(
    project?.targetGroups,
    project?.targetGroup,
  );
  const responsiblePersons = normalizeTextEntries(
    project?.responsiblePersons,
    project?.responsiblePerson,
  );
  const successIndicators = normalizeTextEntries(
    project?.successIndicators,
    project?.successIndicator,
  );
  const budgetItems = normalizeBudgetItems(project);
  const budgetAmount = budgetItems.reduce(
    (sum, item) => sum + Number(item.amount || 0),
    0,
  );
  const budgetBreakdown = budgetItems
    .map((item) => `${item.description}: PHP ${formatPlanAmount(item.amount)}`)
    .join("\n");
  const id = String(project?._id || "").trim();

  return {
    ...(mongoose.isValidObjectId(id) ? { _id: id } : {}),
    programService: String(project?.programService || "").trim(),
    title: String(project?.title || "").trim(),
    objectiveItems,
    objectives: objectiveItems.join("\n"),
    activityItems,
    activities: activityItems.join("\n"),
    targetGroups,
    targetGroup: targetGroups.join("\n"),
    budgetItems,
    budgetAmount,
    budgetBreakdown,
    timeFrame:
      deriveProjectTimeFrame(timeFrameStart, timeFrameEnd) ||
      String(project?.timeFrame || "").trim(),
    timeFrameStart,
    timeFrameEnd,
    successIndicators,
    successIndicator: successIndicators.join("\n"),
    responsiblePersons,
    responsiblePerson: responsiblePersons.join("\n"),
  };
};

const validatePlan = (documentType, plan) => {
  if (documentType !== "Activity Plan") return { data: undefined };

  const vision = String(plan?.vision || "").trim();
  const mission = String(plan?.mission || "").trim();
  const backgrounder = String(plan?.backgrounder || "").trim();
  const projects = Array.isArray(plan?.projects)
    ? plan.projects.map(normalizePlanProject)
    : [];

  if (!vision) return { error: "Vision is required for the Organization Plan." };
  if (!mission) {
    return { error: "Mission is required for the Organization Plan." };
  }
  if (!projects.length) {
    return { error: "Add at least one project to the Organization Plan." };
  }

  const checkListLimits = (items, fieldLabel, rules) => {
    if (items.length > rules.maxEntries) {
      return `${fieldLabel} cannot exceed ${rules.maxEntries} entries.`;
    }
    if (items.some((entry) => entry.length > rules.maxLength)) {
      return `${fieldLabel} entries cannot exceed ${rules.maxLength} characters.`;
    }
    return "";
  };

  for (let index = 0; index < projects.length; index += 1) {
    const project = projects[index];
    const label = `Project ${index + 1}`;
    if (!project.title)
      return { error: `${label}: project description is required.` };
    if (project.title.length > MAX_PROJECT_DESCRIPTION_LENGTH) {
      return {
        error: `${label}: project description cannot exceed ${MAX_PROJECT_DESCRIPTION_LENGTH} characters.`,
      };
    }
    if (!project.objectiveItems.length) {
      return { error: `${label}: add at least one objective.` };
    }
    const objectiveLimitError = checkListLimits(
      project.objectiveItems,
      "Objectives",
      PLAN_LIST_RULES.objectiveItems,
    );
    if (objectiveLimitError) {
      return { error: `${label}: ${objectiveLimitError}` };
    }
    const activityLimitError = checkListLimits(
      project.activityItems,
      "Activities / strategies",
      PLAN_LIST_RULES.activityItems,
    );
    if (activityLimitError) {
      return { error: `${label}: ${activityLimitError}` };
    }
    const targetLimitError = checkListLimits(
      project.targetGroups,
      "Target groups",
      PLAN_LIST_RULES.targetGroups,
    );
    if (targetLimitError) {
      return { error: `${label}: ${targetLimitError}` };
    }
    const successLimitError = checkListLimits(
      project.successIndicators,
      "Success indicators",
      PLAN_LIST_RULES.successIndicators,
    );
    if (successLimitError) {
      return { error: `${label}: ${successLimitError}` };
    }
    if (!project.timeFrameStart) {
      return { error: `${label}: start date is required.` };
    }
    if (!isValidPlanDate(project.timeFrameStart)) {
      return { error: `${label}: start date is invalid.` };
    }
    if (project.timeFrameEnd) {
      if (!isValidPlanDate(project.timeFrameEnd)) {
        return { error: `${label}: end date is invalid.` };
      }
      if (project.timeFrameEnd < project.timeFrameStart) {
        return {
          error: `${label}: end date must be on or after the start date.`,
        };
      }
    }
    if (!project.budgetItems.length) {
      return { error: `${label}: add at least one budget item.` };
    }
    if (project.budgetItems.length > MAX_BUDGET_ITEMS) {
      return {
        error: `${label}: budget items cannot exceed ${MAX_BUDGET_ITEMS} entries.`,
      };
    }
    for (const budgetItem of project.budgetItems) {
      if (!budgetItem.description) {
        return {
          error: `${label}: every budget item needs a description.`,
        };
      }
      if (budgetItem.description.length > MAX_BUDGET_DESCRIPTION_LENGTH) {
        return {
          error: `${label}: budget descriptions cannot exceed ${MAX_BUDGET_DESCRIPTION_LENGTH} characters.`,
        };
      }
      if (!Number.isFinite(budgetItem.amount) || budgetItem.amount < 0) {
        return {
          error: `${label}: budget amounts must be zero or more.`,
        };
      }
    }
    if (!project.responsiblePersons.length) {
      return { error: `${label}: responsible person is required.` };
    }
    const responsibleLimitError = checkListLimits(
      project.responsiblePersons,
      "Responsible persons",
      PLAN_LIST_RULES.responsiblePersons,
    );
    if (responsibleLimitError) {
      return { error: `${label}: ${responsibleLimitError}` };
    }
  }

  return { data: { vision, mission, backgrounder, projects } };
};

const PLAN_REVIEW_FIELDS = [
  "presidentReview",
  "adviserReview",
  "deanReview",
  "directorReview",
  "ovpsasReview",
];

const toPlainDocumentValue = (value) =>
  value && typeof value.toObject === "function" ? value.toObject() : value;

// Compare only the content of a plan project. Approval metadata and the
// subdocument id are deliberately excluded so a locked project cannot be
// changed by editing those fields.
const planProjectSignature = (project) => {
  const { _id, ...content } = normalizePlanProject(project || {});
  return JSON.stringify(content);
};

const snapshotApprovedVersion = (document) => {
  const snapshot = {
    title: document.title,
    plan: toPlainDocumentValue(document.plan),
    totalBudget: Number(document.totalBudget || 0),
    approvedAt: document.approvedAt,
    approvedBy: document.approvedBy,
    preparedBy: toPlainDocumentValue(document.preparedBy),
  };
  PLAN_REVIEW_FIELDS.forEach((field) => {
    snapshot[field] = toPlainDocumentValue(document[field]);
  });
  return snapshot;
};

// Restores the exact previously approved state. Used when a rejected project
// batch is discarded.
const restoreApprovedSnapshot = (document) => {
  const snapshot = document.approvedSnapshot;
  if (!snapshot) return false;

  document.plan = toPlainDocumentValue(snapshot.plan);
  document.totalBudget = Number(snapshot.totalBudget || 0);
  if (snapshot.title) document.title = snapshot.title;
  document.approvedAt = snapshot.approvedAt;
  document.approvedBy = snapshot.approvedBy;
  document.preparedBy =
    toPlainDocumentValue(snapshot.preparedBy) || document.preparedBy;
  PLAN_REVIEW_FIELDS.forEach((field) => {
    document[field] = toPlainDocumentValue(snapshot[field]);
  });
  document.status = "Approved";
  document.approvedSnapshot = undefined;
  return true;
};

const markAllProjectsApproved = (document) => {
  (document.plan?.projects || []).forEach((project) => {
    project.approvalStatus = "Approved";
  });
};

const markAddedBatchStatus = (document, status) => {
  const lockedCount = Number(document.lockedProjectCount || 0);
  (document.plan?.projects || []).forEach((project, index) => {
    if (index >= lockedCount) project.approvalStatus = status;
  });
};

// Rebuilds the projects array for an approved plan. The first lockedCount
// projects must match the stored content exactly; only projects after that
// point may be added, edited, or removed.
const buildAddedProjects = ({
  existingProjects = [],
  submittedProjects = [],
  lockedCount = 0,
  user,
  batchStatus = "Pending",
}) => {
  if (!submittedProjects.length || submittedProjects.length <= lockedCount) {
    return { error: "Add at least one new project before submitting." };
  }

  const now = new Date();
  const existingList = existingProjects.map(toPlainDocumentValue);
  const editableById = new Map();
  existingList.forEach((project, index) => {
    if (index >= lockedCount && project?._id) {
      editableById.set(String(project._id), project);
    }
  });
  const usedEditableIds = new Set();
  const projects = [];

  for (let index = 0; index < submittedProjects.length; index += 1) {
    const submitted = submittedProjects[index];
    const normalized = normalizePlanProject(submitted || {});
    const { _id: submittedId, ...content } = normalized;

    if (index < lockedCount) {
      const existing = existingList[index];
      if (
        !existing ||
        planProjectSignature(existing) !== planProjectSignature(submitted)
      ) {
        return { error: "Approved projects cannot be edited or removed." };
      }
      projects.push({
        ...content,
        _id: existing._id,
        addedAfterApproval: Boolean(existing.addedAfterApproval),
        addedAt: existing.addedAt,
        addedBy: existing.addedBy,
        approvalStatus: "Approved",
      });
      continue;
    }

    const existingEditable =
      submittedId && !usedEditableIds.has(String(submittedId))
        ? editableById.get(String(submittedId))
        : null;

    if (existingEditable) {
      usedEditableIds.add(String(submittedId));
      projects.push({
        ...content,
        _id: existingEditable._id,
        addedAfterApproval: true,
        addedAt: existingEditable.addedAt || now,
        addedBy: existingEditable.addedBy || user?._id,
        approvalStatus: batchStatus,
      });
    } else {
      projects.push({
        ...content,
        addedAfterApproval: true,
        addedAt: now,
        addedBy: user?._id,
        approvalStatus: batchStatus,
      });
    }
  }

  return { projects };
};

const shapeApprovedSnapshot = (document) => {
  const snapshot = document.approvedSnapshot || {};
  return {
    _id: document._id,
    title: snapshot.title || document.title,
    documentType: document.documentType,
    schoolYear: document.schoolYear,
    plan: toPlainDocumentValue(snapshot.plan) || {
      vision: "",
      mission: "",
      backgrounder: "",
      projects: [],
    },
    totalBudget: Number(snapshot.totalBudget || 0),
    approvedAt: snapshot.approvedAt,
    approvedBy: snapshot.approvedBy,
    status: "Approved",
    isPreviousApprovedVersion: true,
  };
};

// Drafts keep the Organization Plan editable before it is submitted. Only the
// metadata is required; sections and projects may still be empty.
const validateDraftFields = ({ documentType, title, schoolYear, plan }) => {
  const normalizedType = normalizeDocumentType(documentType);
  const normalizedTitle =
    String(title || "").trim() || "Untitled Organization Plan";
  const normalizedSchoolYear = String(schoolYear || "").trim();

  if (!DOCUMENT_TYPES.includes(normalizedType)) {
    return { error: "Select Annual Report or Organization Plan." };
  }
  if (normalizedType !== "Activity Plan") {
    return { error: "Drafts are only available for Organization Plans." };
  }
  if (normalizedTitle.length > 150) {
    return { error: "Title cannot exceed 150 characters." };
  }
  if (!isValidSchoolYear(normalizedSchoolYear)) {
    return {
      error:
        "School year must use consecutive years in YYYY-YYYY format, for example 2026-2027.",
    };
  }

  const projects = Array.isArray(plan?.projects) ? plan.projects : [];
  return {
    data: {
      documentType: normalizedType,
      title: normalizedTitle,
      schoolYear: normalizedSchoolYear,
      plan: {
        vision: String(plan?.vision || "").trim(),
        mission: String(plan?.mission || "").trim(),
        backgrounder: String(plan?.backgrounder || "").trim(),
        projects: projects.map(normalizePlanProject),
      },
    },
  };
};

const validateFields = ({ documentType, title, schoolYear, semester, plan }) => {
  const normalizedType = normalizeDocumentType(documentType);
  const normalizedTitle = String(title || "").trim();
  const normalizedSchoolYear = String(schoolYear || "").trim();
  const normalizedSemester = String(semester || "").trim();

  if (!DOCUMENT_TYPES.includes(normalizedType)) {
    return { error: "Select Annual Report or Organization Plan." };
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
  if (
    normalizedType === "Annual Report" &&
    !SEMESTERS.includes(normalizedSemester)
  ) {
    return { error: "Select a valid semester." };
  }

  const planValidation = validatePlan(normalizedType, plan);
  if (planValidation.error) return { error: planValidation.error };

  const data = {
    documentType: normalizedType,
    title: normalizedTitle,
    schoolYear: normalizedSchoolYear,
  };
  if (normalizedType === "Annual Report") {
    data.semester = normalizedSemester;
  }
  if (normalizedType === "Activity Plan") {
    data.plan = planValidation.data;
  }

  return { data };
};

const populateDocument = (query) =>
  query
    .populate("org", "name acronym college")
    .populate("createdBy", "name email role")
    .populate("presidentReview.reviewedBy", "name email role")
    .populate("adviserReview.reviewedBy", "name email role")
    .populate("deanReview.reviewedBy", "name email role")
    .populate("directorReview.reviewedBy", "name email role")
    .populate("ovpsasReview.reviewedBy", "name email role")
    .populate("approvedBy", "name email role");

const populateSavedDocument = (document) =>
  document.populate([
    { path: "org", select: "name acronym college" },
    { path: "createdBy", select: "name email role" },
    { path: "presidentReview.reviewedBy", select: "name email role" },
    { path: "adviserReview.reviewedBy", select: "name email role" },
    { path: "deanReview.reviewedBy", select: "name email role" },
    { path: "directorReview.reviewedBy", select: "name email role" },
    { path: "ovpsasReview.reviewedBy", select: "name email role" },
    { path: "approvedBy", select: "name email role" },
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
  const files = req.files || {};
  const attachmentFiles = files.attachments || [];
  const photoFiles = files.accomplishmentPhotos || [];
  const rosterFiles = files.rosterPhotos || [];
  const newAttachments = uploadedAttachments(attachmentFiles);
  const uploadedFiles = [
    ...newAttachments,
    ...photoFiles.map(fileMetadata),
    ...rosterFiles.map(fileMetadata),
  ];

  try {
    if (!ensureOrganizationContext(req, res)) {
      removeFiles(uploadedFiles);
      return undefined;
    }

    const activePeriod = await getCurrentAcademicPeriod();
    const plan = parseJsonObject(req.body.plan);
    const requestedType = normalizeDocumentType(req.body.documentType);
    const requestedAction = String(req.body.action || "")
      .trim()
      .toLowerCase();
    const saveAsDraft = requestedAction === "draft";
    const period = resolveDocumentPeriod(requestedType, req.body, activePeriod);
    const validation = saveAsDraft
      ? validateDraftFields({
          ...req.body,
          plan,
          schoolYear: period.academicYear,
          semester: period.semester,
        })
      : validateFields({
          ...req.body,
          plan,
          schoolYear: period.academicYear,
          semester: period.semester,
        });
    if (validation.error) {
      removeFiles(uploadedFiles);
      return res
        .status(400)
        .json({ success: false, message: validation.error });
    }

    if (!canSubmitDocument(req.user.role, validation.data.documentType)) {
      removeFiles(uploadedFiles);
      return res.status(403).json({
        success: false,
        message:
          validation.data.documentType === "Activity Plan"
            ? "Only the secretary and the organization president can submit an Organization Plan."
            : "Your account cannot submit this organization document.",
      });
    }

    const accomplishment =
      validation.data.documentType === "Annual Report"
        ? buildAccomplishmentPayload({
            body: req.body,
            photoFiles,
            rosterFiles,
          })
        : undefined;
    if (accomplishment) {
      accomplishment.period = {
        academicYear: period.academicYear,
        semester: period.semester,
      };
    }
    const hasAccomplishmentContent = Boolean(
      String(accomplishment?.narrative?.introduction || "").trim() ||
        accomplishment?.narrative?.highlights ||
        (accomplishment?.photos || []).length ||
        (accomplishment?.rosterPhotos || []).length,
    );

    if (validation.data.documentType === "Activity Plan") {
      const existingPlan = await OrganizationDocument.findOne({
        org: req.user.organization,
        documentType: "Activity Plan",
        schoolYear: activePeriod.academicYear,
      }).select("_id title status createdBy projectsLockedAt approvedSnapshot");
      if (
        existingPlan &&
        (existingPlan.status !== "Rejected" ||
          existingPlan.projectsLockedAt ||
          existingPlan.approvedSnapshot)
      ) {
        removeFiles(uploadedFiles);
        const isOtherOfficersDraft =
          existingPlan.status === "Draft" &&
          String(existingPlan.createdBy || "") !== String(req.user._id);
        const isLockedPlan = Boolean(
          existingPlan.projectsLockedAt || existingPlan.approvedSnapshot,
        );
        return res.status(409).json({
          success: false,
          message: isOtherOfficersDraft
            ? `An unfinished draft for AY ${activePeriod.academicYear} is being prepared by another officer. Ask them to continue or delete it.`
            : isLockedPlan
              ? `An approved Organization Plan for AY ${activePeriod.academicYear} already exists. Add a project to it instead of creating a new plan.`
              : `An Organization Plan for AY ${activePeriod.academicYear} already exists. Edit or delete the current submission instead.`,
        });
      }
    }

    if (
      validation.data.documentType !== "Activity Plan" &&
      !newAttachments.length &&
      !hasAccomplishmentContent
    ) {
      removeFiles(uploadedFiles);
      return res.status(400).json({
        success: false,
        message:
          "Attach at least one document or generate the accomplishment report before submitting.",
      });
    }

    const initialStatus = saveAsDraft
      ? "Draft"
      : getInitialStatus(validation.data.documentType, req.user.role);
    const document = await OrganizationDocument.create({
      ...validation.data,
      ...getDocumentPeriodFilter(validation.data.documentType, period),
      org: req.user.organization,
      createdBy: req.user._id,
      ...(validation.data.documentType === "Activity Plan"
        ? { preparedBy: buildPreparedBy(req.user) }
        : {}),
      ...(accomplishment ? { accomplishment } : {}),
      status: initialStatus,
      attachments: newAttachments,
    });
    await populateSavedDocument(document);

    await markDocumentSeen(req.user._id, document);
    return res.status(201).json({
      success: true,
      message: saveAsDraft
        ? `${documentTypeLabel(document.documentType)} draft saved.`
        : initialStatus === "Pending President Review"
          ? `${documentTypeLabel(document.documentType)} submitted for organization president review.`
          : `${documentTypeLabel(document.documentType)} submitted for faculty adviser validation.`,
      data: document,
    });
  } catch (error) {
    removeFiles(uploadedFiles);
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
    const isGlobalReviewer = GLOBAL_REVIEWER_ROLES.includes(req.user.role);
    if (!isGlobalReviewer && !ensureOrganizationContext(req, res)) {
      return undefined;
    }

    const activePeriod = await getCurrentAcademicPeriod();
    const requestedYear = String(req.query.academicYear || "").trim();
    const requestedSemester = String(req.query.semester || "").trim();
    const filterPeriod =
      requestedYear && SEMESTERS.includes(requestedSemester)
        ? { academicYear: requestedYear, semester: requestedSemester }
        : activePeriod;
    const documentType = normalizeDocumentType(req.query.documentType);
    if (req.query.documentType && !documentType) {
      return res.status(400).json({
        success: false,
        message: "Invalid document type filter.",
      });
    }

    const query = {
      ...(isGlobalReviewer ? {} : { org: req.user.organization }),
    };
    if (documentType) {
      // Accomplishment Reports keep their own semester, and the workspace also
      // lists reports prepared for earlier periods. An explicit period filter
      // narrows them to the selected archived period.
      if (documentType === "Annual Report") {
        if (requestedYear && SEMESTERS.includes(requestedSemester)) {
          query.schoolYear = filterPeriod.academicYear;
          query.semester = filterPeriod.semester;
        }
      } else {
        Object.assign(
          query,
          getDocumentPeriodFilter(documentType, filterPeriod),
        );
      }
      query.documentType = documentType;
    } else {
      query.schoolYear = filterPeriod.academicYear;
      query.$or = [
        { documentType: "Activity Plan" },
        { documentType: "Annual Report", semester: filterPeriod.semester },
      ];
    }

    // Global reviewers can narrow the directory to a single college.
    const requestedCollege = req.query.college
      ? String(req.query.college).trim()
      : "";
    if (isGlobalReviewer && requestedCollege) {
      const orgIds = await Organization.find({ college: requestedCollege })
        .select("_id")
        .lean();
      query.org = { $in: orgIds.map((organization) => organization._id) };
    }

    if (req.user.role === "admin") {
      query.status = { $in: ["Pending OVPSAS Review", "Approved", "Rejected"] };
    } else if (req.user.role === "director") {
      query.status = {
        $in: [
          "Pending Director Review",
          "Pending OVPSAS Review",
          "Approved",
          "Rejected",
        ],
      };
    } else if (["secretary", "org_admin"].includes(req.user.role)) {
      // Drafts are private to the officer who created them. Submitted records
      // stay visible to the whole organization.
      const draftFilter = {
        $or: [
          { status: { $ne: "Draft" } },
          { status: "Draft", createdBy: req.user._id },
        ],
      };
      query.$and = [
        ...(Array.isArray(query.$and)
          ? query.$and
          : query.$and
            ? [query.$and]
            : []),
        draftFilter,
      ];
    } else {
      query.status = { $ne: "Draft" };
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
  const files = req.files || {};
  const newAttachments = uploadedAttachments(files.attachments || []);
  const photoFiles = files.accomplishmentPhotos || [];
  const rosterFiles = files.rosterPhotos || [];
  const uploadedFiles = [
    ...newAttachments,
    ...photoFiles.map(fileMetadata),
    ...rosterFiles.map(fileMetadata),
  ];

  try {
    if (!ensureOrganizationContext(req, res)) {
      removeFiles(uploadedFiles);
      return undefined;
    }

    const document = await OrganizationDocument.findOne({
      _id: req.params.id,
      org: req.user.organization,
    });

    if (!document) {
      removeFiles(uploadedFiles);
      return res.status(404).json({
        success: false,
        message: "Organization document not found.",
      });
    }

    if (!canSubmitDocument(req.user.role, document.documentType)) {
      removeFiles(uploadedFiles);
      return res.status(403).json({
        success: false,
        message:
          document.documentType === "Activity Plan"
            ? "Only the secretary and the organization president can edit an Organization Plan."
            : "Your account cannot edit this organization document.",
      });
    }

    const requestedAction = String(req.body.action || "")
      .trim()
      .toLowerCase();
    const isActivityPlan = document.documentType === "Activity Plan";
    const isApprovedPlan = isActivityPlan && document.status === "Approved";
    const isLockedPlan =
      isActivityPlan &&
      (Boolean(document.projectsLockedAt) ||
        isApprovedPlan ||
        Boolean(document.approvedSnapshot));
    const canEditLockedPlan =
      isLockedPlan &&
      (isApprovedPlan ||
        document.status === "Rejected" ||
        document.status.startsWith("Pending "));

    if (!OPEN_STATUSES.includes(document.status) && !canEditLockedPlan) {
      removeFiles(uploadedFiles);
      return res.status(409).json({
        success: false,
        message:
          "Only drafts, submissions still awaiting their first reviewers, or rejected submissions can be edited.",
      });
    }

    if (isLockedPlan) {
      if (!["add-projects", "discard"].includes(requestedAction)) {
        removeFiles(uploadedFiles);
        return res.status(409).json({
          success: false,
          message:
            "An approved Organization Plan can only be changed by adding a new project.",
        });
      }
      if (
        requestedAction === "discard" &&
        (document.status !== "Rejected" || !document.approvedSnapshot)
      ) {
        removeFiles(uploadedFiles);
        return res.status(409).json({
          success: false,
          message: "Only a rejected new project can be discarded.",
        });
      }
    }

    const saveAsDraft = requestedAction === "draft";
    if (saveAsDraft && document.status !== "Draft") {
      removeFiles(uploadedFiles);
      return res.status(409).json({
        success: false,
        message: "Draft save is only available for draft submissions.",
      });
    }

    if (isLockedPlan && requestedAction === "discard") {
      const discardPeriod = await getCurrentAcademicPeriod();
      if (discardPeriod.academicYear !== document.schoolYear) {
        removeFiles(uploadedFiles);
        return res.status(409).json({
          success: false,
          message: `This Organization Plan is for AY ${document.schoolYear} and can no longer be changed.`,
        });
      }
      restoreApprovedSnapshot(document);
      await document.save();
      await populateSavedDocument(document);
      removeFiles(uploadedFiles);
      await markDocumentSeen(req.user._id, document);
      return res.json({
        success: true,
        message:
          "New project removed. The previously approved Organization Plan is back in effect.",
        data: document,
      });
    }

    const activePeriod = await getCurrentAcademicPeriod();
    const period = resolveDocumentPeriod(
      document.documentType,
      req.body,
      activePeriod,
    );
    const candidate = {
      documentType: document.documentType,
      title: document.title,
      schoolYear: period.academicYear,
      semester: period.semester,
      plan:
        document.documentType === "Activity Plan"
          ? Object.prototype.hasOwnProperty.call(req.body, "plan")
            ? parseJsonObject(req.body.plan)
            : document.plan
          : undefined,
    };
    editableFields.forEach((field) => {
      if (Object.prototype.hasOwnProperty.call(req.body, field)) {
        candidate[field] = req.body[field];
      }
    });
    const validation = saveAsDraft
      ? validateDraftFields(candidate)
      : validateFields(candidate);
    if (validation.error) {
      removeFiles(uploadedFiles);
      return res
        .status(400)
        .json({ success: false, message: validation.error });
    }

    if (isLockedPlan) {
      const sameText = (left, right) =>
        String(left || "").trim() === String(right || "").trim();
      const storedPlan = document.plan || {};
      if (
        !sameText(validation.data.title, document.title) ||
        !sameText(validation.data.plan?.vision, storedPlan.vision) ||
        !sameText(validation.data.plan?.mission, storedPlan.mission) ||
        !sameText(validation.data.plan?.backgrounder, storedPlan.backgrounder)
      ) {
        removeFiles(uploadedFiles);
        return res.status(409).json({
          success: false,
          message:
            "Only new projects can be added to an approved Organization Plan. Existing details cannot be changed.",
        });
      }
      if (period.academicYear !== document.schoolYear) {
        removeFiles(uploadedFiles);
        return res.status(409).json({
          success: false,
          message: `This Organization Plan is for AY ${document.schoolYear} and can no longer be changed.`,
        });
      }

      if (!document.projectsLockedAt) {
        document.projectsLockedAt = document.approvedAt || new Date();
        const snapshotCount =
          document.approvedSnapshot?.plan?.projects?.length || 0;
        document.lockedProjectCount = snapshotCount
          ? snapshotCount
          : (document.plan?.projects || []).length;
      }
      if (isApprovedPlan) {
        document.approvedSnapshot = snapshotApprovedVersion(document);
        document.lockedProjectCount = (document.plan?.projects || []).length;
      }
      if (!Number(document.lockedProjectCount || 0)) {
        const snapshotCount =
          document.approvedSnapshot?.plan?.projects?.length || 0;
        if (snapshotCount) document.lockedProjectCount = snapshotCount;
      }

      const added = buildAddedProjects({
        existingProjects: document.plan?.projects || [],
        submittedProjects: validation.data.plan?.projects || [],
        lockedCount: Number(document.lockedProjectCount || 0),
        user: req.user,
        batchStatus: "Pending",
      });
      if (added.error) {
        removeFiles(uploadedFiles);
        return res.status(409).json({
          success: false,
          message: added.error,
        });
      }
      validation.data.plan.projects = added.projects;
    }

    const accomplishment =
      document.documentType === "Annual Report"
        ? buildAccomplishmentPayload({
            body: req.body,
            photoFiles,
            rosterFiles,
            existing: document.accomplishment,
          })
        : undefined;
    if (accomplishment) {
      accomplishment.period = {
        academicYear: period.academicYear,
        semester: period.semester,
      };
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
    const attachmentsRequired = document.documentType !== "Activity Plan";
    const hasAccomplishmentContent = Boolean(
      String(
        (accomplishment || document.accomplishment)?.narrative?.introduction ||
          "",
      ).trim() ||
        ((accomplishment || document.accomplishment)?.photos || []).length ||
        ((accomplishment || document.accomplishment)?.rosterPhotos || [])
          .length,
    );
    if (
      (attachmentsRequired && attachmentCount < 1 && !hasAccomplishmentContent) ||
      attachmentCount > MAX_DOCUMENT_FILES
    ) {
      removeFiles(uploadedFiles);
      return res.status(400).json({
        success: false,
        message:
          attachmentsRequired && attachmentCount < 1
            ? "Attach at least one document or generate the accomplishment report content."
            : `A submission can contain at most ${MAX_DOCUMENT_FILES} attachments.`,
      });
    }

    const removedAttachments = document.attachments.filter(
      (attachment) =>
        !retainedAttachments.some(
          (retained) => String(retained._id) === String(attachment._id),
        ),
    );

    const previousPhotos = (document.accomplishment?.photos || []).map(
      (photo) => ({ ...photo.toObject?.(), _id: String(photo._id), filename: photo.filename }),
    );
    const previousRosterPhotos = (
      document.accomplishment?.rosterPhotos || []
    ).map((photo) => ({ ...photo.toObject?.(), _id: String(photo._id), filename: photo.filename }));

    const isDraft = document.status === "Draft";
    const isResubmission = document.status === "Rejected";
    Object.assign(
      document,
      validation.data,
      getDocumentPeriodFilter(document.documentType, period),
    );
    document.attachments = [...retainedAttachments, ...newAttachments];
    if (accomplishment) {
      document.accomplishment = accomplishment;
    }
    if (saveAsDraft) {
      document.status = "Draft";
      if (document.documentType === "Activity Plan") {
        document.preparedBy = buildPreparedBy(req.user);
      }
    } else if (isLockedPlan) {
      document.status = getInitialStatus(document.documentType, req.user.role);
      document.preparedBy = buildPreparedBy(req.user);
      document.presidentReview = undefined;
      document.adviserReview = undefined;
      document.deanReview = undefined;
      document.directorReview = undefined;
      document.ovpsasReview = undefined;
      document.approvedAt = undefined;
      document.approvedBy = undefined;
    } else if (isDraft || isResubmission) {
      document.status = getInitialStatus(document.documentType, req.user.role);
      if (document.documentType === "Activity Plan") {
        document.preparedBy = buildPreparedBy(req.user);
      }
      document.presidentReview = undefined;
      document.adviserReview = undefined;
      document.deanReview = undefined;
      document.directorReview = undefined;
      document.ovpsasReview = undefined;
      document.approvedAt = undefined;
      document.approvedBy = undefined;
    }
    await document.save();
    removeFiles(removedAttachments);
    if (accomplishment) {
      const keptPhotoIds = new Set(
        (accomplishment.photos || []).map((photo) => String(photo._id || "")),
      );
      const keptRosterPhotoIds = new Set(
        (accomplishment.rosterPhotos || []).map((photo) =>
          String(photo._id || ""),
        ),
      );
      removeFiles(
        previousPhotos.filter((photo) => !keptPhotoIds.has(photo._id)),
      );
      removeFiles(
        previousRosterPhotos.filter(
          (photo) => !keptRosterPhotoIds.has(photo._id),
        ),
      );
    }
    await populateSavedDocument(document);

    await markDocumentSeen(req.user._id, document);
    return res.json({
      success: true,
      message: saveAsDraft
        ? `${documentTypeLabel(document.documentType)} draft saved.`
        : isLockedPlan
          ? `${documentTypeLabel(document.documentType)} new project submitted for review.`
          : isDraft
            ? `${documentTypeLabel(document.documentType)} submitted for review.`
            : isResubmission
              ? `${documentTypeLabel(document.documentType)} revised and resubmitted for review.`
              : `${documentTypeLabel(document.documentType)} updated successfully.`,
      data: document,
    });
  } catch (error) {
    removeFiles(uploadedFiles);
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
    const isGlobalReviewer = GLOBAL_REVIEWER_ROLES.includes(req.user.role);
    if (!isGlobalReviewer && !ensureOrganizationContext(req, res)) {
      return undefined;
    }

    const query = { _id: req.params.id };
    if (!isGlobalReviewer) query.org = req.user.organization;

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
        message: `${rule.reviewerLabel} does not review ${documentTypeLabel(document.documentType).toLowerCase()} submissions.`,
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
    if (document.status === "Approved") {
      document.approvedAt = new Date();
      document.approvedBy = req.user._id;
      if (document.documentType === "Activity Plan") {
        markAllProjectsApproved(document);
        document.projectsLockedAt =
          document.projectsLockedAt || document.approvedAt;
        document.lockedProjectCount =
          (document.plan?.projects || []).length;
        document.approvedSnapshot = undefined;
      }
    } else if (
      document.status === "Rejected" &&
      document.documentType === "Activity Plan" &&
      document.approvedSnapshot
    ) {
      markAddedBatchStatus(document, "Rejected");
    }
    await document.save();
    await populateSavedDocument(document);

    await markDocumentSeen(req.user._id, document);
    const message =
      decision === "Rejected"
        ? `${documentTypeLabel(document.documentType)} rejected by the ${rule.reviewerLabel}.`
        : req.user.role === "admin"
          ? `${documentTypeLabel(document.documentType)} received final OVPSAS approval.`
          : `${documentTypeLabel(document.documentType)} approved and forwarded to the ${nextReviewerLabel}.`;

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
    if (!canSubmitDocument(req.user.role, document.documentType)) {
      return res.status(403).json({
        success: false,
        message:
          document.documentType === "Activity Plan"
            ? "Only the secretary and the organization president can delete an Organization Plan."
            : "Your account cannot delete this organization document.",
      });
    }
    if (document.projectsLockedAt || document.approvedSnapshot) {
      return res.status(409).json({
        success: false,
        message:
          "An approved Organization Plan cannot be deleted. Add a project instead.",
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
      message: `${documentTypeLabel(document.documentType)} deleted successfully.`,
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

// The approved Organization Plan for an academic year unlocks meetings and
// resolutions for that organization.
const getApprovedOrganizationPlan = async (organizationId, academicYear) => {
  if (!organizationId || !academicYear) return null;
  const approved = await OrganizationDocument.findOne({
    org: organizationId,
    documentType: "Activity Plan",
    schoolYear: academicYear,
    status: "Approved",
  })
    .sort({ approvedAt: -1, updatedAt: -1 })
    .populate("approvedBy", "name email role")
    .lean();
  if (approved) return approved;

  // While a newly added project batch is under review or was rejected, the
  // organization keeps using the last approved version.
  const snapshot = await OrganizationDocument.findOne({
    org: organizationId,
    documentType: "Activity Plan",
    schoolYear: academicYear,
    approvedSnapshot: { $exists: true, $ne: null },
  })
    .sort({ "approvedSnapshot.approvedAt": -1, updatedAt: -1 })
    .lean();
  return snapshot ? shapeApprovedSnapshot(snapshot) : null;
};

const getPlanProjectBudget = (project = {}) => {
  const stored = Number(project.budgetAmount || 0);
  if (stored > 0) return stored;
  return Array.isArray(project.budgetItems)
    ? project.budgetItems.reduce(
        (sum, item) => sum + Number(item?.amount || 0),
        0,
      )
    : 0;
};

const summarizeAccomplishmentFinancials = async (organizationId, period) => {
  const periodFilter = {
    academicYear: period.academicYear,
    semester: period.semester,
  };
  const [fees, expenses] = await Promise.all([
    Fee.find({ org: organizationId, ...periodFilter })
      .select("amount expectedCollection targetMembers targetMemberCount")
      .lean(),
    Transaction.find({
      organization: organizationId,
      type: "expense",
      status: "Approved",
      ...periodFilter,
    })
      .select("amount")
      .lean(),
  ]);

  const feeIds = fees.map((fee) => fee._id);
  let totalCollected = 0;
  if (feeIds.length) {
    const feeIdSet = new Set(feeIds.map(String));
    const payments = await Payment.find({
      status: "VERIFIED",
      $or: [{ fee: { $in: feeIds } }, { "feeAllocations.fee": { $in: feeIds } }],
    })
      .select("fee feeAllocations claimedAmount status")
      .lean();

    payments.forEach((payment) => {
      getPaymentFeeAllocations(payment).forEach((allocation) => {
        if (feeIdSet.has(String(allocation.fee))) {
          totalCollected += Number(allocation.amount || 0);
        }
      });
    });
  }

  const totalExpected = fees.reduce((sum, fee) => {
    const stored = Number(fee.expectedCollection || 0);
    if (stored > 0) return sum + stored;
    return (
      sum +
      (fee.targetMembers || []).length * Number(fee.amount || 0)
    );
  }, 0);
  const totalDisbursed = expenses.reduce(
    (sum, expense) => sum + Number(expense.amount || 0),
    0,
  );

  return {
    totalExpected,
    totalCollected,
    totalDisbursed,
    available: Math.max(0, totalCollected - totalDisbursed),
  };
};

const getAccomplishmentDraft = async (req, res) => {
  try {
    if (!ensureOrganizationContext(req, res)) return undefined;

    const activePeriod = await getCurrentAcademicPeriod();
    const academicYear = String(
      req.query.academicYear || activePeriod.academicYear,
    ).trim();
    const semester = String(
      req.query.semester || activePeriod.semester,
    ).trim();

    if (!isValidSchoolYear(academicYear)) {
      return res.status(400).json({
        success: false,
        message:
          "Academic year must use consecutive years in YYYY-YYYY format.",
      });
    }
    if (!SEMESTERS.includes(semester)) {
      return res.status(400).json({
        success: false,
        message: "Select a valid semester.",
      });
    }

    const period = { academicYear, semester };
    const dateRange = getAcademicPeriodDateRange(period);
    const organization = await Organization.findById(req.user.organization)
      .select("name acronym college")
      .lean();
    const plan = await getApprovedOrganizationPlan(
      req.user.organization,
      academicYear,
    );

    const meetingQuery = { organization: req.user.organization };
    const eventQuery = { org: req.user.organization };
    const resolutionQuery = {
      org: req.user.organization,
      status: "Adopted",
    };
    if (dateRange) {
      meetingQuery.startDateTime = {
        $gte: dateRange.start,
        $lt: dateRange.end,
      };
      eventQuery.startDateTime = {
        $gte: dateRange.start,
        $lt: dateRange.end,
      };
      resolutionQuery.adoptedAt = {
        $gte: dateRange.start,
        $lt: dateRange.end,
      };
    }

    const [meetings, events, resolutions] = await Promise.all([
      Meeting.find(meetingQuery)
        .select(
          "title description startDateTime endDateTime venue audience plan attendance joins",
        )
        .sort({ startDateTime: 1 })
        .lean(),
      Event.find(eventQuery)
        .select(
          "title category description startDateTime endDateTime venue targetAudience expectedAttendees resolution",
        )
        .sort({ startDateTime: 1 })
        .lean(),
      Resolution.find(resolutionQuery)
        .select("resolutionNumber title subject plan adoptedAt status")
        .sort({ adoptedAt: 1, createdAt: 1 })
        .lean(),
    ]);

    const attendanceByEvent = new Map();
    if (events.length) {
      const rows = await EventAttendance.aggregate([
        { $match: { event: { $in: events.map((event) => event._id) } } },
        {
          $group: {
            _id: { event: "$event", status: "$status" },
            count: { $sum: 1 },
          },
        },
      ]);
      rows.forEach((row) => {
        const key = String(row._id.event);
        const bucket = attendanceByEvent.get(key) || {
          present: 0,
          joined: 0,
        };
        if (row._id.status === "Present") bucket.present += row.count;
        bucket.joined += row.count;
        attendanceByEvent.set(key, bucket);
      });
    }

    const resolutionById = new Map(
      resolutions.map((resolution) => [String(resolution._id), resolution]),
    );

    const planProjects = Array.isArray(plan?.plan?.projects)
      ? plan.plan.projects
      : [];
    const projects = planProjects.map((project) => {
      const key = String(project._id || project.title || "");
      return {
        key,
        programService: String(project.programService || "").trim(),
        title: String(project.title || "").trim(),
        objectives: String(project.objectives || "").trim(),
        objectiveItems: (project.objectiveItems || []).map(String),
        targetGroup: String(project.targetGroup || "").trim(),
        targetGroups: (project.targetGroups || []).map(String),
        activities: String(project.activities || "").trim(),
        activityItems: (project.activityItems || []).map(String),
        timeFrame: String(project.timeFrame || "").trim(),
        successIndicators: (project.successIndicators || []).map(String),
        responsiblePersons: (project.responsiblePersons || []).map(String),
        budget: getPlanProjectBudget(project),
      };
    });
    const projectByKey = new Map(projects.map((project) => [project.key, project]));

    const activityItems = events.map((event) => {
      const resolution = event.resolution
        ? resolutionById.get(String(event.resolution))
        : null;
      const projectKey = resolution?.plan?.projectId
        ? String(resolution.plan.projectId)
        : "";
      const project = projectByKey.get(projectKey) || null;
      const attendance = attendanceByEvent.get(String(event._id)) || {
        present: 0,
        joined: 0,
      };
      return {
        key: `event:${String(event._id)}`,
        projectKey,
        programService:
          project?.programService || resolution?.plan?.programService || "",
        projectTitle:
          project?.title || resolution?.plan?.projectTitle || "",
        title: String(event.title || "").trim(),
        category: String(event.category || "").trim(),
        description: String(event.description || "").trim(),
        date: event.startDateTime,
        dateLabel: formatLongDate(event.startDateTime),
        endDateLabel: formatLongDate(event.endDateTime),
        venue: String(event.venue || "").trim(),
        targetAudience: String(event.targetAudience || "").trim(),
        expectedAttendees: Number(event.expectedAttendees || 0),
        presentCount: attendance.present,
        joinedCount: attendance.joined,
      };
    });

    const meetingItems = meetings.map((meeting) => {
      const projectKey = meeting.plan?.projectId
        ? String(meeting.plan.projectId)
        : "";
      const project = projectByKey.get(projectKey) || null;
      const presentCount = (meeting.attendance || []).filter(
        (entry) => entry.present,
      ).length;
      const invitedCount = Math.max(
        (meeting.attendance || []).length,
        (meeting.joins || []).length,
      );
      return {
        key: `meeting:${String(meeting._id)}`,
        projectKey,
        programService:
          project?.programService || meeting.plan?.programService || "",
        projectTitle: project?.title || meeting.plan?.projectTitle || "",
        title: String(meeting.title || "").trim(),
        description: String(meeting.description || "").trim(),
        date: meeting.startDateTime,
        dateLabel: formatLongDate(meeting.startDateTime),
        venue: String(meeting.venue || "").trim(),
        audience: String(meeting.audience || "").trim(),
        presentCount,
        invitedCount,
      };
    });

    const resolutionItems = resolutions.map((resolution) => {
      const projectKey = resolution.plan?.projectId
        ? String(resolution.plan.projectId)
        : "";
      const project = projectByKey.get(projectKey) || null;
      return {
        key: `resolution:${String(resolution._id)}`,
        projectKey,
        programService:
          project?.programService || resolution.plan?.programService || "",
        projectTitle: project?.title || resolution.plan?.projectTitle || "",
        number: String(resolution.resolutionNumber || "").trim(),
        title: String(resolution.title || "").trim(),
        subject: String(resolution.subject || "").trim(),
        date: resolution.adoptedAt || null,
        dateLabel: formatLongDate(resolution.adoptedAt),
      };
    });

    const financialSummary = await summarizeAccomplishmentFinancials(
      req.user.organization,
      period,
    );
    const totalBudget =
      Number(plan?.totalBudget || 0) ||
      projects.reduce((sum, project) => sum + Number(project.budget || 0), 0);
    const utilization =
      totalBudget > 0
        ? Math.min(
            100,
            Math.round((financialSummary.totalDisbursed / totalBudget) * 100),
          )
        : 0;
    const financials = {
      ...financialSummary,
      totalBudget,
      utilization,
    };

    const programNames = new Set(
      projects.map((project) => project.programService).filter(Boolean),
    );
    const stats = {
      programs: programNames.size,
      projects: projects.length,
      activities: activityItems.length,
      meetings: meetingItems.length,
      resolutions: resolutionItems.length,
      participants:
        activityItems.reduce(
          (sum, activity) => sum + Number(activity.presentCount || 0),
          0,
        ) +
        meetingItems.reduce(
          (sum, meeting) => sum + Number(meeting.presentCount || 0),
          0,
        ),
    };

    const narrative = buildAccomplishmentNarrative({
      organization,
      period,
      plan,
      projects,
      activities: activityItems,
      meetings: meetingItems,
      resolutions: resolutionItems,
      financials,
      stats,
    });

    return res.json({
      success: true,
      data: {
        organization: organization || null,
        period,
        plan: plan
          ? {
              _id: plan._id,
              title: plan.title,
              totalBudget: Number(plan.totalBudget || 0),
              vision: plan.plan?.vision || "",
              mission: plan.plan?.mission || "",
              backgrounder: plan.plan?.backgrounder || "",
            }
          : null,
        projects,
        activities: activityItems,
        meetings: meetingItems,
        resolutions: resolutionItems,
        financials,
        stats,
        narrative,
      },
    });
  } catch (error) {
    console.error("Error generating the accomplishment draft:", error);
    return res.status(500).json({
      success: false,
      message: "Could not generate the accomplishment report draft.",
    });
  }
};

const getOrganizationPlanStatus = async (req, res) => {
  try {
    if (!ensureOrganizationContext(req, res)) return undefined;

    const activePeriod = await getCurrentAcademicPeriod();
    const approvedPlan = await getApprovedOrganizationPlan(
      req.user.organization,
      activePeriod.academicYear,
    );
    const latestFilter = {
      org: req.user.organization,
      documentType: "Activity Plan",
      schoolYear: activePeriod.academicYear,
    };
    if (["secretary", "org_admin"].includes(req.user.role)) {
      latestFilter.$or = [
        { status: { $ne: "Draft" } },
        { status: "Draft", createdBy: req.user._id },
      ];
    } else {
      latestFilter.status = { $ne: "Draft" };
    }
    const latest = await OrganizationDocument.findOne(latestFilter)
      .sort({ createdAt: -1 })
      .select("title status totalBudget createdAt updatedAt approvedAt")
      .lean();

    return res.json({
      success: true,
      data: {
        academicYear: activePeriod.academicYear,
        approved: Boolean(approvedPlan),
        plan: approvedPlan,
        latest: latest || null,
      },
    });
  } catch (error) {
    console.error("Error retrieving organization plan status:", error);
    return res.status(500).json({
      success: false,
      message: "Could not retrieve the organization plan status.",
    });
  }
};

// Vision, mission, and backgrounder rarely change between academic years, so
// the newest plan supplies them for the next one. Each field keeps its own
// source because older plans may not have all three.
const getOrganizationPlanProfile = async (req, res) => {
  try {
    if (!ensureOrganizationContext(req, res)) return undefined;

    const plans = await OrganizationDocument.find({
      org: req.user.organization,
      documentType: "Activity Plan",
      status: { $ne: "Draft" },
    })
      .sort({ schoolYear: -1, createdAt: -1 })
      .limit(5)
      .select("schoolYear plan.vision plan.mission plan.backgrounder")
      .lean();

    const profile = { vision: "", mission: "", backgrounder: "" };
    const sources = {};

    for (const plan of plans) {
      for (const field of ["vision", "mission", "backgrounder"]) {
        if (profile[field]) continue;
        const value = String(plan?.plan?.[field] || "").trim();
        if (value) {
          profile[field] = value;
          sources[field] = String(plan.schoolYear || "");
        }
      }
      if (profile.vision && profile.mission && profile.backgrounder) break;
    }

    return res.json({
      success: true,
      data: {
        ...profile,
        sourceSchoolYear:
          sources.vision || sources.mission || plans[0]?.schoolYear || "",
      },
    });
  } catch (error) {
    console.error("Error retrieving the organization plan profile:", error);
    return res.status(500).json({
      success: false,
      message: "Could not retrieve the saved vision and mission.",
    });
  }
};

module.exports = {
  DOCUMENT_SUBMITTER_ROLES,
  canSubmitDocument,
  REVIEW_RULES,
  REVIEW_CHAINS,
  REVIEWER_STATUS,
  INITIAL_STATUS,
  OPEN_STATUSES,
  GLOBAL_REVIEWER_ROLES,
  getInitialStatus,
  getNextStage,
  normalizeDocumentType,
  isValidSchoolYear,
  getDocumentPeriodFilter,
  resolveDocumentPeriod,
  buildAccomplishmentPayload,
  validateFields,
  validateDraftFields,
  buildAddedProjects,
  markAddedBatchStatus,
  markAllProjectsApproved,
  snapshotApprovedVersion,
  restoreApprovedSnapshot,
  shapeApprovedSnapshot,
  removeFiles,
  removeOrganizationDocumentFiles,
  getApprovedOrganizationPlan,
  getOrganizationPlanStatus,
  getOrganizationPlanProfile,
  getAccomplishmentDraft,
  createOrganizationDocument,
  getOrganizationDocuments,
  updateOrganizationDocument,
  reviewOrganizationDocument,
  deleteOrganizationDocument,
};
