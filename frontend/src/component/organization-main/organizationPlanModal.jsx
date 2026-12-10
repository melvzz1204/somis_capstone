import { useCallback, useEffect, useRef, useState } from "react";
import { LoaderCircle, Lock, Plus, Save, Trash2, X } from "lucide-react";
import { capitalizeTitle } from "../../util/textFormat";
import { formatPeso } from "../../util/formatCurrency";
import {
  formatAmountInput,
  parseAmountInput,
  toPlanEntries,
} from "../../util/planText";
import API from "../../api/axios";
import { useToast } from "../../util/toastContext";
import { buildOrganizationPlanPreset } from "../../util/formPresets";
import { confirmDialog } from "../confirmModal";
import PlanListField from "./planListField";
import PlanBudgetEditor from "./planBudgetEditor";

const getDefaultSchoolYear = () => {
  const today = new Date();
  const startYear =
    today.getMonth() >= 5 ? today.getFullYear() : today.getFullYear() - 1;
  return `${startYear}-${startYear + 1}`;
};

const formatSavedTime = (value) =>
  value
    ? new Date(value).toLocaleTimeString("en-PH", {
        hour: "numeric",
        minute: "2-digit",
      })
    : "";

const formatPlanDate = (value) => {
  const text = String(value || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return "";
  const [year, month, day] = text.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-PH", {
    month: "long",
    day: "2-digit",
    year: "numeric",
    timeZone: "UTC",
  });
};

const getProjectTimeFrameLabel = (project) => {
  const start = formatPlanDate(project?.timeFrameStart);
  const end = formatPlanDate(project?.timeFrameEnd);
  if (start && end) return `${start} to ${end}`;
  return start || String(project?.timeFrame || "").trim() || "";
};

let projectSequence = 0;
const createProjectId = () => {
  projectSequence += 1;
  return `project-${Date.now()}-${projectSequence}`;
};

const toTextEntries = (value, legacyValue) => {
  if (Array.isArray(value)) {
    const entries = value
      .map((entry) => String(entry ?? "").trim())
      .filter(Boolean);
    if (entries.length) return entries;
  }
  const source = String(legacyValue || "").split(/\r?\n/);
  const entries = source.map((entry) => entry.trim()).filter(Boolean);
  return entries.length ? entries : [""];
};

const toBudgetItems = (project) => {
  const items = Array.isArray(project?.budgetItems) ? project.budgetItems : [];
  const mapped = items
    .filter((item) => item && (item.description || Number(item.amount) > 0))
    .map((item) => ({
      description: String(item?.description || ""),
      amount:
        item?.amount === 0 || item?.amount
          ? formatAmountInput(item.amount)
          : "",
    }));
  if (mapped.length) return mapped;

  const legacyBreakdown = String(project?.budgetBreakdown || "").trim();
  const legacyAmount = project?.budgetAmount;
  if (legacyBreakdown || (legacyAmount !== 0 && legacyAmount)) {
    return [
      {
        description: legacyBreakdown,
        amount:
          legacyAmount === 0 || legacyAmount
            ? formatAmountInput(legacyAmount)
            : "",
      },
    ];
  }
  return [{ description: "", amount: "" }];
};

const getProjectBudgetTotal = (project) =>
  (project?.budgetItems || []).reduce(
    (sum, item) => sum + parseAmountInput(item.amount),
    0,
  );

const emptyProject = () => ({
  clientId: createProjectId(),
  programService: "",
  title: "",
  objectiveItems: [""],
  targetGroups: [""],
  activityItems: [""],
  timeFrame: "",
  timeFrameStart: "",
  timeFrameEnd: "",
  timeFrameMode: "single",
  budgetItems: [{ description: "", amount: "" }],
  successIndicators: [""],
  responsiblePersons: [""],
});

const initialForm = (existingDocument, activePeriod, options = {}) => {
  const plan = existingDocument?.plan || {};
  const projects = Array.isArray(plan.projects) ? plan.projects : [];
  const mappedProjects =
    projects.length > 0
      ? projects.map((project) => ({
          ...emptyProject(),
          ...project,
          objectiveItems: toTextEntries(
            project.objectiveItems,
            project.objectives,
          ),
          targetGroups: toTextEntries(
            project.targetGroups,
            project.targetGroup,
          ),
          activityItems: toTextEntries(
            project.activityItems,
            project.activities,
          ),
          budgetItems: toBudgetItems(project),
          successIndicators: toTextEntries(
            project.successIndicators,
            project.successIndicator,
          ),
          responsiblePersons: toTextEntries(
            project.responsiblePersons,
            project.responsiblePerson,
          ),
          timeFrameMode: project.timeFrameEnd ? "range" : "single",
        }))
      : [emptyProject()];

  const lockedProjectCount = Number(options.lockedProjectCount || 0);
  if (
    options.appendMode &&
    mappedProjects.length === lockedProjectCount
  ) {
    mappedProjects.push(emptyProject());
  }

  return {
    title:
      existingDocument?.title ||
      `Organizational Plan AY ${activePeriod?.academicYear || getDefaultSchoolYear()}`,
    schoolYear:
      activePeriod?.academicYear ||
      existingDocument?.schoolYear ||
      getDefaultSchoolYear(),
    vision: plan.vision || "",
    mission: plan.mission || "",
    backgrounder: plan.backgrounder || "",
    projects: mappedProjects,
  };
};

const LIST_RULES = [
  {
    field: "objectiveItems",
    label: "objectives",
    maxEntries: 20,
    maxEntryLength: 1000,
  },
  {
    field: "targetGroups",
    label: "target groups",
    maxEntries: 10,
    maxEntryLength: 200,
  },
  {
    field: "activityItems",
    label: "activities or strategies",
    maxEntries: 30,
    maxEntryLength: 2000,
  },
  {
    field: "successIndicators",
    label: "success indicators",
    maxEntries: 10,
    maxEntryLength: 1000,
  },
  {
    field: "responsiblePersons",
    label: "responsible persons",
    maxEntries: 10,
    maxEntryLength: 200,
  },
];

const filledEntries = (entries) =>
  (Array.isArray(entries) ? entries : [])
    .map((entry) => String(entry ?? "").trim())
    .filter(Boolean);

export default function OrganizationPlanModal({
  document: existingDocument = null,
  activePeriod = null,
  onClose,
  onSaved,
}) {
  const { showToast } = useToast();
  const isAppendMode =
    Boolean(existingDocument) &&
    (existingDocument.status === "Approved" ||
      Boolean(existingDocument.projectsLockedAt) ||
      Boolean(existingDocument.approvedSnapshot));
  const storedLockedProjectCount = Number(
    existingDocument?.lockedProjectCount || 0,
  );
  const snapshotProjectCount =
    existingDocument?.approvedSnapshot?.plan?.projects?.length || 0;
  const lockedProjectCount = isAppendMode
    ? storedLockedProjectCount > 0
      ? storedLockedProjectCount
      : snapshotProjectCount > 0
        ? snapshotProjectCount
        : existingDocument?.plan?.projects?.length || 0
    : 0;
  const [initialFormData] = useState(() =>
    initialForm(existingDocument, activePeriod, {
      appendMode: isAppendMode,
      lockedProjectCount,
    }),
  );
  const [form, setForm] = useState(initialFormData);
  const [collapsedProjectIds, setCollapsedProjectIds] = useState(
    () =>
      new Set(
        isAppendMode
          ? initialFormData.projects
              .slice(0, lockedProjectCount)
              .map((project) => project.clientId)
          : [],
      ),
  );
  const [errorsByProject, setErrorsByProject] = useState({});
  const [carriedFromSchoolYear, setCarriedFromSchoolYear] = useState("");
  const [error, setError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [savedDocumentId, setSavedDocumentId] = useState(
    existingDocument?._id || "",
  );
  const [savedStatus, setSavedStatus] = useState(
    existingDocument?.status || "",
  );
  const [saveState, setSaveState] = useState("idle");
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState(null);
  const [editTick, setEditTick] = useState(0);
  const dirtyRef = useRef(false);
  const savingRef = useRef(false);
  const lastSavedSnapshotRef = useRef("");
  const closeAfterSaveRef = useRef(false);
  const closeHandlerRef = useRef(onClose);
  const draftIdRef = useRef(existingDocument?._id || "");

  const isEditing = Boolean(existingDocument?._id);
  const isDraftEditing =
    existingDocument?.status === "Draft" || savedStatus === "Draft";
  const isDraftMode = !isAppendMode && (!existingDocument || isDraftEditing);

  const markDirty = useCallback(() => {
    dirtyRef.current = true;
    setHasUnsavedChanges(true);
    setSaveState("idle");
    setEditTick((tick) => tick + 1);
  }, []);

  const totalBudget = form.projects.reduce(
    (sum, project) => sum + getProjectBudgetTotal(project),
    0,
  );

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleEscape = (event) => {
      if (event.key === "Escape" && !isSaving) closeHandlerRef.current?.();
    };
    window.addEventListener("keydown", handleEscape);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleEscape);
    };
  }, [isSaving]);

  useEffect(() => {
    if (isEditing) return undefined;

    let cancelled = false;
    API.get("/organization-documents/plan-profile")
      .then((response) => {
        if (cancelled) return;
        const profile = response.data || {};
        setForm((current) => ({
          ...current,
          vision: current.vision.trim() ? current.vision : profile.vision || "",
          mission: current.mission.trim()
            ? current.mission
            : profile.mission || "",
          backgrounder: current.backgrounder.trim()
            ? current.backgrounder
            : profile.backgrounder || "",
        }));
        if (profile.sourceSchoolYear) {
          setCarriedFromSchoolYear(profile.sourceSchoolYear);
        }
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [isEditing]);

  const updateField = (name, value) => {
    if (isAppendMode) return;
    setForm((current) => ({
      ...current,
      [name]: name === "title" ? capitalizeTitle(value) : value,
    }));
    setError("");
    markDirty();
  };

  const updateProject = (index, field, value) => {
    if (isAppendMode && index < lockedProjectCount) return;
    setForm((current) => ({
      ...current,
      projects: current.projects.map((project, projectIndex) =>
        projectIndex === index
          ? {
              ...project,
              [field]: field === "title" ? capitalizeTitle(value) : value,
            }
          : project,
      ),
    }));
    setErrorsByProject((current) =>
      Object.keys(current).length ? {} : current,
    );
    setError("");
    markDirty();
  };

  const addProject = () => {
    setForm((current) => ({
      ...current,
      projects: [...current.projects, emptyProject()],
    }));
    markDirty();
  };

  const setTimeFrameMode = (index, mode) => {
    setForm((current) => ({
      ...current,
      projects: current.projects.map((project, projectIndex) =>
        projectIndex === index
          ? {
              ...project,
              timeFrameMode: mode,
              ...(mode === "single" ? { timeFrameEnd: "" } : {}),
            }
          : project,
      ),
    }));
    setError("");
    markDirty();
  };

  const removeProject = (index) => {
    if (isAppendMode && index < lockedProjectCount) return;
    setForm((current) => ({
      ...current,
      projects: current.projects.filter(
        (_project, projectIndex) => projectIndex !== index,
      ),
    }));
    setError("");
    markDirty();
  };

  const expandProject = (clientId) => {
    setCollapsedProjectIds((current) => {
      if (!current.has(clientId)) return current;
      const next = new Set(current);
      next.delete(clientId);
      return next;
    });
  };

  const validateProjectFields = (project, index) => {
    const label = `Project ${index + 1}`;

    for (const rule of LIST_RULES) {
      const entries = filledEntries(project[rule.field]);
      if (entries.length > rule.maxEntries) {
        return `${label}: ${rule.label} cannot exceed ${rule.maxEntries} entries.`;
      }
      const longEntry = entries.find(
        (entry) => entry.length > rule.maxEntryLength,
      );
      if (longEntry) {
        return `${label}: each of the ${rule.label} must be ${rule.maxEntryLength} characters or fewer.`;
      }
    }

    if (!String(project.title || "").trim()) {
      return `${label}: project description is required.`;
    }
    if (String(project.title).trim().length > 2000) {
      return `${label}: project description cannot exceed 2000 characters.`;
    }
    if (!filledEntries(project.objectiveItems).length) {
      return `${label}: add at least one objective.`;
    }
    if (project.timeFrameMode === "range") {
      if (!project.timeFrameStart) {
        return `${label}: start date is required.`;
      }
      if (!project.timeFrameEnd) {
        return `${label}: end date is required.`;
      }
      if (project.timeFrameEnd < project.timeFrameStart) {
        return `${label}: end date must be on or after the start date.`;
      }
    } else if (!project.timeFrameStart) {
      return `${label}: start date is required.`;
    }

    const filledBudgetItems = project.budgetItems.filter(
      (item) => String(item.description || "").trim() || item.amount !== "",
    );
    if (!filledBudgetItems.length) {
      return `${label}: add at least one budget item.`;
    }
    if (filledBudgetItems.length > 30) {
      return `${label}: budget items cannot exceed 30 rows.`;
    }
    for (const item of filledBudgetItems) {
      if (!String(item.description || "").trim()) {
        return `${label}: every budget item needs a description.`;
      }
      if (String(item.description).trim().length > 200) {
        return `${label}: budget descriptions must be 200 characters or fewer.`;
      }
      if (item.amount === "" || parseAmountInput(item.amount) < 0) {
        return `${label}: budget amounts must be zero or more.`;
      }
    }

    if (!filledEntries(project.responsiblePersons).length) {
      return `${label}: responsible person is required.`;
    }
    return "";
  };

  const handleProjectDone = (project, index) => {
    const validationMessage = validateProjectFields(project, index);
    if (validationMessage) {
      setErrorsByProject((current) => ({
        ...current,
        [project.clientId]: validationMessage,
      }));
      expandProject(project.clientId);
      setError(validationMessage);
      return;
    }
    setErrorsByProject((current) => {
      if (!current[project.clientId]) return current;
      const next = { ...current };
      delete next[project.clientId];
      return next;
    });
    setCollapsedProjectIds((current) => {
      const next = new Set(current);
      next.add(project.clientId);
      return next;
    });
    setError("");
  };

  const toggleProjectCollapsed = (clientId) => {
    setCollapsedProjectIds((current) => {
      const next = new Set(current);
      if (next.has(clientId)) next.delete(clientId);
      else next.add(clientId);
      return next;
    });
  };

  const validateForm = () => {
    if (!isAppendMode) {
      if (!form.title.trim()) return "Title is required.";
      if (form.title.trim().length > 150) {
        return "Title cannot exceed 150 characters.";
      }
      if (!form.vision.trim()) return "Vision is required.";
      if (!form.mission.trim()) return "Mission is required.";
    }
    if (!form.projects.length) {
      return "Add at least one project to the Organization Plan.";
    }
    if (isAppendMode && form.projects.length <= lockedProjectCount) {
      return "Add at least one new project before submitting.";
    }

    const firstIndex = isAppendMode ? lockedProjectCount : 0;
    for (let index = firstIndex; index < form.projects.length; index += 1) {
      const project = form.projects[index];
      const projectError = validateProjectFields(project, index);
      if (projectError) {
        setErrorsByProject({ [project.clientId]: projectError });
        expandProject(project.clientId);
        return projectError;
      }
    }

    setErrorsByProject({});
    return "";
  };

  const buildPlanPayload = useCallback(
    (action) => {
      const payload = new FormData();
      payload.append("documentType", "Activity Plan");
      payload.append("action", action);
      payload.append(
        "title",
        String(form.title || "").trim() || "Untitled Organization Plan",
      );
      payload.append(
        "plan",
        JSON.stringify({
          vision: String(form.vision || "").trim(),
          mission: String(form.mission || "").trim(),
          backgrounder: String(form.backgrounder || "").trim(),
          projects: form.projects.map((project) => ({
            ...(project._id ? { _id: project._id } : {}),
            programService: String(project.programService || "").trim(),
            title: String(project.title || "").trim(),
            objectiveItems: toPlanEntries(project.objectiveItems),
            targetGroups: toPlanEntries(project.targetGroups),
            activityItems: toPlanEntries(project.activityItems),
            timeFrame: String(project.timeFrame || "").trim(),
            timeFrameStart: project.timeFrameStart || "",
            timeFrameEnd:
              project.timeFrameMode === "range"
                ? project.timeFrameEnd || ""
                : "",
            budgetItems: (project.budgetItems || [])
              .map((item) => ({
                description: String(item.description || "").trim(),
                amount: parseAmountInput(item.amount),
              }))
              .filter((item) => item.description || item.amount > 0),
            successIndicators: toPlanEntries(project.successIndicators),
            responsiblePersons: toPlanEntries(project.responsiblePersons),
          })),
        }),
      );
      return payload;
    },
    [form],
  );

  const saveDraft = useCallback(
    async ({ silent = false } = {}) => {
      if (isAppendMode) return false;
      if (savingRef.current) return false;
      const snapshot = JSON.stringify(form);
      if (lastSavedSnapshotRef.current === snapshot) {
        dirtyRef.current = false;
        setHasUnsavedChanges(false);
        return true;
      }

      savingRef.current = true;
      setIsSaving(true);
      setSaveState("saving");
      setError("");
      let succeeded = false;
      try {
        const payload = buildPlanPayload("draft");
        const response = draftIdRef.current
          ? await API.put(
              `/organization-documents/${draftIdRef.current}`,
              payload,
            )
          : await API.post("/organization-documents", payload);
        const saved = response.data;
        if (saved?._id) {
          draftIdRef.current = saved._id;
          setSavedDocumentId(saved._id);
        }
        if (saved?.status) setSavedStatus(saved.status);
        lastSavedSnapshotRef.current = snapshot;
        dirtyRef.current = false;
        setHasUnsavedChanges(false);
        setSaveState("saved");
        setLastSavedAt(new Date());
        onSaved?.(saved, { close: false });
        if (!silent) {
          showToast(response.message || "Draft saved.", "success");
        }
        succeeded = true;
        return true;
      } catch (requestError) {
        const message =
          requestError.message ||
          "Unable to save the Organization Plan draft.";
        setSaveState("error");
        setError(message);
        if (!silent) showToast(message, "error");
        return false;
      } finally {
        savingRef.current = false;
        setIsSaving(false);
        if (succeeded && closeAfterSaveRef.current) {
          closeAfterSaveRef.current = false;
          onClose?.();
        } else if (!succeeded) {
          closeAfterSaveRef.current = false;
        }
      }
    },
    [buildPlanPayload, form, isAppendMode, onClose, onSaved, showToast],
  );

  const handleSaveDraft = () => {
    saveDraft({ silent: false });
  };

  const requestClose = useCallback(async () => {
    if (savingRef.current) {
      closeAfterSaveRef.current = true;
      return;
    }
    if (isDraftMode && dirtyRef.current) {
      const saved = await saveDraft({ silent: true });
      if (!saved) return;
    }
    onClose?.();
  }, [isDraftMode, onClose, saveDraft]);

  useEffect(() => {
    closeHandlerRef.current = requestClose;
  }, [requestClose]);

  useEffect(() => {
    if (!isDraftMode || !editTick) return undefined;
    const timer = window.setTimeout(() => {
      saveDraft({ silent: true });
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [editTick, isDraftMode, saveDraft]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    const validationMessage = validateForm();
    if (validationMessage) {
      setError(validationMessage);
      return;
    }
    if (savingRef.current) return;

    closeAfterSaveRef.current = false;
    savingRef.current = true;
    setIsSaving(true);
    setError("");
    try {
      const payload = buildPlanPayload(isAppendMode ? "add-projects" : "submit");
      const response = draftIdRef.current
        ? await API.put(
            `/organization-documents/${draftIdRef.current}`,
            payload,
          )
        : await API.post("/organization-documents", payload);
      showToast(response.message, "success");
      onSaved(response.data);
    } catch (requestError) {
      const message =
        requestError.message || "Unable to save the Organization Plan.";
      setError(message);
      showToast(message, "error");
    } finally {
      closeAfterSaveRef.current = false;
      savingRef.current = false;
      setIsSaving(false);
    }
  };

  // Fills the form with a complete sample plan so the whole approval chain can
  // be tested without typing every section. Only offered while creating.
  const handleLoadPreset = async () => {
    const hasEnteredData = form.projects.some(
      (project) =>
        [
          project.programService,
          project.title,
          ...project.objectiveItems,
          ...project.targetGroups,
          ...project.activityItems,
          ...project.successIndicators,
          ...project.responsiblePersons,
        ].some((value) => String(value || "").trim()) ||
        project.budgetItems.some(
          (item) =>
            String(item.description || "").trim() ||
            String(item.amount || "").trim(),
        ),
    );

    if (hasEnteredData) {
      const confirmed = await confirmDialog({
        title: "Load sample plan?",
        message: "This will replace the details already entered in this form.",
        confirmLabel: "Load sample",
        tone: "warning",
      });
      if (!confirmed) return;
    }

    const preset = buildOrganizationPlanPreset(
      activePeriod?.academicYear || form.schoolYear,
    );
    setForm((current) => ({
      ...current,
      ...preset,
      projects: preset.projects.map((project) => ({
        ...emptyProject(),
        ...project,
        clientId: createProjectId(),
      })),
    }));
    setCollapsedProjectIds(new Set());
    setErrorsByProject({});
    setError("");
    markDirty();
    showToast("Sample Organization Plan loaded.", "success");
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-950/55 p-0 sm:items-center sm:p-4"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isSaving) requestClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="organization-plan-modal-title"
        className="flex max-h-[94dvh] w-full max-w-4xl flex-col overflow-hidden rounded-t-lg bg-white shadow-2xl sm:max-h-[92dvh] sm:rounded-lg"
      >
        <header className="flex items-center justify-between gap-4 border-b border-slate-200 px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <p className="text-[11px] font-extrabold uppercase text-[#9A6F16]">
              Organization Plan
            </p>
            <h2
              id="organization-plan-modal-title"
              className="truncate text-base font-extrabold text-[#4A0E17]"
            >
              {isAppendMode
                ? "Add New Project to Approved Plan"
                : isEditing || savedDocumentId
                  ? isDraftEditing
                    ? "Draft Organization Plan"
                    : "Edit Organization Plan"
                  : "New Organization Plan"}
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-500">
              {isAppendMode
                ? "Approved projects and plan details are locked. Only new projects can be added."
                : "One plan per academic year. Every list takes one entry per line."}
            </p>
          </div>
          <button
            type="button"
            onClick={requestClose}
            disabled={isSaving}
            title="Close"
            aria-label="Close Organization Plan form"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </header>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-5 sm:px-6">
            {error && (
              <div
                role="alert"
                className="border-l-4 border-rose-500 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800"
              >
                {error}
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-[1fr_14rem]">
              <div>
                <label
                  htmlFor="organization-plan-title"
                  className="mb-1.5 block text-xs font-bold text-slate-700"
                >
                  Plan title <span className="text-rose-600">*</span>
                </label>
                <input
                  id="organization-plan-title"
                  value={form.title}
                  onChange={(event) => updateField("title", event.target.value)}
                  readOnly={isAppendMode}
                  maxLength={150}
                  autoFocus={!isAppendMode}
                  required
                  className={`w-full rounded-md border px-3 py-2.5 text-sm outline-none transition ${
                    isAppendMode
                      ? "cursor-default border-slate-200 bg-slate-100 text-slate-600"
                      : "border-slate-300 bg-white text-slate-900 focus:border-[#4A0E17] focus:ring-2 focus:ring-[#4A0E17]/10"
                  }`}
                />
              </div>
              <div>
                <label
                  htmlFor="organization-plan-school-year"
                  className="mb-1.5 block text-xs font-bold text-slate-700"
                >
                  Academic year
                </label>
                <input
                  id="organization-plan-school-year"
                  value={form.schoolYear}
                  readOnly
                  className="w-full rounded-md border border-slate-300 bg-slate-100 px-3 py-2.5 text-sm font-semibold text-slate-700"
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="organization-plan-vision"
                  className="mb-1.5 block text-xs font-bold text-slate-700"
                >
                  Vision <span className="text-rose-600">*</span>
                </label>
                <textarea
                  id="organization-plan-vision"
                  value={form.vision}
                  onChange={(event) =>
                    updateField("vision", event.target.value)
                  }
                  readOnly={isAppendMode}
                  rows={4}
                  maxLength={2000}
                  className={`w-full rounded-md border px-3 py-2.5 text-sm outline-none transition ${
                    isAppendMode
                      ? "cursor-default border-slate-200 bg-slate-100 text-slate-600"
                      : "border-slate-300 bg-white text-slate-900 focus:border-[#4A0E17] focus:ring-2 focus:ring-[#4A0E17]/10"
                  }`}
                />
              </div>
              <div>
                <label
                  htmlFor="organization-plan-mission"
                  className="mb-1.5 block text-xs font-bold text-slate-700"
                >
                  Mission <span className="text-rose-600">*</span>
                </label>
                <textarea
                  id="organization-plan-mission"
                  value={form.mission}
                  onChange={(event) =>
                    updateField("mission", event.target.value)
                  }
                  readOnly={isAppendMode}
                  rows={4}
                  maxLength={2000}
                  className={`w-full rounded-md border px-3 py-2.5 text-sm outline-none transition ${
                    isAppendMode
                      ? "cursor-default border-slate-200 bg-slate-100 text-slate-600"
                      : "border-slate-300 bg-white text-slate-900 focus:border-[#4A0E17] focus:ring-2 focus:ring-[#4A0E17]/10"
                  }`}
                />
              </div>
            </div>

            <p className="text-[10px] font-medium text-slate-400">
              {isAppendMode
                ? "The approved plan details are locked. Only the new project can be filled in."
                : carriedFromSchoolYear
                  ? `Vision and mission were carried over from your AY ${carriedFromSchoolYear} plan. Edit them if they changed.`
                  : "Vision and mission are saved with this plan and reused for your next academic year."}
            </p>

            <div>
              <label
                htmlFor="organization-plan-backgrounder"
                className="mb-1.5 block text-xs font-bold text-slate-700"
              >
                Backgrounder / description of the organization
              </label>
              <textarea
                id="organization-plan-backgrounder"
                value={form.backgrounder}
                onChange={(event) =>
                  updateField("backgrounder", event.target.value)
                }
                readOnly={isAppendMode}
                rows={3}
                maxLength={5000}
                className={`w-full rounded-md border px-3 py-2.5 text-sm outline-none transition ${
                  isAppendMode
                    ? "cursor-default border-slate-200 bg-slate-100 text-slate-600"
                    : "border-slate-300 bg-white text-slate-900 focus:border-[#4A0E17] focus:ring-2 focus:ring-[#4A0E17]/10"
                }`}
              />
            </div>

            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-extrabold text-slate-800">
                    Projects <span className="text-rose-600">*</span>
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {isAppendMode
                      ? "Approved projects are locked. Fill in the new project below."
                      : "Add every project included in the official plan."}
                  </p>
                </div>
                <span className="rounded-md border border-[#4A0E17]/15 bg-[#4A0E17]/5 px-2.5 py-1 text-[11px] font-extrabold text-[#4A0E17]">
                  Total: ₱{formatPeso(totalBudget)}
                </span>
              </div>

              {form.projects.map((project, index) => {
                const isLockedProject =
                  isAppendMode && index < lockedProjectCount;
                const isCollapsed = collapsedProjectIds.has(project.clientId);
                const projectError = errorsByProject[project.clientId];
                return (
                  <div
                    key={project.clientId || project._id || `project-${index}`}
                    className="rounded-lg border border-slate-200 bg-slate-50/60 p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-[11px] font-extrabold uppercase tracking-wide text-slate-500">
                            Project {index + 1}
                          </p>
                          {isLockedProject ? (
                            <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-extrabold text-emerald-800">
                              <Lock className="h-3 w-3" aria-hidden="true" />
                              Approved · Locked
                            </span>
                          ) : (
                            <span
                              className={`rounded-md border px-2 py-0.5 text-[10px] font-extrabold ${
                                project.approvalStatus === "Rejected"
                                  ? "border-rose-200 bg-rose-50 text-rose-700"
                                  : "border-amber-200 bg-amber-50 text-amber-800"
                              }`}
                            >
                              {project.approvalStatus === "Rejected"
                                ? "Rejected - revise or remove"
                                : "New project - for review"}
                            </span>
                          )}
                        </div>
                        {isCollapsed && project.programService && (
                          <p className="mt-1 truncate text-[10px] font-bold uppercase tracking-wide text-slate-400">
                            {project.programService}
                          </p>
                        )}
                        {isCollapsed && (
                          <p className="mt-1 truncate text-xs font-bold text-slate-700">
                            {project.title || "Untitled project"}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        {isCollapsed && (
                          <button
                            type="button"
                            onClick={() =>
                              toggleProjectCollapsed(project.clientId)
                            }
                            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-[10px] font-extrabold text-slate-700 hover:bg-slate-100"
                          >
                            {isLockedProject ? "View" : "Edit"}
                          </button>
                        )}
                        {!isLockedProject && form.projects.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeProject(index)}
                            title="Remove project"
                            aria-label={`Remove project ${index + 1}`}
                            className="grid h-8 w-8 place-items-center rounded-md text-rose-600 hover:bg-rose-50"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>

                    {isCollapsed ? (
                      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-semibold text-slate-600">
                        <span>
                          {getProjectTimeFrameLabel(project) || "No time frame"}
                        </span>
                        <span>
                          ₱{formatPeso(getProjectBudgetTotal(project))}
                        </span>
                        <span>
                          {filledEntries(project.targetGroups).join(", ") ||
                            "No target group"}
                        </span>
                        <span>
                          {filledEntries(project.responsiblePersons).join(
                            ", ",
                          ) || "No responsible person"}
                        </span>
                      </div>
                    ) : (
                      <div className="mt-4 space-y-5">
                        {projectError && (
                          <p className="border-l-2 border-rose-500 bg-rose-50 px-3 py-2 text-[11px] font-semibold text-rose-800">
                            {projectError}
                          </p>
                        )}

                        <div className="space-y-3">
                          <div className="min-w-0 sm:max-w-sm">
                            <label
                              htmlFor={`plan-project-${index}-program`}
                              className="text-xs font-bold text-slate-700"
                            >
                              Program / Services
                            </label>
                            <input
                              id={`plan-project-${index}-program`}
                              value={project.programService}
                              onChange={(event) =>
                                updateProject(
                                  index,
                                  "programService",
                                  event.target.value,
                                )
                              }
                              readOnly={isLockedProject}
                              maxLength={200}
                              placeholder="For example: Student Services"
                              className={`mt-1.5 w-full rounded-md border px-3 py-2 text-sm outline-none transition ${
                                isLockedProject
                                  ? "cursor-default border-slate-200 bg-slate-100 text-slate-600"
                                  : "border-slate-300 bg-white text-slate-900 focus:border-[#4A0E17] focus:ring-2 focus:ring-[#4A0E17]/10"
                              }`}
                            />
                          </div>
                          <div className="min-w-0">
                            <label
                              htmlFor={`plan-project-${index}-description`}
                              className="text-xs font-bold text-slate-700"
                            >
                              Project description{" "}
                              <span className="text-rose-600">*</span>
                            </label>
                            <textarea
                              id={`plan-project-${index}-description`}
                              value={project.title}
                              onChange={(event) =>
                                updateProject(
                                  index,
                                  "title",
                                  event.target.value,
                                )
                              }
                              readOnly={isLockedProject}
                              rows={4}
                              maxLength={2000}
                              placeholder="Paste the project narrative from your plan. Line breaks are kept."
                              className={`mt-1.5 block max-h-56 min-h-24 w-full resize-y rounded-md border px-3 py-2 text-sm leading-6 outline-none transition ${
                                isLockedProject
                                  ? "cursor-default border-slate-200 bg-slate-100 text-slate-600"
                                  : "border-slate-300 bg-white text-slate-900 focus:border-[#4A0E17] focus:ring-2 focus:ring-[#4A0E17]/10"
                              }`}
                            />
                          </div>
                        </div>

                        <div className="grid gap-4 sm:grid-cols-2">
                          <PlanListField
                            id={`plan-project-${index}-objectives`}
                            readOnly={isLockedProject}
                            label="Objectives"
                            required
                            value={project.objectiveItems}
                            onChange={(entries) =>
                              updateProject(index, "objectiveItems", entries)
                            }
                            maxEntries={20}
                            rows={4}
                            maxRows={8}
                            placeholder={
                              "Honor the faculty\nStrengthen student and faculty bonds"
                            }
                            hint="One line per objective. Paste directly from Word."
                          />
                          <PlanListField
                            id={`plan-project-${index}-target-groups`}
                            readOnly={isLockedProject}
                            label="Target group"
                            value={project.targetGroups}
                            onChange={(entries) =>
                              updateProject(index, "targetGroups", entries)
                            }
                            maxEntries={10}
                            rows={4}
                            maxRows={6}
                            placeholder={
                              "CICS students\nCICS faculty and staff"
                            }
                            hint="One line per target group."
                          />
                        </div>

                        <PlanListField
                          id={`plan-project-${index}-activities`}
                          readOnly={isLockedProject}
                          label="Activities / strategies"
                          value={project.activityItems}
                          onChange={(entries) =>
                            updateProject(index, "activityItems", entries)
                          }
                          maxEntries={30}
                          rows={5}
                          maxRows={10}
                          placeholder={
                            "Gratitude ceremony\nThank you video\nTeacher and student quiz"
                          }
                          hint="One line per activity or strategy."
                        />

                        <div>
                          <label
                            htmlFor={`plan-project-${index}-time-frame`}
                            className="text-xs font-bold text-slate-700"
                          >
                            Time frame{" "}
                            <span className="text-rose-600">*</span>
                          </label>
                          <div className="mt-1.5 flex flex-wrap items-end gap-3">
                            {!isLockedProject && (
                              <div
                                className="inline-flex rounded-lg bg-slate-200/70 p-1"
                                role="group"
                                aria-label={`Time frame type for project ${index + 1}`}
                              >
                                <button
                                  type="button"
                                  onClick={() =>
                                    setTimeFrameMode(index, "single")
                                  }
                                  aria-pressed={
                                    project.timeFrameMode === "single"
                                  }
                                  className={`rounded-md px-3 py-1.5 text-[10px] font-extrabold uppercase tracking-wide transition-all ${
                                    project.timeFrameMode === "single"
                                      ? "bg-white text-[#4A0E17] shadow-sm"
                                      : "text-slate-500 hover:text-slate-800"
                                  }`}
                                >
                                  Single date
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setTimeFrameMode(index, "range")
                                  }
                                  aria-pressed={
                                    project.timeFrameMode === "range"
                                  }
                                  className={`rounded-md px-3 py-1.5 text-[10px] font-extrabold uppercase tracking-wide transition-all ${
                                    project.timeFrameMode === "range"
                                      ? "bg-white text-[#4A0E17] shadow-sm"
                                      : "text-slate-500 hover:text-slate-800"
                                  }`}
                                >
                                  Date range
                                </button>
                              </div>
                            )}
                            <label className="text-[10px] font-bold text-slate-500">
                              {project.timeFrameMode === "range"
                                ? "Start date"
                                : "Date"}{" "}
                              <span className="text-rose-600">*</span>
                              <input
                                id={`plan-project-${index}-time-frame`}
                                type="date"
                                value={project.timeFrameStart}
                                onChange={(event) =>
                                  updateProject(
                                    index,
                                    "timeFrameStart",
                                    event.target.value,
                                  )
                                }
                                readOnly={isLockedProject}
                                className={`mt-1 block rounded-md border px-3 py-2 text-sm outline-none transition ${
                                  isLockedProject
                                    ? "cursor-default border-slate-200 bg-slate-100 text-slate-600"
                                    : "border-slate-300 bg-white text-slate-900 focus:border-[#4A0E17] focus:ring-2 focus:ring-[#4A0E17]/10"
                                }`}
                              />
                            </label>
                            {project.timeFrameMode === "range" && (
                              <label className="text-[10px] font-bold text-slate-500">
                                End date{" "}
                                <span className="text-rose-600">*</span>
                                <input
                                  type="date"
                                  value={project.timeFrameEnd}
                                  min={project.timeFrameStart || undefined}
                                  onChange={(event) =>
                                    updateProject(
                                      index,
                                      "timeFrameEnd",
                                      event.target.value,
                                    )
                                  }
                                  readOnly={isLockedProject}
                                  className={`mt-1 block rounded-md border px-3 py-2 text-sm outline-none transition ${
                                    isLockedProject
                                      ? "cursor-default border-slate-200 bg-slate-100 text-slate-600"
                                      : "border-slate-300 bg-white text-slate-900 focus:border-[#4A0E17] focus:ring-2 focus:ring-[#4A0E17]/10"
                                  }`}
                                />
                              </label>
                            )}
                          </div>
                          {project.timeFrame && !project.timeFrameStart && (
                            <p className="mt-1 text-[10px] font-medium text-slate-400">
                              Saved time frame: {project.timeFrame}
                            </p>
                          )}
                        </div>

                        <PlanBudgetEditor
                          id={`plan-project-${index}-budget-item-1`}
                          value={project.budgetItems}
                          readOnly={isLockedProject}
                          onChange={(items) =>
                            updateProject(index, "budgetItems", items)
                          }
                        />

                        <div className="grid gap-4 sm:grid-cols-2">
                          <PlanListField
                            id={`plan-project-${index}-success`}
                            readOnly={isLockedProject}
                            label="Success indicator"
                            value={project.successIndicators}
                            onChange={(entries) =>
                              updateProject(index, "successIndicators", entries)
                            }
                            maxEntries={10}
                            rows={3}
                            maxRows={6}
                            placeholder={
                              "Positive feedback from participants\nHigh attendance"
                            }
                            hint="One line per indicator."
                          />
                          <PlanListField
                            id={`plan-project-${index}-responsible`}
                            readOnly={isLockedProject}
                            label="Responsible person"
                            required
                            value={project.responsiblePersons}
                            onChange={(entries) =>
                              updateProject(
                                index,
                                "responsiblePersons",
                                entries,
                              )
                            }
                            maxEntries={10}
                            rows={3}
                            maxRows={6}
                            placeholder={
                              "CICSSO President\nOverall Coordinator"
                            }
                            hint="One line per person or role."
                          />
                        </div>

                        {!isLockedProject && (
                          <div className="flex justify-end border-t border-slate-200 pt-4">
                            <button
                              type="button"
                              onClick={() => handleProjectDone(project, index)}
                              className="w-full rounded-md bg-emerald-700 px-4 py-2.5 text-[11px] font-extrabold text-white hover:bg-emerald-800 sm:w-auto sm:px-6"
                            >
                              Done
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

              <button
                type="button"
                onClick={addProject}
                className="inline-flex items-center gap-2 rounded-md border border-[#4A0E17]/25 bg-white px-3 py-2 text-xs font-extrabold text-[#4A0E17] hover:bg-[#4A0E17]/5"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add project
              </button>
            </div>
          </div>

          <footer className="flex flex-col-reverse gap-2 border-t border-slate-200 bg-slate-50 px-5 py-4 sm:flex-row sm:items-center sm:justify-end sm:px-6">
            <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-500 sm:mr-auto">
              {!isAppendMode && saveState === "saving" && (
                <>
                  <LoaderCircle
                    className="h-3.5 w-3.5 animate-spin"
                    aria-hidden="true"
                  />
                  Saving draft...
                </>
              )}
              {!isAppendMode && saveState === "saved" && lastSavedAt && (
                <>Draft saved {formatSavedTime(lastSavedAt)}</>
              )}
              {!isAppendMode && saveState === "error" && (
                <button
                  type="button"
                  onClick={handleSaveDraft}
                  className="font-bold text-rose-700 underline underline-offset-2"
                >
                  Draft not saved. Retry
                </button>
              )}
              {!isAppendMode &&
                saveState === "idle" &&
                hasUnsavedChanges && <>Unsaved changes</>}
            </div>
            <button
              type="button"
              onClick={requestClose}
              disabled={isSaving}
              className="rounded-md border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
            >
              Cancel
            </button>
            {isDraftMode && (
              <button
                type="button"
                onClick={handleSaveDraft}
                disabled={isSaving}
                className="inline-flex items-center justify-center gap-2 rounded-md border border-[#4A0E17]/30 bg-white px-4 py-2.5 text-xs font-extrabold text-[#4A0E17] hover:bg-[#4A0E17]/5 disabled:opacity-60"
              >
                <Save className="h-4 w-4" aria-hidden="true" />
                Save draft
              </button>
            )}
            <button
              type="submit"
              disabled={isSaving}
              className="inline-flex min-w-36 items-center justify-center gap-2 rounded-md bg-[#4A0E17] px-4 py-2.5 text-xs font-extrabold text-white hover:bg-[#601520] disabled:opacity-60"
            >
              {isSaving ? (
                <LoaderCircle
                  className="h-4 w-4 animate-spin"
                  aria-hidden="true"
                />
              ) : (
                <Save className="h-4 w-4" aria-hidden="true" />
              )}
              {isSaving
                ? "Saving..."
                : isAppendMode
                  ? "Submit new project for review"
                  : isDraftMode
                    ? "Submit for review"
                    : "Save changes"}
            </button>
            {!isEditing && (
              <button
                type="button"
                onClick={handleLoadPreset}
                disabled={isSaving}
                className="rounded-md border border-[#4A0E17]/25 bg-white px-4 py-2.5 text-xs font-bold text-[#4A0E17] hover:bg-[#4A0E17]/5 disabled:opacity-50 sm:order-first sm:mr-auto"
              >
                Load sample plan
              </button>
            )}
          </footer>
        </form>
      </section>
    </div>
  );
}
