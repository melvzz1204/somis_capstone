import { useCallback, useEffect, useMemo, useState } from "react";
import { useRealtimeRefresh } from "../../util/useRealtimeRefresh";
import { confirmDialog } from "../confirmModal";
import {
  Check,
  ChevronDown,
  Download,
  FileText,
  LoaderCircle,
  RefreshCw,
  Search,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import API from "../../api/axios";
import { useToast } from "../../util/toastContext";
import { formatPeso } from "../../util/formatCurrency";
import { getRejectionReasonValue, getRejectionReview, REJECTION_REASONS } from "../../util/resolutionStatus";
import OrganizationDocumentModal from "./organizationDocumentModal";
import OrganizationPlanModal from "./organizationPlanModal";
import OrganizationPlanDetails from "./organizationPlanDetails";
import ResolutionRejectionModal from "./resolutionRejectionModal";
import AccomplishmentReportModal from "./accomplishmentReportModal";
import PeriodSelector, { ArchivedPeriodNote } from "./PeriodSelector";
import { useAcademicPeriods } from "../../util/useAcademicPeriods";
import { useActivePeriodSync } from "../../util/useActivePeriodSync";
import {
  getPeriodState,
  isPeriodReadOnly,
} from "../../util/academicPeriod";

const apiOrigin = (
  import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api/v1"
).replace(/\/api\/v1\/?$/, "");

const statusClasses = {
  Draft: "border-slate-300 bg-slate-100 text-slate-700",
  "Pending President Review": "border-indigo-200 bg-indigo-50 text-indigo-800",
  "Pending Adviser Review": "border-blue-200 bg-blue-50 text-blue-800",
  "Pending Dean Review": "border-violet-200 bg-violet-50 text-violet-800",
  "Pending Director Review": "border-cyan-200 bg-cyan-50 text-cyan-800",
  "Pending OVPSAS Review": "border-amber-200 bg-amber-50 text-amber-800",
  Approved: "border-emerald-200 bg-emerald-50 text-emerald-800",
  Rejected: "border-rose-200 bg-rose-50 text-rose-800",
};

const statusFilterLabels = {
  "Pending President Review": "President Review",
  "Pending Adviser Review": "Adviser Review",
  "Pending Dean Review": "Dean Review",
  "Pending Director Review": "Director Review",
  "Pending OVPSAS Review": "OVPSAS Review",
};

const documentTypeLabels = {
  "Annual Report": "Accomplishment Report",
  "Activity Plan": "Organization Plan",
};

const reviewStatusOrder = [
  "Pending President Review",
  "Pending Adviser Review",
  "Pending Dean Review",
  "Pending Director Review",
  "Pending OVPSAS Review",
];

const reviewStages = [
  ["presidentReview", "Organization President"],
  ["adviserReview", "Faculty adviser"],
  ["deanReview", "Department dean"],
  ["directorReview", "SDO Director"],
  ["ovpsasReview", "OVPSAS"],
];

const reviewConfig = {
  president: {
    expectedStatus: "Pending President Review",
    pendingLabel: "Awaiting organization president approval",
  },
  adviser: {
    expectedStatus: "Pending Adviser Review",
    pendingLabel: "Awaiting adviser validation",
  },
  dean: {
    expectedStatus: "Pending Dean Review",
    pendingLabel: "Awaiting department dean approval",
  },
  director: {
    expectedStatus: "Pending Director Review",
    pendingLabel: "Awaiting SDO director approval",
  },
  admin: {
    expectedStatus: "Pending OVPSAS Review",
    pendingLabel: "Awaiting final OVPSAS approval",
  },
};

const formatDate = (value) =>
  value
    ? new Date(value).toLocaleString("en-PH", {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "Not available";

const formatFileSize = (bytes) => {
  const numericBytes = Number(bytes || 0);
  if (numericBytes < 1024) return `${numericBytes} B`;
  if (numericBytes < 1024 * 1024) {
    return `${(numericBytes / 1024).toFixed(1)} KB`;
  }
  return `${(numericBytes / (1024 * 1024)).toFixed(1)} MB`;
};

const hasLockedApprovedPlan = (item) =>
  Boolean(
    item?.status === "Approved" ||
      item?.projectsLockedAt ||
      item?.approvedSnapshot,
  );

const getDocumentStatusLabel = (item) => {
  if (item?.status === "Rejected" && item?.approvedSnapshot) {
    return "New project rejected";
  }
  return item?.status || "";
};

// Explains the added project batch on the card. Approved additions are shown
// per project in the details, so the card itself only needs a note while the
// batch is pending or after it was rejected.
const getProjectAdditionTag = (item) => {
  if (!item || !hasLockedApprovedPlan(item)) return "";
  const projects = item.plan?.projects || [];
  const lockedCount =
    Number(item.lockedProjectCount || 0) ||
    item.approvedSnapshot?.plan?.projects?.length ||
    0;
  const batch = projects.slice(lockedCount);
  if (!batch.length) return "";
  if (
    item.status === "Rejected" ||
    batch.some((project) => project?.approvalStatus === "Rejected")
  ) {
    return "New project rejected - previously approved projects remain approved.";
  }
  if (String(item.status || "").startsWith("Pending ")) {
    return "New project added - kindly review.";
  }
  return "";
};

export default function OrganizationDocumentWorkspace({
  documentType,
  reviewRole = null,
  academicPeriodKey = "",
  colleges = [],
  canSubmit = null,
}) {
  const { showToast } = useToast();
  const [documents, setDocuments] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [searchQuery, setSearchQuery] = useState("");
  const [collegeFilter, setCollegeFilter] = useState("All");
  const [editingDocument, setEditingDocument] = useState(undefined);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [deletingId, setDeletingId] = useState("");
  const [actionId, setActionId] = useState("");
  const [reviewRemarks, setReviewRemarks] = useState({});
  const [rejectionDocument, setRejectionDocument] = useState(null);
  const [expandedDocuments, setExpandedDocuments] = useState(
    () => new Set(),
  );
  const [reportModal, setReportModal] = useState(null);
  const currentUser = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem("user") || "null");
    } catch {
      return null;
    }
  }, []);

  const isReviewer = Boolean(reviewConfig[reviewRole]);
  const isOvpsasView = reviewRole === "admin";
  const config = reviewConfig[reviewRole] || null;
  const displayDocumentType = documentTypeLabels[documentType] || documentType;
  const canManageSubmissions = canSubmit ?? !isReviewer;
  const [selectedPeriod, setSelectedPeriod] = useState(() => {
    const [year, semester] = academicPeriodKey.split(":");
    return { academicYear: year || "", semester: semester || "" };
  });
  const { periods: academicPeriods, active: catalogActivePeriod } =
    useAcademicPeriods();
  const periodState = getPeriodState(selectedPeriod, catalogActivePeriod);
  const isReadOnlyPeriod = isPeriodReadOnly(
    selectedPeriod,
    catalogActivePeriod,
  );
  useActivePeriodSync(catalogActivePeriod, (period) => {
    setSelectedPeriod((current) =>
      current.academicYear === period.academicYear &&
      current.semester === period.semester
        ? current
        : {
            academicYear: period.academicYear,
            semester: period.semester || "",
          },
    );
  });
  const canManageActiveSubmissions =
    canManageSubmissions && !isReadOnlyPeriod;
  const isPlan = documentType === "Activity Plan";
  const hasActivePlan =
    isPlan &&
    documents.some(
      (item) => item.status !== "Rejected" || hasLockedApprovedPlan(item),
    );
  const [activeSchoolYear, activeSemester] = academicPeriodKey.split(":");

  const loadDocuments = useCallback(async () => {
    setIsLoading(true);
    setLoadError("");
    try {
      const response = await API.get("/organization-documents", {
        params: {
          documentType,
          academicYear: selectedPeriod.academicYear,
          semester: selectedPeriod.semester,
          ...(collegeFilter === "All" ? {} : { college: collegeFilter }),
        },
      });
      setDocuments(Array.isArray(response.data) ? response.data : []);
    } catch (requestError) {
      setLoadError(
        requestError.message ||
          `Unable to load ${displayDocumentType.toLowerCase()}s.`,
      );
    } finally {
      setIsLoading(false);
    }
  }, [
    collegeFilter,
    displayDocumentType,
    documentType,
    selectedPeriod.academicYear,
    selectedPeriod.semester,
  ]);

  const refreshDocuments = useCallback(async () => {
    try {
      const response = await API.get("/organization-documents", {
        params: {
          documentType,
          academicYear: selectedPeriod.academicYear,
          semester: selectedPeriod.semester,
          ...(collegeFilter === "All" ? {} : { college: collegeFilter }),
        },
      });
      setDocuments(Array.isArray(response.data) ? response.data : []);
    } catch {
      // A background refresh must not interrupt the current view.
    }
  }, [
    collegeFilter,
    documentType,
    selectedPeriod.academicYear,
    selectedPeriod.semester,
  ]);

  useRealtimeRefresh(["organization-documents"], refreshDocuments);

  useEffect(() => {
    const requestId = window.setTimeout(() => {
      loadDocuments();
    }, 0);
    return () => window.clearTimeout(requestId);
  }, [loadDocuments]);

  const statusCounts = useMemo(
    () =>
      documents.reduce(
        (counts, item) => ({
          ...counts,
          [item.status]: (counts[item.status] || 0) + 1,
        }),
        {},
      ),
    [documents],
  );

  // Reviewers only work on their own stage. Submitters see the review stage
  // that currently holds their submission, plus the two final outcomes.
  const statusOptions = useMemo(() => {
    if (isReviewer && !canManageSubmissions) {
      return ["All", config.expectedStatus, "Approved", "Rejected"];
    }
    const activeReviewStatuses = reviewStatusOrder.filter(
      (status) => (statusCounts[status] || 0) > 0,
    );
    return [
      "All",
      ...(canManageSubmissions && statusCounts.Draft ? ["Draft"] : []),
      ...activeReviewStatuses,
      "Approved",
      "Rejected",
    ];
  }, [canManageSubmissions, config, isReviewer, statusCounts]);

  // A document can leave the stage the user filtered on, so fall back to All
  // instead of showing an empty list with no selected tab.
  const activeStatusFilter = statusOptions.includes(statusFilter)
    ? statusFilter
    : "All";

  const filteredDocuments = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return documents.filter((item) => {
      if (activeStatusFilter !== "All" && item.status !== activeStatusFilter) {
        return false;
      }
      if (!query) return true;
      return [item.title, item.createdBy?.name, item.schoolYear, item.semester]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(query));
    });
  }, [activeStatusFilter, documents, searchQuery]);

  const collegeOptions = useMemo(() => {
    const names = new Set();
    colleges.forEach((college) => {
      if (college?.name) names.add(college.name);
    });
    documents.forEach((item) => {
      if (item.org?.college) names.add(item.org.college);
    });
    return Array.from(names).sort((left, right) => left.localeCompare(right));
  }, [colleges, documents]);

  const openCreateModal = () => {
    setEditingDocument(undefined);
    setIsModalOpen(true);
  };

  const openEditModal = (item) => {
    setEditingDocument(item);
    setIsModalOpen(true);
  };

  const handleAddProject = async (item) => {
    const confirmed = await confirmDialog({
      title: "Add a new project?",
      message:
        "Approved projects and plan details are locked and cannot be edited.\n\nYou can only add a new project. It will go through the same review chain, and the current approved plan stays in effect until the new project is approved.",
      confirmLabel: "Add project",
      cancelLabel: "Cancel",
      tone: "info",
    });
    if (!confirmed) return;
    openEditModal(item);
  };

  const handleSaved = (savedDocument, options = {}) => {
    setDocuments((current) => {
      const exists = current.some((item) => item._id === savedDocument._id);
      if (exists) {
        return current.map((item) =>
          item._id === savedDocument._id ? savedDocument : item,
        );
      }
      return [savedDocument, ...current];
    });
    if (options?.close !== false) {
      setIsModalOpen(false);
      setEditingDocument(undefined);
    }
  };

  const handleDelete = async (item) => {
    const confirmed = await confirmDialog({
      title: "Delete document?",
      message: `Delete “${item.title}” and all of its attachments?`,
      confirmLabel: "Delete",
      tone: "danger",
    });
    if (!confirmed) return;

    setDeletingId(item._id);
    try {
      const response = await API.delete(`/organization-documents/${item._id}`);
      setDocuments((current) =>
        current.filter((document) => document._id !== item._id),
      );
      showToast(response.message, "success");
    } catch (requestError) {
      showToast(
        requestError.message ||
          `Unable to delete the ${displayDocumentType.toLowerCase()}.`,
        "error",
      );
    } finally {
      setDeletingId("");
    }
  };

  const handleDiscardAddition = async (item) => {
    const confirmed = await confirmDialog({
      title: "Discard new project?",
      message:
        "Remove the rejected new project or projects and restore the previously approved Organization Plan?",
      confirmLabel: "Discard new project",
      tone: "danger",
    });
    if (!confirmed) return;

    setDeletingId(item._id);
    try {
      const payload = new FormData();
      payload.append("action", "discard");
      const response = await API.put(
        `/organization-documents/${item._id}`,
        payload,
      );
      setDocuments((current) =>
        current.map((document) =>
          document._id === item._id ? response.data : document,
        ),
      );
      showToast(response.message, "success");
    } catch (requestError) {
      showToast(
        requestError.message || "Unable to discard the new project.",
        "error",
      );
    } finally {
      setDeletingId("");
    }
  };

  const updateRemarks = (documentId, value) => {
    setReviewRemarks((current) => ({ ...current, [documentId]: value }));
  };

  // Picking "Others" clears the remarks so the reviewer can type a custom
  // reason; any preset writes itself into the same field.
  const handleReasonChange = (documentId, value) => {
    if (value === "Others") {
      updateRemarks(documentId, "");
      window.requestAnimationFrame(() => {
        document.getElementById(`review-remarks-${documentId}`)?.focus();
      });
      return;
    }
    updateRemarks(documentId, value);
  };

  const toggleDocumentExpanded = (documentId) => {
    setExpandedDocuments((current) => {
      const next = new Set(current);
      if (next.has(documentId)) next.delete(documentId);
      else next.add(documentId);
      return next;
    });
  };

  const handleReview = async (item, decision) => {
    const remarks = String(reviewRemarks[item._id] || "").trim();
    if (decision === "Rejected" && !remarks) {
      showToast("Add remarks before rejecting this submission.", "error");
      return;
    }

    setActionId(item._id);
    try {
      const response = await API.patch(
        `/organization-documents/${item._id}/review`,
        { decision, remarks },
      );
      setDocuments((current) =>
        current.map((document) =>
          document._id === item._id ? response.data : document,
        ),
      );
      setReviewRemarks((current) => {
        const next = { ...current };
        delete next[item._id];
        return next;
      });
      showToast(response.message, "success");
    } catch (requestError) {
      showToast(
        requestError.message ||
          `Unable to review the ${displayDocumentType.toLowerCase()}.`,
        "error",
      );
    } finally {
      setActionId("");
    }
  };

  if (isLoading) {
    return (
      <div className="flex min-h-64 items-center justify-center border border-slate-200 bg-white">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-500">
          <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
          Loading {displayDocumentType.toLowerCase()}s...
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="relative">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400">
          <Search className="h-4 w-4" aria-hidden="true" />
        </span>
        <input
          type="text"
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
          placeholder={`Search ${displayDocumentType.toLowerCase()} title, submitter, or academic year...`}
          aria-label={`Search ${displayDocumentType.toLowerCase()} submissions`}
          className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-9 text-xs font-medium text-slate-700 placeholder:text-slate-400 focus:border-[#4A0E17]/40 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#4A0E17]/10"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery("")}
            aria-label="Clear search"
            className="absolute right-2 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-md text-slate-400 hover:bg-slate-200 hover:text-slate-600"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-center">
        <div>
          <p className="text-[11px] font-extrabold uppercase text-[#9A6F16]">
            Organization records
          </p>
          <h3 className="mt-0.5 text-base font-bold text-[#4A0E17]">
            {displayDocumentType}
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            {isReviewer
              ? config.pendingLabel
              : isPlan
                ? "One plan per academic year. Submit it to unlock meetings and resolutions."
                : "Submit one accomplishment report per semester."}
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2 self-start sm:self-auto">
          <PeriodSelector
            periods={academicPeriods}
            value={selectedPeriod}
            onChange={setSelectedPeriod}
            className="min-w-[280px]"
          />
          {isOvpsasView && (
            <select
              value={collegeFilter}
              onChange={(event) => setCollegeFilter(event.target.value)}
              aria-label="Filter submissions by college"
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-bold text-slate-600 focus:border-[#4A0E17] focus:outline-none focus:ring-1 focus:ring-[#4A0E17]"
            >
              <option value="All">All Colleges</option>
              {collegeOptions.map((college) => (
                <option key={college} value={college}>
                  {college}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={loadDocuments}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-bold text-slate-600 hover:bg-slate-50 hover:text-[#4A0E17]"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh
          </button>
          {documentType === "Annual Report" && canManageActiveSubmissions && (
            <button
              type="button"
              onClick={() => setReportModal({ mode: "create", document: null })}
              className="inline-flex items-center gap-1.5 rounded-lg border border-transparent bg-[#4A0E17] px-4 py-2.5 text-xs font-extrabold text-white hover:bg-[#601520]"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              Generate report
            </button>
          )}
          {isPlan && canManageActiveSubmissions && !hasActivePlan && (
            <button
              type="button"
              onClick={openCreateModal}
              className="rounded-lg border border-transparent bg-[#4A0E17] px-4 py-2.5 text-xs font-extrabold text-white hover:bg-[#601520]"
            >
              + New Organization Plan
            </button>
          )}
        </div>
      </div>

      <ArchivedPeriodNote visible={isReadOnlyPeriod} state={periodState} />

      <div
        className="inline-flex max-w-full overflow-x-auto rounded-xl border border-slate-200 bg-slate-50 p-1"
        role="tablist"
        aria-label={`Filter ${displayDocumentType.toLowerCase()} submissions by status`}
      >
        {statusOptions.map((status) => {
          const count =
            status === "All" ? documents.length : statusCounts[status] || 0;

          return (
            <button
              key={status}
              type="button"
              role="tab"
              aria-selected={activeStatusFilter === status}
              onClick={() => setStatusFilter(status)}
              className={`whitespace-nowrap rounded-lg px-4 py-2 text-xs font-bold transition-colors ${
                activeStatusFilter === status
                  ? "bg-[#4A0E17] text-white shadow-sm"
                  : "text-slate-600 hover:bg-white"
              }`}
            >
              {statusFilterLabels[status] || status} ({count})
            </button>
          );
        })}
      </div>

      {loadError && (
        <div className="flex flex-col items-start justify-between gap-3 border-l-4 border-rose-500 bg-rose-50 px-4 py-3 sm:flex-row sm:items-center">
          <p className="text-xs font-semibold text-rose-800">{loadError}</p>
          <button
            type="button"
            onClick={loadDocuments}
            className="text-xs font-extrabold text-rose-800 underline underline-offset-2"
          >
            Try again
          </button>
        </div>
      )}

      {!loadError && filteredDocuments.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
          <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-[#4A0E17]/10 text-[#4A0E17]">
            <FileText className="h-6 w-6" aria-hidden="true" />
          </div>
          <p className="mt-4 text-sm font-bold text-slate-700">
            {searchQuery.trim()
              ? `No ${displayDocumentType.toLowerCase()} found for "${searchQuery.trim()}"`
              : activeStatusFilter === "All"
                ? `No ${displayDocumentType.toLowerCase()} submissions yet`
                : `No ${activeStatusFilter.toLowerCase()} submissions`}
          </p>
          <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-slate-500">
            {searchQuery.trim()
              ? "Try a different keyword or clear the search to see all submissions in this view."
              : isPlan
                ? "Submit the Organization Plan for this academic year to unlock meetings and resolutions."
                : "Generate a report from the approved plan, activities, meetings, resolutions, and proof photos."}
          </p>
          {searchQuery.trim() ? (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="mt-4 rounded-lg border border-[#4A0E17]/30 px-4 py-2 text-xs font-bold text-[#4A0E17] hover:bg-[#4A0E17]/5"
            >
              Clear search
            </button>
          ) : (
            canManageActiveSubmissions &&
            activeStatusFilter === "All" && (
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                {documentType === "Annual Report" && (
                  <button
                    type="button"
                    onClick={() =>
                      setReportModal({ mode: "create", document: null })
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-transparent bg-[#4A0E17] px-4 py-2.5 text-xs font-extrabold text-white hover:bg-[#601520]"
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    Generate accomplishment report
                  </button>
                )}
                {isPlan && !hasActivePlan && (
                  <button
                    type="button"
                    onClick={openCreateModal}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#4A0E17]/30 bg-white px-4 py-2.5 text-xs font-extrabold text-[#4A0E17] hover:bg-[#4A0E17]/5"
                  >
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    New Organization Plan
                  </button>
                )}
              </div>
            )
          )}
        </div>
      ) : (
        !loadError && (
          <div className="space-y-4 rounded-2xl border border-slate-200/70 bg-slate-100/70 p-4 sm:p-5">
            {filteredDocuments.map((item) => {
              const isActionable =
                isReviewer && item.status === config.expectedStatus;
              const isLockedPlan = isPlan && hasLockedApprovedPlan(item);
              const canManage =
                canManageActiveSubmissions &&
                !isLockedPlan &&
                [
                  "Draft",
                  "Pending President Review",
                  "Pending Adviser Review",
                  "Rejected",
                ].includes(item.status);
              const canAddProject =
                canManageActiveSubmissions &&
                isLockedPlan &&
                (item.status === "Approved" ||
                  item.status === "Rejected" ||
                  String(item.status || "").startsWith("Pending "));
              const additionTag = getProjectAdditionTag(item);
              const additionTagClass =
                item.status === "Rejected"
                  ? "border-rose-200 bg-rose-50 text-rose-700"
                  : "border-amber-200 bg-amber-50 text-amber-800";
              const statusLabel = getDocumentStatusLabel(item);
              const submittedByName =
                isPlan && item.preparedBy?.name
                  ? item.preparedBy.name
                  : item.createdBy?.name || "Organization officer";
              const submittedAt =
                item.status === "Draft"
                  ? item.updatedAt
                  : isPlan && item.preparedBy?.preparedAt
                    ? item.preparedBy.preparedAt
                    : item.createdAt;
              const isActing = actionId === item._id;
              const isExpanded = expandedDocuments.has(item._id);
              const hasPreparedBy =
                isPlan && Boolean(item.preparedBy?.preparedAt);
              const hasReviews = reviewStages.some(
                ([field]) => item[field]?.reviewedAt,
              );

              return (
                <article
                  key={item._id}
                  className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
                >
                  <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-start">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="min-w-0 text-sm font-extrabold text-[#4A0E17] capitalize">
                          {item.title}
                        </h3>
                        {["admin", "director"].includes(reviewRole) &&
                          item.org && (
                            <span className="rounded-md border border-[#4A0E17]/20 bg-[#4A0E17]/5 px-2 py-0.5 text-[10px] font-extrabold text-[#4A0E17]">
                              {item.org.acronym || item.org.name}
                            </span>
                          )}
                        <span
                          className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                            statusClasses[item.status] ||
                            "border-slate-200 bg-slate-50 text-slate-700"
                          }`}
                        >
                          {statusLabel}
                        </span>
                        {additionTag && (
                          <span
                            className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${additionTagClass}`}
                          >
                            {additionTag}
                          </span>
                        )}
                      </div>
                      <p className="mt-2 text-xs font-semibold text-slate-600">
                        {item.schoolYear}
                        {isPlan ? " · Academic Year" : ` · ${item.semester}`}
                        {isPlan && Number(item.totalBudget) > 0
                          ? ` · ₱${formatPeso(item.totalBudget)}`
                          : ""}
                      </p>
                      <p className="mt-1 text-[11px] text-slate-400">
                        {item.status === "Draft" ? "Last saved" : "Submitted by"}{" "}
                        {submittedByName} on {formatDate(submittedAt)}
                      </p>
                      {isLockedPlan && (
                        <p className="mt-1 text-[11px] font-semibold text-slate-400">
                          Approved projects are locked. Only new projects can
                          be added.
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {documentType === "Annual Report" &&
                        item.accomplishment && (
                          <button
                            type="button"
                            onClick={() =>
                              setReportModal({ mode: "view", document: item })
                            }
                            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-600 hover:border-[#4A0E17] hover:text-[#4A0E17]"
                          >
                            View report
                          </button>
                        )}
                      {documentType === "Annual Report" &&
                        item.accomplishment &&
                        canManage &&
                        ["Pending Adviser Review", "Rejected"].includes(
                          item.status,
                        ) && (
                          <button
                            type="button"
                            onClick={() =>
                              setReportModal({ mode: "edit", document: item })
                            }
                            className="rounded-lg border border-[#4A0E17]/30 bg-white px-3 py-2 text-xs font-bold text-[#4A0E17] hover:bg-[#4A0E17]/5"
                          >
                            Edit report
                          </button>
                        )}
                      <button
                        type="button"
                        onClick={() => toggleDocumentExpanded(item._id)}
                        aria-expanded={isExpanded}
                        className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-600 hover:border-[#4A0E17] hover:text-[#4A0E17]"
                      >
                        {isExpanded ? "Hide full" : "Show full"}
                        <ChevronDown
                          className={`h-3.5 w-3.5 transition-transform ${
                            isExpanded ? "rotate-180" : ""
                          }`}
                          aria-hidden="true"
                        />
                      </button>
                      {canAddProject && item.status === "Approved" && (
                        <button
                          type="button"
                          onClick={() => handleAddProject(item)}
                          className="rounded-lg border border-transparent bg-[#4A0E17] px-3 py-2 text-xs font-extrabold text-white hover:bg-[#601520]"
                        >
                          Add project
                        </button>
                      )}
                      {canAddProject &&
                        item.status !== "Approved" &&
                        item.status !== "Rejected" && (
                          <button
                            type="button"
                            onClick={() => openEditModal(item)}
                            className="rounded-lg border border-[#4A0E17]/30 bg-white px-3 py-2 text-xs font-bold text-[#4A0E17] hover:bg-[#4A0E17]/5"
                          >
                            Continue adding
                          </button>
                        )}
                      {canAddProject && item.status === "Rejected" && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditModal(item)}
                            className="rounded-lg border border-[#4A0E17]/30 bg-white px-3 py-2 text-xs font-bold text-[#4A0E17] hover:bg-[#4A0E17]/5"
                          >
                            Revise new project
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDiscardAddition(item)}
                            disabled={deletingId === item._id}
                            className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                          >
                            {deletingId === item._id
                              ? "Discarding..."
                              : "Discard new project"}
                          </button>
                        </>
                      )}
                      {canManage && (
                        <button
                          type="button"
                          onClick={() => openEditModal(item)}
                          className="rounded-lg border border-[#4A0E17]/30 bg-white px-3 py-2 text-xs font-bold text-[#4A0E17] hover:bg-[#4A0E17]/5"
                        >
                          {item.status === "Rejected"
                            ? "Revise"
                            : item.status === "Draft"
                              ? "Edit draft"
                              : "Edit"}
                        </button>
                      )}
                      {item.status === "Rejected" &&
                        getRejectionReview(item) && (
                          <button
                            type="button"
                            onClick={() => setRejectionDocument(item)}
                            className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100"
                          >
                            View comment
                          </button>
                        )}
                      {canManage && (
                        <button
                          type="button"
                          onClick={() => handleDelete(item)}
                          disabled={deletingId === item._id}
                          className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                        >
                          {deletingId === item._id ? "Deleting..." : "Delete"}
                        </button>
                      )}
                    </div>
                  </div>

                  {isExpanded && (
                    <>
                      {isPlan && item.plan && (
                        <div className="mt-4 border-t border-slate-100 pt-4">
                          <OrganizationPlanDetails
                            plan={item.plan}
                            totalBudget={item.totalBudget}
                          />
                        </div>
                      )}

                  {(item.attachments?.length || 0) > 0 && (
                    <div className="mt-4 border-t border-slate-100 pt-4">
                      <p className="text-[11px] font-extrabold uppercase text-slate-400">
                        Attachments ({item.attachments?.length || 0})
                      </p>
                      <div className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                        {(item.attachments || []).map((attachment) => (
                          <a
                            key={attachment._id}
                            href={`${apiOrigin}${attachment.path}`}
                            target="_blank"
                            rel="noreferrer"
                            className="flex min-w-0 items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 hover:border-[#4A0E17]/35 hover:bg-white"
                          >
                            <FileText
                              className="h-4 w-4 shrink-0 text-[#4A0E17]"
                              aria-hidden="true"
                            />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[11px] font-bold text-slate-700">
                                {attachment.originalName}
                              </span>
                              <span className="block text-[10px] text-slate-400">
                                {formatFileSize(attachment.size)}
                              </span>
                            </span>
                            <Download
                              className="h-3.5 w-3.5 shrink-0 text-slate-400"
                              aria-hidden="true"
                            />
                          </a>
                        ))}
                      </div>
                    </div>
                  )}

                  {(hasPreparedBy || hasReviews) && (
                    <div className="mt-4 grid gap-3 border-t border-slate-100 pt-4 md:grid-cols-2">
                      {hasPreparedBy && (
                        <div className="border-l-2 border-[#4A0E17]/40 pl-3 text-xs">
                          <p className="font-extrabold text-slate-700">
                            Prepared by
                          </p>
                          <p className="mt-1 text-[11px] text-slate-400">
                            {item.preparedBy.name || "Organization officer"} ·{" "}
                            {formatDate(item.preparedBy.preparedAt)}
                          </p>
                        </div>
                      )}
                      {reviewStages.map(([field, label]) => {
                        const review = item[field];
                        if (!review?.reviewedAt) return null;
                        return (
                          <div
                            key={field}
                            className="border-l-2 border-slate-300 pl-3 text-xs"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="font-extrabold text-slate-700">
                                {label}
                              </p>
                              <span
                                className={`text-[10px] font-extrabold ${review.decision === "Approved" ? "text-emerald-700" : "text-rose-700"}`}
                              >
                                {review.decision}
                              </span>
                            </div>
                            <p className="mt-1 text-[11px] text-slate-400">
                              {review.reviewedBy?.name || label} ·{" "}
                              {formatDate(review.reviewedAt)}
                            </p>
                            {review.remarks && (
                              <p className="mt-1.5 whitespace-pre-wrap text-xs leading-5 text-slate-600">
                                {review.remarks}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                    </>
                  )}

                  {isActionable && (
                    <div className="mt-4 border-t border-slate-200 bg-slate-50 px-4 py-4">
                      <div className="grid gap-3 md:grid-cols-2">
                        <div>
                          <label
                            htmlFor={`review-reason-${item._id}`}
                            className="text-xs font-extrabold text-slate-700"
                          >
                            Reason
                          </label>
                          <select
                            id={`review-reason-${item._id}`}
                            value={getRejectionReasonValue(
                              reviewRemarks[item._id],
                            )}
                            onChange={(event) =>
                              handleReasonChange(item._id, event.target.value)
                            }
                            disabled={isActing}
                            className="mt-2 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 outline-none focus:border-[#4A0E17] focus:ring-2 focus:ring-[#4A0E17]/10"
                          >
                            <option value="">Select a reason</option>
                            {REJECTION_REASONS.map((reason) => (
                              <option key={reason} value={reason}>
                                {reason}
                              </option>
                            ))}
                            <option value="Others">Others</option>
                          </select>
                        </div>
                        <div>
                          <label
                            htmlFor={`review-remarks-${item._id}`}
                            className="text-xs font-extrabold text-slate-700"
                          >
                            Review remarks (required to reject)
                          </label>
                          <textarea
                            id={`review-remarks-${item._id}`}
                            value={reviewRemarks[item._id] || ""}
                            onChange={(event) =>
                              updateRemarks(item._id, event.target.value)
                            }
                            maxLength={500}
                            rows={2}
                            disabled={isActing}
                            className="mt-2 w-full resize-none rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-[#4A0E17] focus:ring-2 focus:ring-[#4A0E17]/10"
                          />
                        </div>
                      </div>
                      <div className="mt-3 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                        <button
                          type="button"
                          onClick={() => handleReview(item, "Rejected")}
                          disabled={
                            isActing ||
                            !String(reviewRemarks[item._id] || "").trim()
                          }
                          className="inline-flex items-center justify-center gap-2 rounded-md border border-rose-300 bg-white px-4 py-2.5 text-xs font-extrabold text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {isActing ? (
                            <LoaderCircle
                              className="h-4 w-4 animate-spin"
                              aria-hidden="true"
                            />
                          ) : (
                            <X className="h-4 w-4" aria-hidden="true" />
                          )}
                          Reject
                        </button>
                        <button
                          type="button"
                          onClick={() => handleReview(item, "Approved")}
                          disabled={isActing}
                          className="inline-flex items-center justify-center gap-2 rounded-md bg-emerald-700 px-4 py-2.5 text-xs font-extrabold text-white hover:bg-emerald-800"
                        >
                          {isActing ? (
                            <LoaderCircle
                              className="h-4 w-4 animate-spin"
                              aria-hidden="true"
                            />
                          ) : (
                            <Check className="h-4 w-4" aria-hidden="true" />
                          )}
                          {reviewRole === "admin"
                            ? "Final approve"
                            : "Validate and forward"}
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )
      )}

      {isModalOpen &&
        (isPlan ? (
          <OrganizationPlanModal
            document={editingDocument}
            activePeriod={{
              academicYear: activeSchoolYear,
              semester: activeSemester,
            }}
            onClose={() => {
              setIsModalOpen(false);
              setEditingDocument(undefined);
            }}
            onSaved={handleSaved}
          />
        ) : (
          <OrganizationDocumentModal
            documentType={documentType}
            documentLabel={displayDocumentType}
            document={editingDocument}
            activePeriod={{
              academicYear: activeSchoolYear,
              semester: activeSemester,
            }}
            onClose={() => {
              setIsModalOpen(false);
              setEditingDocument(undefined);
            }}
            onSaved={handleSaved}
          />
        ))}

      {rejectionDocument && (
        <ResolutionRejectionModal
          resolution={rejectionDocument}
          isOpen={Boolean(rejectionDocument)}
          subject={isPlan ? "organization plan" : "accomplishment report"}
          onClose={() => setRejectionDocument(null)}
        />
      )}

      {reportModal && documentType === "Annual Report" && (
        <AccomplishmentReportModal
          key={`${reportModal.mode}:${reportModal.document?._id || "new"}`}
          mode={reportModal.mode}
          document={reportModal.document}
          activePeriod={{
            academicYear: activeSchoolYear,
            semester: activeSemester,
          }}
          currentUser={currentUser}
          onClose={() => setReportModal(null)}
          onSaved={() => {
            loadDocuments();
          }}
        />
      )}
    </div>
  );
}
