// Shared helpers for linking a meeting or resolution to one project in the
// approved annual Organization Plan. The plan and project details are
// snapshotted so later plan revisions do not change existing records.

const parseJsonObject = (value) => {
  if (value && typeof value === "object") return value;
  if (!value) return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (_error) {
    return {};
  }
};

const EMPTY_PLAN_LINK = {
  document: null,
  projectId: null,
  programService: "",
  projectTitle: "",
  academicYear: "",
};

// Optional link from a submission to one project in the approved annual plan.
// Returns { data } on success or { error } when the project is not valid.
const resolvePlanLink = (value, approvedPlan, academicYear) => {
  const link = parseJsonObject(value);
  const documentId = String(link?.document || "").trim();
  const projectId = String(link?.projectId || "").trim();
  if (!documentId && !projectId) {
    return { data: { ...EMPTY_PLAN_LINK } };
  }

  if (!approvedPlan) {
    return {
      error:
        "An approved Organization Plan is required before linking a plan project.",
    };
  }
  if (documentId && documentId !== String(approvedPlan._id)) {
    return {
      error:
        "The selected project does not belong to the approved Organization Plan for this academic year.",
    };
  }
  const project = (approvedPlan.plan?.projects || []).find(
    (item) => String(item._id) === projectId,
  );
  if (!project) {
    return {
      error: "The selected Organization Plan project was not found.",
    };
  }

  return {
    data: {
      document: approvedPlan._id,
      projectId: project._id,
      programService: project.programService || "",
      projectTitle: project.title || "",
      academicYear,
    },
  };
};

// A resolution inherits the project chosen by its meeting. Meetings keep the
// snapshot even after the plan is revised, so the link stays stable.
const resolvePlanLinkFromMeeting = (
  meeting,
  approvedPlan,
  academicYear,
  fallbackValue,
) => {
  const snapshot = meeting?.plan;
  if (snapshot && (snapshot.projectId || snapshot.document)) {
    return {
      data: {
        document: snapshot.document || null,
        projectId: snapshot.projectId || null,
        programService: snapshot.programService || "",
        projectTitle: snapshot.projectTitle || "",
        academicYear: snapshot.academicYear || academicYear,
      },
    };
  }

  return resolvePlanLink(fallbackValue, approvedPlan, academicYear);
};

module.exports = {
  EMPTY_PLAN_LINK,
  parseJsonObject,
  resolvePlanLink,
  resolvePlanLinkFromMeeting,
};
