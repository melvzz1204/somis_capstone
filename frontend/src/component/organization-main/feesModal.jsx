import { useState, useEffect, useMemo, useRef } from "react";
import API from "../../api/axios";
import {
  CLEARANCE_ACADEMIC_YEAR,
} from "../../util/clearanceStatus";
import {
  ACADEMIC_PERIOD_SEMESTERS,
  getAcademicYearOptions,
  getEffectiveAcademicPeriod,
} from "../../util/academicPeriod";
import { capitalizeTitle } from "../../util/textFormat";
import { composeAudienceLabel } from "../../util/audienceOptions";
import { useToast } from "../../util/toastContext";

// Inline Icon Components
const CreditCardIcon = ({ className = "w-4 h-4" }) => (
  <svg
    className={className}
    fill="none"
    stroke="currentColor"
    viewBox="0 0 24 24"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      d="M3 10h18M7 15h1m4 0h1m-7 4h12a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z"
    />
  </svg>
);

const CloseIcon = ({ className = "w-4 h-4" }) => (
  <svg
    className={className}
    fill="none"
    stroke="currentColor"
    viewBox="0 0 24 24"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      d="M6 18L18 6M6 6l12 12"
    />
  </svg>
);

// Helper to ensure options work seamlessly whether passed as strings or { value, label } objects
const normalizeOptions = (options = []) =>
  options.map((opt) =>
    typeof opt === "object" && opt !== null
      ? opt
      : { value: String(opt), label: String(opt) },
  );

const hasCompleteDuesPlan = (proposal) =>
  Boolean(
    proposal?.requiresFeeCollection &&
      String(proposal.duesCollectionTitle || "").trim() &&
      String(proposal.duesCollectionCategory || "").trim() &&
      Number(proposal.duesCollectionAmount) > 0,
  );

const TARGET_YEAR_VALUES = [
  "All",
  "1st Year",
  "2nd Year",
  "3rd Year",
  "4th Year",
  "5th Year+",
];

// The collection audience always follows the adopted resolution. Collection
// only resolutions bill all members for the dues-specific year, while activity
// resolutions carry the program and year chosen on the proposal.
const resolutionAudienceFor = (resolution) => {
  const plan = resolution?.activityProposal || {};
  if (plan.proposalType === "collection") {
    return {
      targetAudience: "All org members",
      targetProgram: "",
      targetYearLevel: TARGET_YEAR_VALUES.includes(
        plan.duesCollectionTargetYearLevel,
      )
        ? plan.duesCollectionTargetYearLevel
        : "All",
    };
  }

  const year = String(plan.targetYearLevel || "").trim();
  const program = String(plan.targetProgram || "").trim();
  return {
    targetAudience:
      String(plan.targetAudience || "").trim() ||
      composeAudienceLabel({
        program,
        year: TARGET_YEAR_VALUES.includes(year) && year !== "All" ? year : "",
        section: plan.targetSection,
      }),
    targetProgram: program,
    targetYearLevel: TARGET_YEAR_VALUES.includes(year) ? year : "All",
  };
};

const DEFAULT_SEMESTERS = ACADEMIC_PERIOD_SEMESTERS;
const DEFAULT_TARGET_LEVELS = [
  { value: "All", label: "All Students" },
  { value: "1st Year", label: "1st Year Only" },
  { value: "2nd Year", label: "2nd Year Only" },
  { value: "3rd Year", label: "3rd Year Only" },
  { value: "4th Year", label: "4th Year Only" },
  { value: "5th Year+", label: "5th Year & Above" },
];
const DIRECT_FEE_CATEGORIES = ["General", "Activity", "Clearance", "Others"];
const AUDIENCE_OPTIONS = [
  { value: "All org members", label: "All members" },
  { value: "BSIT", label: "BSIT" },
  { value: "BSIS", label: "BSIS" },
  { value: "All Org Officers", label: "All Org Officers" },
];
const isProgramAudience = (value) =>
  Boolean(value) &&
  value !== "All org members" &&
  value !== "All Org Officers" &&
  !String(value).startsWith("All ");

export default function FeeModal({
  isOpen,
  onClose,
  onSubmitSuccess,
  onManageDuesTypes,
  org,
  user,
  fee = null,
  // DYNAMIC CONFIGURATION PROPS (Override via parent component or API)
  semesters: rawSemesters = DEFAULT_SEMESTERS,
  targetLevels: rawTargetLevels = DEFAULT_TARGET_LEVELS,
  academicYears: rawAcademicYears,
}) {
  const { showToast } = useToast();
  const orgDisplayName =
    org?.name || user?.organization?.name || user?.org?.name || "Organization";

  // Keep normalized option arrays stable between renders. Recreating these
  // arrays on every keystroke retriggers the form reset effect and prevents
  // controlled inputs such as amount and description from retaining input.
  const semesters = useMemo(
    () => normalizeOptions(rawSemesters),
    [rawSemesters],
  );
  const targetLevels = useMemo(
    () => normalizeOptions(rawTargetLevels),
    [rawTargetLevels],
  );

  // Academic years are controlled by the OVPSAS period. The fallback list is
  // kept only for the first render before the active period is available.
  const activePeriod = getEffectiveAcademicPeriod(org || user?.organization);
  const defaultAYs = useMemo(
    () =>
      Array.from(
        new Set([
          ...getAcademicYearOptions(activePeriod.academicYear),
          CLEARANCE_ACADEMIC_YEAR.replace(/\s+/g, ""),
        ]),
      ),
    [activePeriod.academicYear],
  );
  const academicYears = useMemo(
    () => normalizeOptions(rawAcademicYears || defaultAYs),
    [rawAcademicYears, defaultAYs],
  );

  // Form State
  const [formData, setFormData] = useState({
    source: "resolution",
    duesTypeId: "",
    feeCategory: "",
    customFeeName: "",
    amount: "",
    academicYear: "",
    semester: "",
    targetAudience: "All org members",
    targetProgram: "",
    targetYearLevel: "",
    dueDate: "",
    description: "",
    resolutionId: "",
    requiresClearance: false,
  });

  const [duesTypes, setDuesTypes] = useState([]);
  const [duesTypesLoading, setDuesTypesLoading] = useState(false);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [targetMembers, setTargetMembers] = useState([]);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState("");
  const [adoptedResolutions, setAdoptedResolutions] = useState([]);
  const [resolutionsLoading, setResolutionsLoading] = useState(false);
  // Adopted resolutions already funding an active collection. They stay
  // visible but unselectable so a resolution is not collected on twice.
  const [usedResolutionIds, setUsedResolutionIds] = useState(() => new Set());
  const unitAmount = Number(formData.amount) || 0;
  const projectedTotal = targetMembers.length * unitAmount;
  // Reset only when the modal opens for a different target. Option arrays can
  // change identity on a parent refresh, and resetting on those would wipe a
  // resolution or amount the user has already picked.
  const resetKeyRef = useRef(null);
  const resetTimerRef = useRef(null);

  // Initialize or reset form defaults when modal opens or its source data
  // changes, not on every form value update.
  useEffect(() => {
    if (!isOpen) {
      resetKeyRef.current = null;
      if (resetTimerRef.current) window.clearTimeout(resetTimerRef.current);
      return undefined;
    }

    const resetKey = fee?._id ? `fee:${fee._id}` : "new";
    if (resetKeyRef.current === resetKey) return undefined;
    resetKeyRef.current = resetKey;

    resetTimerRef.current = window.setTimeout(() => {
      setFormData({
        source: fee?.source === "direct" ? "direct" : "resolution",
        duesTypeId: fee?.duesType?._id || fee?.duesType || "",
        feeCategory: fee?.category || "",
        customFeeName: fee?.title || "",
        amount: fee?.amount ?? "",
        academicYear:
          fee?.academicYear ||
          activePeriod.academicYear ||
          academicYears[0]?.value ||
          "",
        semester:
          fee?.semester || activePeriod.semester || semesters[0]?.value || "",
        targetAudience: fee?.targetAudience || "All org members",
        targetProgram: fee?.targetProgram || "",
        targetYearLevel:
          fee?.targetYearLevel || targetLevels[0]?.value || "All",
        dueDate: fee?.dueDate
          ? new Date(fee.dueDate).toISOString().slice(0, 10)
          : "",
        description: fee?.description || "",
        resolutionId: fee?.resolution?._id || fee?.resolution || "",
        requiresClearance: fee?.requiresClearance === true,
      });
      setErrorMsg("");
    }, 0);

    return undefined;
  }, [
    isOpen,
    fee,
    academicYears,
    semesters,
    targetLevels,
    activePeriod.academicYear,
    activePeriod.semester,
  ]);

  useEffect(() => {
    if (!isOpen) return undefined;
    let isCurrent = true;
    const timer = window.setTimeout(() => {
      setDuesTypesLoading(true);
      API.get("/dues-types", {
        params: {
          ...(fee?.source === "direct" ? { includeArchived: "true" } : {}),
        },
      })
        .then((response) => {
          if (!isCurrent) return;
          const data = response?.data || response;
          setDuesTypes(Array.isArray(data) ? data : []);
        })
        .catch(() => {
          if (isCurrent) setDuesTypes([]);
        })
        .finally(() => {
          if (isCurrent) setDuesTypesLoading(false);
        });
    }, 0);
    return () => {
      isCurrent = false;
      window.clearTimeout(timer);
    };
  }, [isOpen, fee?._id, fee?.source]);

  useEffect(() => {
    if (!isOpen || !formData.targetYearLevel) return undefined;

    let isCurrentRequest = true;

    Promise.resolve().then(() => {
      if (!isCurrentRequest) return;
      setTargetMembers([]);
      setPreviewError("");
      setPreviewLoading(true);
    });

    API.get("/fees/target-preview", {
      params: {
        targetYearLevel: formData.targetYearLevel,
        ...(formData.targetAudience
          ? { targetAudience: formData.targetAudience }
          : {}),
        ...(formData.targetProgram
          ? { targetProgram: formData.targetProgram }
          : {}),
      },
    })
      .then((response) => {
        if (!isCurrentRequest) return;
        setTargetMembers(response.data?.targetMembers || []);
      })
      .catch((error) => {
        if (!isCurrentRequest) return;
        setPreviewError(
          error.message || "Could not fetch the targeted student accounts.",
        );
      })
      .finally(() => {
        if (isCurrentRequest) setPreviewLoading(false);
      });

    return () => {
      isCurrentRequest = false;
    };
  }, [
    isOpen,
    formData.targetYearLevel,
    formData.source,
    formData.targetAudience,
    formData.targetProgram,
  ]);

  // A fee drive must be authorized by an adopted resolution. Load the options
  // so the president can attach one (required for new collections). Options
  // already linked to an active collection are marked unselectable.
  useEffect(() => {
    if (!isOpen) return undefined;

    let isCurrentRequest = true;

    Promise.resolve().then(() => {
      if (isCurrentRequest) setResolutionsLoading(true);
    });

    Promise.all([
      API.get("/resolutions/adopted"),
      API.get("/fees", { params: { includeArchived: "true" } }).catch(() => ({
        data: [],
      })),
    ])
      .then(([adoptedResponse, feesResponse]) => {
        if (!isCurrentRequest) return;
        setAdoptedResolutions(
          Array.isArray(adoptedResponse?.data) ? adoptedResponse.data : [],
        );
        const fees = Array.isArray(feesResponse?.data)
          ? feesResponse.data
          : [];
        setUsedResolutionIds(
          new Set(
            fees
              .filter((item) => !item?.treasurerArchived)
              .map((item) => {
                const linked = item?.resolution;
                const id =
                  linked && typeof linked === "object"
                    ? linked._id || linked.id
                    : linked;
                return id ? String(id) : null;
              })
              .filter(Boolean),
          ),
        );
      })
      .catch(() => {
        if (isCurrentRequest) {
          setAdoptedResolutions([]);
          setUsedResolutionIds(new Set());
        }
      })
      .finally(() => {
        if (isCurrentRequest) setResolutionsLoading(false);
      });

    return () => {
      isCurrentRequest = false;
    };
  }, [isOpen]);

  // Keep the collection audience aligned with the selected resolution. The
  // audience is read-only in resolution mode, so it always mirrors the
  // resolution even when editing an older collection.
  useEffect(() => {
    if (!isOpen || formData.source !== "resolution") return undefined;
    const selected = adoptedResolutions.find(
      (item) => String(item._id) === String(formData.resolutionId),
    );
    if (!selected) return undefined;
    const audience = resolutionAudienceFor(selected);
    const timer = window.setTimeout(() => {
      setFormData((prev) => {
        if (
          prev.targetAudience === audience.targetAudience &&
          prev.targetProgram === audience.targetProgram &&
          prev.targetYearLevel === audience.targetYearLevel
        ) {
          return prev;
        }
        return { ...prev, ...audience };
      });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [isOpen, formData.source, formData.resolutionId, adoptedResolutions]);

  if (!isOpen) return null;

  const selectedResolution = adoptedResolutions.find(
    (item) => String(item._id) === String(formData.resolutionId),
  );
  const selectedPlan = selectedResolution?.activityProposal || null;
  const resolutionAudience = resolutionAudienceFor(selectedResolution);
  const categoryDisplay =
    String(selectedPlan?.duesCollectionCategoryLabel || "").trim() ||
    String(selectedPlan?.duesCollectionCategory || "").trim() ||
    formData.feeCategory ||
    "";
  const planFieldHint = formData.resolutionId
    ? "Filled from the adopted resolution's plan project and cannot be edited."
    : "Select an adopted resolution to fill these details.";

  // Helper to locate Org ID dynamically across all user/org payload variations
  const getOrgId = () => {
    if (org) {
      if (typeof org === "string") return org;
      if (org._id) return org._id;
      if (org.id) return org.id;
    }

    const currentUser =
      user || JSON.parse(localStorage.getItem("user") || "{}");
    if (currentUser) {
      if (typeof currentUser.org === "string") return currentUser.org;
      if (currentUser.org?._id) return currentUser.org._id;
      if (currentUser.org?.id) return currentUser.org.id;
      if (currentUser.orgId) return currentUser.orgId;
      if (currentUser.organizationId) return currentUser.organizationId;
      if (currentUser.organization?._id) return currentUser.organization._id;
      if (currentUser.organization?.id) return currentUser.organization.id;
      if (currentUser._id && currentUser.role === "org_admin")
        return currentUser._id;
    }

    return null;
  };

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    const nextValue =
      type === "checkbox"
        ? checked
        : name === "customFeeName"
          ? capitalizeTitle(value)
          : value;
    setFormData((prev) => ({ ...prev, [name]: nextValue }));
  };

  const handleSourceChange = (source) => {
    setFormData((prev) => ({
      ...prev,
      source,
      targetAudience: "All org members",
      targetProgram: "",
      targetYearLevel: "All",
      ...(source === "resolution" ? { duesTypeId: "" } : { resolutionId: "" }),
    }));
    setErrorMsg("");
  };

  const handleDuesTypeChange = (event) => {
    const duesTypeId = event.target.value;
    const selected = duesTypes.find(
      (item) => String(item._id) === duesTypeId,
    );
    setFormData((prev) => ({
      ...prev,
      duesTypeId,
      ...(selected
        ? {
            feeCategory: selected.category || "General",
            customFeeName: selected.name || "",
            amount:
              Number(selected.defaultAmount) > 0
                ? String(selected.defaultAmount)
                : "",
            targetAudience:
              selected.defaultTargetAudience || "All org members",
            targetProgram: isProgramAudience(
              selected.defaultTargetAudience,
            )
              ? selected.defaultTargetAudience
              : "",
            targetYearLevel: selected.defaultTargetYearLevel || "All",
            requiresClearance: Boolean(selected.defaultRequiresClearance),
            description: selected.description || "",
          }
        : {}),
    }));
    setErrorMsg("");
  };

  const handleAudienceChange = (event) => {
    const value = event.target.value;
    setFormData((prev) => ({
      ...prev,
      targetAudience: value,
      targetProgram: isProgramAudience(value) ? value : "",
      ...(value === "All Org Officers" ? { targetYearLevel: "All" } : {}),
    }));
    setErrorMsg("");
  };

  const handleResolutionChange = (e) => {
    const resolutionId = e.target.value;
    const selected = adoptedResolutions.find(
      (item) => String(item._id) === resolutionId,
    );
    const plan = selected?.activityProposal || {};
    const audience = resolutionAudienceFor(selected);
    setFormData((prev) => {
      const planCategory = String(plan.duesCollectionCategory || "").trim();
      const planTitle = String(plan.duesCollectionTitle || "").trim();
      const planAmount = Number(plan.duesCollectionAmount);

      return {
        ...prev,
        resolutionId,
        feeCategory: planCategory,
        customFeeName: planTitle,
        amount:
          Number.isFinite(planAmount) && planAmount > 0
            ? String(planAmount)
            : "",
        ...audience,
      };
    });
  };

  // Dynamically resolve title. The collection title field is always visible and
  // prefilled from the resolution's plan project, so it takes priority.
  const resolveTitle = () =>
    formData.customFeeName.trim() || formData.feeCategory;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg("");

    if (previewLoading || previewError || targetMembers.length === 0) {
      const targetError =
        previewError ||
        "Wait for at least one active student account to be fetched.";
      setErrorMsg(targetError);
      showToast?.(targetError, "error");
      return;
    }

    // Resolution-based collections still require an adopted resolution.
    if (!fee && formData.source === "resolution" && !formData.resolutionId) {
      const resolutionError =
        "Select an adopted resolution to authorize this dues collection.";
      setErrorMsg(resolutionError);
      showToast?.(resolutionError, "error");
      return;
    }

    // Direct collections must come from a configured dues type.
    if (!fee && formData.source === "direct" && !formData.duesTypeId) {
      const typeError =
        "Select a dues type before creating a direct collection.";
      setErrorMsg(typeError);
      showToast?.(typeError, "error");
      return;
    }

    setLoading(true);
    const targetOrgId = getOrgId();

    if (!targetOrgId) {
      const missingOrgErr =
        "Organization ID missing. Please log in again or re-select organization.";
      setErrorMsg(missingOrgErr);
      showToast?.(missingOrgErr, "error");
      setLoading(false);
      return;
    }

    // The backend derives organization scope from the authenticated president.
    const payload = {
      title: resolveTitle(),
      category: formData.feeCategory,
      amount: Number(formData.amount),
      academicYear: formData.academicYear,
      semester: formData.semester,
      targetYearLevel: formData.targetYearLevel,
      targetAudience: formData.targetAudience,
      targetProgram: formData.targetProgram,
      dueDate: formData.dueDate, // Raw YYYY-MM-DD from input
      description: formData.description.trim(),
      ...(formData.source === "direct"
        ? { duesTypeId: formData.duesTypeId }
        : { resolutionId: formData.resolutionId }),
      requiresClearance: Boolean(formData.requiresClearance),
    };

    try {
      const response = fee
        ? await API.patch(`/fees/${fee._id}`, payload)
        : formData.source === "direct"
          ? await API.post("/fees/direct", payload)
          : await API.post("/fees", payload);

      showToast?.(
        fee
          ? "Dues Collection updated successfully!"
          : "Dues Collection created successfully!",
        "success",
      );

      const createdFee =
        response.data?.data || response.data?.fee || response.data || payload;
      if (onSubmitSuccess) onSubmitSuccess(createdFee);

      onClose();
    } catch (error) {
      console.error("Failed to create Dues Collection:", error);
      const errMsg =
        error.message ||
        error.response?.data?.message ||
        error.response?.data?.error ||
        "Failed to create Dues Collection. Please check network or inputs.";

      setErrorMsg(errMsg);
      showToast?.(errMsg, "error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-panel max-w-md p-5 sm:p-6 space-y-5">
        {/* MODAL HEADER */}
        <div className="flex items-start justify-between border-b border-slate-100 pb-4">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-[#4A0E17]/10 border border-[#4A0E17]/20 rounded-xl text-[#4A0E17]">
              <CreditCardIcon className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-[#4A0E17]">
                {fee ? "Edit Dues Collection" : "Create Dues Collection"}
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Organization:{" "}
                <span className="font-bold text-[#7A610D] bg-[#D4AF37]/15 border border-[#D4AF37]/30 px-2 py-0.5 rounded-md inline-block">
                  {orgDisplayName}
                </span>
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <CloseIcon className="w-4 h-4" />
          </button>
        </div>

        {/* ERROR NOTIFICATION */}
        {errorMsg && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 font-medium">
            {errorMsg}
          </div>
        )}

        {/* FORM BODY */}
        <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
          <div>
            <label className="block font-bold text-slate-700 mb-1">
              Collection Source
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={Boolean(fee)}
                onClick={() => handleSourceChange("resolution")}
                className={`rounded-lg border px-3 py-2 text-[11px] font-bold transition ${
                  formData.source === "resolution"
                    ? "border-[#4A0E17] bg-[#4A0E17] text-white"
                    : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                } disabled:cursor-not-allowed disabled:opacity-60`}
              >
                From adopted resolution
              </button>
              <button
                type="button"
                disabled={Boolean(fee)}
                onClick={() => handleSourceChange("direct")}
                className={`rounded-lg border px-3 py-2 text-[11px] font-bold transition ${
                  formData.source === "direct"
                    ? "border-[#4A0E17] bg-[#4A0E17] text-white"
                    : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                } disabled:cursor-not-allowed disabled:opacity-60`}
              >
                Direct / Standalone
              </button>
            </div>
          </div>

          {formData.source === "direct" && (
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Dues Type <span className="text-rose-600">*</span>
              </label>
              <select
                name="duesTypeId"
                value={formData.duesTypeId}
                onChange={handleDuesTypeChange}
                disabled={Boolean(fee) || duesTypesLoading}
                required
                className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:border-[#4A0E17] focus:ring-1 focus:ring-[#4A0E17] bg-white font-medium text-slate-800 disabled:bg-slate-100"
              >
                <option value="">
                  {duesTypesLoading
                    ? "Loading dues types..."
                    : "Select a dues type"}
                </option>
                {duesTypes
                  .filter(
                    (type) =>
                      type.status === "active" ||
                      String(type._id) === String(formData.duesTypeId),
                  )
                  .map((type) => {
                    const editingTypeId = String(
                      fee?.duesType?._id || fee?.duesType || "",
                    );
                    const usedThisYear =
                      Boolean(type.usedThisYear) &&
                      String(type._id) !== editingTypeId;
                    return (
                      <option
                        key={type._id}
                        value={type._id}
                        disabled={usedThisYear}
                      >
                        {type.name}
                        {type.status === "archived" ? " (Archived)" : ""}
                        {usedThisYear ? " - already used this AY" : ""}
                      </option>
                    );
                  })}
              </select>
              {!duesTypesLoading && duesTypes.length === 0 && (
                <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-900">
                  No dues types yet.{" "}
                  {onManageDuesTypes && (
                    <button
                      type="button"
                      onClick={onManageDuesTypes}
                      className="font-black underline"
                    >
                      Create a dues type first
                    </button>
                  )}
                </div>
              )}
              <p className="mt-1 text-[11px] font-medium text-slate-500">
                Direct collections do not need an organization plan or
                resolution. The adviser still approves the collection.
              </p>
            </div>
          )}

          {formData.source === "resolution" && (
          <div>
            <label className="block font-bold text-slate-700 mb-1">
              Authorizing Resolution{" "}
              {!fee && <span className="text-rose-600">*</span>}
            </label>
            <select
              name="resolutionId"
              value={formData.resolutionId}
              onChange={handleResolutionChange}
              disabled={Boolean(fee) || resolutionsLoading}
              required={!fee}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:border-[#4A0E17] focus:ring-1 focus:ring-[#4A0E17] bg-white font-medium text-slate-800 disabled:bg-slate-100"
            >
              <option value="">
                {resolutionsLoading
                  ? "Loading adopted resolutions..."
                  : "Select an adopted resolution"}
              </option>
              {adoptedResolutions
                .filter(
                  (resolution) =>
                    hasCompleteDuesPlan(resolution.activityProposal) ||
                    (fee &&
                      String(resolution._id) ===
                        String(fee?.resolution?._id || fee?.resolution)),
                )
                .map((resolution) => {
                  const isUsed = usedResolutionIds.has(
                    String(resolution._id),
                  );
                  const label = [resolution.resolutionNumber, resolution.title]
                    .filter(Boolean)
                    .join(", ");
                  return (
                    <option
                      key={resolution._id}
                      value={resolution._id}
                      disabled={isUsed}
                    >
                      {isUsed ? `Already used: ${label}` : label}
                    </option>
                  );
                })}
            </select>
            {!fee &&
              !resolutionsLoading &&
              adoptedResolutions.filter((resolution) =>
                hasCompleteDuesPlan(resolution.activityProposal),
              ).length === 0 && (
                <p className="mt-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-bold text-amber-800">
                  No adopted resolutions with a dues collection plan are
                  available. Adopt a resolution that requires a dues collection
                  first.
                </p>
              )}
            <p className="mt-1 text-[11px] font-medium text-slate-500">
              {planFieldHint}
            </p>
          </div>
          )}

          {/* FEE CATEGORY (FIXED BY THE RESOLUTION'S PLAN PROJECT) */}
          <div>
            <label className="block font-bold text-slate-700 mb-1">
              Fee Category <span className="text-rose-600">*</span>
            </label>
            {formData.source === "direct" ? (
              <select
                name="feeCategory"
                value={formData.feeCategory}
                onChange={handleChange}
                required
                className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:border-[#4A0E17] focus:ring-1 focus:ring-[#4A0E17] bg-white font-medium text-slate-800"
              >
                {DIRECT_FEE_CATEGORIES.map((category) => (
                  <option key={category} value={category}>
                    {category}
                  </option>
                ))}
              </select>
            ) : (
              <div
                aria-readonly="true"
                className="w-full rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 font-medium text-slate-500"
              >
                {categoryDisplay || "Select an adopted resolution first"}
              </div>
            )}
          </div>

          {/* COLLECTION TITLE */}
          <div>
            <label className="block font-bold text-slate-700 mb-1">
              Collection Title <span className="text-rose-600">*</span>
            </label>
            <input
              type="text"
              name="customFeeName"
              disabled={formData.source !== "direct"}
              placeholder={
                formData.source === "direct"
                  ? "Collection name"
                  : "Filled from the dues plan"
              }
              value={formData.customFeeName}
              onChange={handleChange}
              className={
                formData.source === "direct"
                  ? "w-full rounded-lg border border-slate-200 px-3 py-2 font-medium text-slate-800 focus:outline-none focus:border-[#4A0E17] focus:ring-1 focus:ring-[#4A0E17]"
                  : "w-full cursor-not-allowed rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 font-medium text-slate-500"
              }
            />
          </div>

          {/* PRICING */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <p className="mb-3 text-[10px] font-black uppercase tracking-wider text-slate-500">
              Collection pricing
            </p>
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Dues Amount (₱) <span className="text-rose-600">*</span>
              </label>
              <input
                type="number"
                name="amount"
                min="0.01"
                step="0.01"
                disabled={formData.source !== "direct"}
                placeholder="0.00"
                value={formData.amount}
                onChange={handleChange}
                className={
                  formData.source === "direct"
                    ? "w-full rounded-lg border border-slate-200 px-3 py-2 font-medium text-slate-800 focus:outline-none focus:border-[#4A0E17] focus:ring-1 focus:ring-[#4A0E17]"
                    : "w-full cursor-not-allowed rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 font-medium text-slate-500"
                }
              />
            </div>
          </div>
          {formData.source === "direct" ? (
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Target Audience
              </label>
              <select
                name="targetAudience"
                value={formData.targetAudience}
                onChange={handleAudienceChange}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-medium text-slate-800 focus:outline-none focus:border-[#4A0E17] focus:ring-1 focus:ring-[#4A0E17]"
              >
                {AUDIENCE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-[11px] font-medium text-slate-500">
                All Org Officers targets only the officer roster.
              </p>
            </div>
          ) : (
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Target Audience
              </label>
              <div
                aria-readonly="true"
                className="w-full rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 font-medium text-slate-500"
              >
                {resolutionAudience?.targetAudience ||
                  "Select an adopted resolution first"}
              </div>
              <p className="mt-1 text-[11px] font-medium text-slate-500">
                Follows the selected resolution and cannot be edited.
              </p>
            </div>
          )}
          <div>
            <label className="block font-bold text-slate-700 mb-1">
              Due Date <span className="text-rose-600">*</span>
            </label>
            <input
              type="date"
              name="dueDate"
              required
              value={formData.dueDate}
              onChange={handleChange}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:border-[#4A0E17] focus:ring-1 focus:ring-[#4A0E17] font-medium text-slate-800"
            />
          </div>

          {/* ACADEMIC YEAR & SEMESTER */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Academic Year <span className="text-rose-600">*</span>
              </label>
              <div
                aria-readonly="true"
                className="w-full rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 font-medium text-slate-500"
              >
                {formData.academicYear
                  ? `AY ${formData.academicYear}`
                  : "Set by OVPSAS"}
              </div>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Semester <span className="text-rose-600">*</span>
              </label>
              <div
                aria-readonly="true"
                className="w-full rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 font-medium text-slate-500"
              >
                {formData.semester || "Set by OVPSAS"}
              </div>
            </div>
          </div>
          <p className="text-[11px] font-medium text-slate-500">
            The academic period is set by OVPSAS and cannot be edited.
          </p>

          {/* COLLECTION COVERAGE. The target group comes from the authorizing
              resolution instead of a manual picker. */}
          <div className="space-y-2">
            <div className="rounded-lg border border-[#D4AF37]/40 bg-[#D4AF37]/10 p-3">
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-700">
                    {previewLoading
                      ? "Checking available members..."
                      : `${targetMembers.length} member${
                          targetMembers.length === 1 ? "" : "s"
                        } will be included`}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-[10px] font-bold text-slate-500">
                    Expected total
                  </p>
                  <p className="text-base font-black text-[#4A0E17]">
                    ₱
                    {projectedTotal.toLocaleString("en-PH", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </p>
                </div>
              </div>

              {!previewLoading &&
                (previewError || targetMembers.length === 0) && (
                  <p className="mt-2 border-t border-amber-200 pt-2 text-[11px] font-bold text-amber-800">
                    {previewError ||
                      "No eligible roster members currently match this collection."}
                  </p>
                )}
            </div>
          </div>

          {/* CLEARANCE REQUIREMENT */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                name="requiresClearance"
                checked={Boolean(formData.requiresClearance)}
                onChange={handleChange}
                className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-slate-300 accent-[#4A0E17]"
              />
              <span className="min-w-0">
                <span className="block text-xs font-bold text-slate-700">
                  Required for clearance signing
                </span>
                <span className="mt-0.5 block text-[11px] font-medium text-slate-500">
                  Members targeted by this collection must settle it before
                  their annual clearance is issued.
                </span>
              </span>
            </label>
          </div>

          {/* DESCRIPTION */}
          <div>
            <label className="block font-bold text-slate-700 mb-1">
              Description / Notes
            </label>
            <textarea
              name="description"
              rows={2}
              placeholder="Provide context or breakdown of fees..."
              value={formData.description}
              onChange={handleChange}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:border-[#4A0E17] focus:ring-1 focus:ring-[#4A0E17] font-medium text-slate-800"
            />
          </div>

          {/* MODAL FOOTER */}
          <div className="pt-4 flex items-center justify-end gap-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 transition-colors font-bold cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={
                loading ||
                previewLoading ||
                Boolean(previewError) ||
                targetMembers.length === 0 ||
                (!fee &&
                  formData.source === "resolution" &&
                  !formData.resolutionId) ||
                (!fee &&
                  formData.source === "direct" &&
                  !formData.duesTypeId)
              }
              className="px-4 py-2 bg-[#4A0E17] hover:bg-[#601520] text-white font-bold rounded-xl transition-all shadow-md hover:shadow-lg cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 flex items-center gap-1.5"
            >
              {loading
                ? fee
                  ? "Updating Fee..."
                  : "Creating Fee..."
                : fee
                  ? "Update Fee"
                  : "Create Fee"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
