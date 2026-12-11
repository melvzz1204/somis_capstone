import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Calculator,
  CheckCircle2,
  ChevronDown,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import API from "../../api/axios";
import {
  AUDIENCE_ALL_MEMBERS,
  AUDIENCE_ORG_OFFICERS,
  buildAudienceGroups,
  composeAudienceLabel,
  matchAudienceMembers,
  parseAudienceSelection,
  programShortLabel,
} from "../../util/audienceOptions";
import { COLLECTION_REASONS } from "../../util/collectionReasons";
import {
  buildFeeCategories,
  getProjectFeeCategory,
} from "../../util/feeCategories";
import { buildSourceSuggestions } from "../../util/fundSourceOptions";
import { countUniqueMembers } from "../../util/memberRoster";
import { compareFundingToBudget } from "../../util/budgetComparison";
import { computeSuggestedContribution } from "../../util/contributionSuggestion";
import {
  getFundSourceBasisClass,
  getFundSources,
} from "../../util/resolutionStatus";
import { buildResolutionTitle } from "../../util/resolutionTitle";
import { capitalizeTitle } from "../../util/textFormat";
import { useToast } from "../../util/toastContext";

const activityCategories = [
  "Academic",
  "Non-Academic",
  "Community Service",
  "Fundraiser",
  "Sports & Recreation",
  "General Assembly / Meeting",
  "Others",
];
const venues = [
  "AVR",
  "Gymnasium",
  "Student Center",
  "Classroom",
  "Outdoor Grounds",
  "Off-Campus / Virtual",
  "Others",
];
const acceptedExtensions = ["pdf", "docx", "xlsx", "png", "jpg", "jpeg"];

// A plan project description can span several lines, so the first non-empty
// line is used whenever the project is shown as a single title.
const getProjectTitleLine = (project) =>
  String(project?.title || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)[0] || "";

// The proposal title carries the plan's Program / Service so the document
// shows which part of the annual plan the activity belongs to. A title that
// already starts with the Program / Service is left as-is.
const buildProposalTitle = (programService, titleLine) => {
  const program = String(programService || "").trim();
  const title = String(titleLine || "").trim();
  if (!program) return title;
  if (!title) return program;

  const normalizedProgram = program.toLowerCase();
  const normalizedTitle = title.toLowerCase();
  const alreadyIncludesProgram =
    normalizedTitle === normalizedProgram ||
    normalizedTitle.startsWith(`${normalizedProgram}:`) ||
    normalizedTitle.startsWith(`${normalizedProgram} -`) ||
    normalizedTitle.startsWith(`${normalizedProgram} `);
  return (alreadyIncludesProgram ? title : `${program}: ${title}`).slice(
    0,
    150,
  );
};

// Number of roster people inside the chosen program, year level, and section.
// When the roster could not be loaded, an all-members audience still falls
// back to the plain member count.
const countAudienceMembers = (roster, selection, fallbackTotal) => {
  const hasSelection = Boolean(
    selection?.program || selection?.year || selection?.section,
  );
  if (!Array.isArray(roster) || roster.length === 0) {
    return hasSelection ? 0 : fallbackTotal;
  }
  return countUniqueMembers(matchAudienceMembers(roster, selection));
};

const emptyProposal = {
  proposalTitle: "",
  activityCategory: "Academic",
  activityCategoryOther: "",
  projectObjectives: "",
  projectDescription: "",
  requestedStartDateTime: "",
  requestedEndDateTime: "",
  targetVenue: "AVR",
  targetVenueOther: "",
  expectedAttendees: "",
  targetAudience: AUDIENCE_ALL_MEMBERS,
  targetProgram: "",
  targetYearLevel: "",
  targetSection: "",
  totalBudgetAllocation: "0",
  fundSources: [],
  projectLeadPerson: "",
  projectLeadContact: "",
  requiresFeeCollection: false,
  proposalType: "activity",
  duesCollectionTargetYearLevel: "All",
  duesCollectionTitle: "",
  duesCollectionCategory: "",
  duesCollectionCategoryLabel: "",
  duesCollectionAmount: "",
  duesSuggestedRate: 0,
  duesSuggestedTargetCount: 0,
  duesSuggestedBudget: 0,
  duesSuggestedOtherFunding: 0,
  duesManualOverride: false,
  duesCollectionReason: "",
  duesCollectionReasonOther: "",
};

// Amount inputs keep only digits and one decimal point, then group the whole
// part with commas (e.g. 1234567.5 -> "1,234,567.5").
const formatAmountInput = (value) => {
  let cleaned = String(value ?? "").replace(/[^\d.]/g, "");
  const firstDot = cleaned.indexOf(".");
  if (firstDot !== -1) {
    const integerPart = cleaned.slice(0, firstDot);
    const decimalPart = cleaned
      .slice(firstDot + 1)
      .replace(/\./g, "")
      .slice(0, 2);
    cleaned = `${integerPart}.${decimalPart}`;
  }
  const [integerPart, decimalPart] = cleaned.split(".");
  const normalizedInteger = integerPart.replace(/^0+(?=\d)/, "");
  const grouped = normalizedInteger.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return decimalPart !== undefined
    ? `${grouped || "0"}.${decimalPart}`
    : grouped;
};

const parseAmountInput = (value) => {
  const cleaned = String(value ?? "").replace(/,/g, "");
  const amount = Number(cleaned);
  return Number.isFinite(amount) && amount >= 0 ? amount : 0;
};

// Available balance left for one borrowed row after the other rows that draw
// from the same dues collection are accounted for.
const otherBorrowedFromFeeTotal = (rows, currentIndex, feeId) =>
  (Array.isArray(rows) ? rows : []).reduce((total, row, index) => {
    if (index === currentIndex) return total;
    if (row?.sourceType !== "Borrowed" || row?.borrowedFromType !== "Dues") {
      return total;
    }
    if (String(row?.borrowedFromFee || "") !== String(feeId || "")) {
      return total;
    }
    return total + parseAmountInput(row?.amount);
  }, 0);

// Final display uses exactly two decimals, e.g. 1250.5 -> "1,250.50".
const formatAmountValue = (value) =>
  parseAmountInput(value).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

// Turn stored funding rows (or a legacy names-only string) into editable form
// rows. The legacy total lands on the first source, matching the saved record.
// Older dues rows stored a "Dues Collection: " prefix, which is dropped here
// because the suggestion list already labels them as dues collections.
// Client-only row ids keep collapse state stable when rows are added or
// removed. They are never sent to the API.
let clientRowSequence = 0;
const createClientRowId = () => {
  clientRowSequence += 1;
  return `source-row-${Date.now()}-${clientRowSequence}`;
};

const fundSourceFormRows = (proposal) => {
  const rows = getFundSources(proposal).filter(
    (row) => !row.linkedToDuesPlan,
  );
  return rows.map((row) => ({
    rowId: createClientRowId(),
    name: String(row.name || "").replace(/^dues collection:\s*/i, ""),
    amount: formatAmountValue(row.amount),
    basis: row.basis || "Manual",
    sourceType: row.sourceType || "Manual",
    studentCount: row.studentCount || 0,
    collectedAmount: row.collectedAmount || 0,
    expectedCollection: row.expectedCollection || 0,
    ratePerStudent: row.ratePerStudent || 0,
    borrowedFromType: row.borrowedFromType || "Dues",
    borrowedFromFee: String(row.borrowedFromFee || ""),
    borrowedFromName: row.borrowedFromName || "",
    borrowedFromContact: row.borrowedFromContact || "",
    borrowedFromReference: row.borrowedFromReference || "",
    repaymentDueDate: row.repaymentDueDate
      ? new Date(row.repaymentDueDate).toISOString().slice(0, 10)
      : "",
    borrowingNotes: row.borrowingNotes || "",
  }));
};

const toLocalDateTime = (value) => {
  if (!value) return "";
  const date = new Date(value);
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
};

const toApiDateTime = (value) => (value ? new Date(value).toISOString() : value);

const formatPeso = (value) => {
  const amount = Number(String(value ?? "").replace(/,/g, ""));
  return `₱${(Number.isFinite(amount) ? amount : 0).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
};

// Due dates are stored as YYYY-MM-DD. Build the display date from the parts so
// the card never shifts a day because of a timezone conversion.
const formatDisplayDate = (value) => {
  if (!value) return "Not set";
  const [year, month, day] = String(value).slice(0, 10).split("-").map(Number);
  const date =
    year && month && day
      ? new Date(year, month - 1, day)
      : new Date(value);
  if (Number.isNaN(date.getTime())) return "Not set";
  return new Intl.DateTimeFormat("en-PH", {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(date);
};

// Required fields for a borrowed row. Used by both the Done collapse action and
// the main submit validation so the two paths cannot drift apart.
const borrowedRowFieldErrors = (row, index) => {
  const errors = [];
  if (!(parseAmountInput(row?.amount) > 0)) {
    errors.push(`sourceAmount-${index}`);
  }
  if (!row?.repaymentDueDate) errors.push(`sourceDueDate-${index}`);
  if (
    row?.borrowedFromType === "Dues" &&
    !String(row?.borrowedFromFee || "").trim()
  ) {
    errors.push(`sourceFee-${index}`);
  }
  if (
    row?.borrowedFromType === "External" &&
    !String(row?.borrowedFromName || "").trim()
  ) {
    errors.push(`sourceLender-${index}`);
  }
  return errors;
};

const duesPlanFieldErrors = (proposal) => {
  const errors = [];
  if (!String(proposal?.duesCollectionTitle || "").trim()) {
    errors.push("duesCollectionTitle");
  }
  if (!String(proposal?.duesCollectionCategory || "").trim()) {
    errors.push("duesCollectionCategory");
  }
  if (
    proposal?.duesCollectionCategory === "others" &&
    !String(proposal?.duesCollectionCategoryLabel || "").trim()
  ) {
    errors.push("duesCollectionCategoryLabel");
  }
  if (!(parseAmountInput(proposal?.duesCollectionAmount) > 0)) {
    errors.push("duesCollectionAmount");
  }
  // A collection-only resolution has no activity, so it must say why the
  // organization still needs to collect.
  if (proposal?.proposalType === "collection") {
    if (!String(proposal?.duesCollectionReason || "").trim()) {
      errors.push("duesCollectionReason");
    }
    if (
      proposal?.duesCollectionReason === "Others" &&
      !String(proposal?.duesCollectionReasonOther || "").trim()
    ) {
      errors.push("duesCollectionReasonOther");
    }
  }
  return errors;
};

const sourceRowFieldErrors = (row, index) => {
  const errors = [];
  if (!String(row?.name || "").trim()) {
    errors.push(`sourceName-${index}`);
  }
  if (!(parseAmountInput(row?.amount) > 0)) {
    errors.push(`sourceAmount-${index}`);
  }
  return errors;
};

const formatMeetingLabel = (meeting, isAdopted = false) => {
  const when = meeting?.startDateTime
    ? new Date(meeting.startDateTime).toLocaleString("en-PH", {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "No date";
  const title = `${meeting?.title || "Untitled meeting"} · ${when}`;
  return isAdopted ? `Already adopted: ${title}` : title;
};

export default function ResolutionModal({
  resolution,
  onClose,
  onSaved,
  currentUser = null,
}) {
  const { showToast } = useToast();
  const isEditing = Boolean(resolution?._id);

  const [meetingId, setMeetingId] = useState(
    resolution?.meeting?._id || resolution?.meeting || "",
  );
  const [title, setTitle] = useState(resolution?.title || "");
  const [nextResolutionNumber, setNextResolutionNumber] = useState(
    resolution?.resolutionNumber || "",
  );
  // Tracks the last auto-generated title so selecting a different meeting or
  // project replaces it without overwriting a manually typed title.
  const autoResolutionTitleRef = useRef("");
  // No Subject input — the subject lives in the uploaded attachment.
  // Existing subjects on older records are preserved as-is.
  const existingSubject = resolution?.subject || "";
  // The full resolution text lives in the uploaded attachment, so no
  // clause inputs are needed. Existing clauses on older records are
  // preserved as-is.
  const existingWhereasClauses = Array.isArray(resolution?.whereasClauses)
    ? resolution.whereasClauses
    : [];
  const existingResolvedClauses = Array.isArray(resolution?.resolvedClauses)
    ? resolution.resolvedClauses
    : [];
  const [proposal, setProposal] = useState(() =>
    resolution?.activityProposal
      ? {
          ...emptyProposal,
          ...resolution.activityProposal,
          requestedStartDateTime: toLocalDateTime(
            resolution.activityProposal.requestedStartDateTime,
          ),
          requestedEndDateTime: toLocalDateTime(
            resolution.activityProposal.requestedEndDateTime,
          ),
          expectedAttendees: String(
            resolution.activityProposal.expectedAttendees ?? "",
          ),
          totalBudgetAllocation: String(
            resolution.activityProposal.totalBudgetAllocation ?? 0,
          ),
          fundSources: fundSourceFormRows(resolution.activityProposal),
          requiresFeeCollection: Boolean(
            resolution.activityProposal.requiresFeeCollection,
          ),
          duesCollectionAmount:
            Number(resolution.activityProposal.duesCollectionAmount) > 0
              ? formatAmountValue(
                  resolution.activityProposal.duesCollectionAmount,
                )
              : "",
        }
      : emptyProposal,
  );

  const [retainedResolutionFiles, setRetainedResolutionFiles] = useState(
    () => resolution?.attachments || [],
  );
  const [retainedProposalFiles, setRetainedProposalFiles] = useState(
    () => resolution?.activityProposal?.attachments || [],
  );
  const [newResolutionFiles, setNewResolutionFiles] = useState([]);
  const [newProposalFiles, setNewProposalFiles] = useState([]);

  const [meetings, setMeetings] = useState([]);
  // Meetings that already ground an adopted resolution, shown with an
  // "Already adopted" prefix in the basis-meeting dropdown.
  const [adoptedMeetingIds, setAdoptedMeetingIds] = useState(() => new Set());
  const [duesCollections, setDuesCollections] = useState([]);
  const [approvedPlan, setApprovedPlan] = useState(null);
  const [selectedPlanProjectId, setSelectedPlanProjectId] = useState(
    resolution?.plan?.projectId ? String(resolution.plan.projectId) : "",
  );

  // Fee categories are the Program / Service entries of the approved plan.
  const feeCategories = useMemo(
    () => buildFeeCategories({ projects: approvedPlan?.plan?.projects || [] }),
    [approvedPlan],
  );

  // The meeting grounds the resolution on one Program / Service. When the
  // meeting carries a plan snapshot, the resolution inherits it and the manual
  // plan picker is locked.
  const selectedMeeting = useMemo(
    () =>
      meetings.find(
        (meeting) => String(meeting._id) === String(meetingId),
      ) || null,
    [meetings, meetingId],
  );
  const meetingPlan = selectedMeeting?.plan || null;
  const meetingPlanLocked = Boolean(meetingPlan?.projectId);
  // Expected budget of the project this resolution is grounded on. It is a
  // planning estimate, shown for reference and compared with the funding.
  const selectedPlanProject = useMemo(() => {
    const projectId = meetingPlanLocked
      ? meetingPlan?.projectId
      : selectedPlanProjectId;
    if (!projectId) return null;
    const match =
      (approvedPlan?.plan?.projects || []).find(
        (project) => String(project._id) === String(projectId),
      ) || null;
    if (match) return match;
    // The meeting keeps a plan snapshot, so a revised plan still grounds the
    // resolution on the project it was based on.
    if (meetingPlanLocked) {
      return {
        _id: meetingPlan.projectId,
        programService: meetingPlan.programService || "",
        title: meetingPlan.projectTitle || "",
        budgetAmount: 0,
      };
    }
    return null;
  }, [approvedPlan, meetingPlan, meetingPlanLocked, selectedPlanProjectId]);
  const expectedProjectBudget = Number(selectedPlanProject?.budgetAmount) || 0;
  // A linked plan project fixes the fee category. The rest of the categories
  // stay visible but disabled so they cannot be picked by accident.
  const lockedFeeCategory = getProjectFeeCategory(selectedPlanProject);
  const effectiveProposal = useMemo(() => {
    if (!lockedFeeCategory) return proposal;
    const category = String(proposal.duesCollectionCategory || "").trim();
    const label = String(proposal.duesCollectionCategoryLabel || "").trim();
    if (category === lockedFeeCategory && label === lockedFeeCategory) {
      return proposal;
    }
    return {
      ...proposal,
      duesCollectionCategory: lockedFeeCategory,
      duesCollectionCategoryLabel: lockedFeeCategory,
    };
  }, [lockedFeeCategory, proposal]);
  // Index of the source row whose suggestion panel is open (-1 when closed).
  const [openSourceIndex, setOpenSourceIndex] = useState(-1);
  // Row that picked "Others" and is now typing a custom name; its suggestion
  // panel stays closed so the list does not cover the typed text.
  const [suppressSourceSuggestIndex, setSuppressSourceSuggestIndex] =
    useState(-1);
  const [rosterCount, setRosterCount] = useState(null);
  const [rosterMembers, setRosterMembers] = useState([]);
  const attendeesTouchedRef = useRef(false);
  const duesAmountTouchedRef = useRef(
    Boolean(Number(resolution?.activityProposal?.duesCollectionAmount) > 0),
  );
  const autoDuesRateRef = useRef(0);
  // Fee category that was auto-filled from the linked plan project. Tracking it
  // lets the category follow a new project without overriding a manual choice.
  const autoFeeCategoryRef = useRef("");
  // Collection title that was auto-filled from the linked project. It follows
  // a new project until the secretary types their own title.
  const autoDuesTitleRef = useRef("");
  // Project lead fields prefill from the secretary's account but stay editable.
  const [secretaryInfo, setSecretaryInfo] = useState({
    name: currentUser?.name || "",
    contact: currentUser?.email || "",
  });
  const leadTouchedRef = useRef({ person: false, contact: false });
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  // Borrowed rows start expanded. Clicking Done collapses a completed row into
  // a compact summary keyed by its client-only row id.
  const [collapsedBorrowedRowIds, setCollapsedBorrowedRowIds] = useState(
    () => new Set(),
  );
  const [isDuesPlanCollapsed, setIsDuesPlanCollapsed] = useState(false);
  const [suggestionCollapsed, setSuggestionCollapsed] = useState(false);
  const [collapsedSourceRowIds, setCollapsedSourceRowIds] = useState(
    () => new Set(),
  );
  const [isSaving, setIsSaving] = useState(false);
  const resolutionFormRef = useRef(null);
  const duesHintRef = useRef(null);
  const duesHintAcknowledgedRef = useRef(false);
  const [showDuesHint, setShowDuesHint] = useState(false);
  const [highlightDuesSource, setHighlightDuesSource] = useState(false);

  useEffect(() => {
    let isCurrent = true;
    Promise.all([
      API.get("/meetings"),
      API.get("/resolutions", { params: { status: "Adopted" } }).catch(
        () => ({ data: [] }),
      ),
    ])
      .then(([meetingsResponse, adoptedResponse]) => {
        if (!isCurrent) return;
        const list = Array.isArray(meetingsResponse?.data)
          ? meetingsResponse.data
          : [];
        // A6: a resolution is grounded in a meeting that has already occurred.
        // A meeting the president ended early counts as held even if its
        // scheduled end time is still in the future.
        const now = Date.now();
        const held = list.filter(
          (meeting) =>
            Boolean(meeting.endedAt) ||
            new Date(meeting.endDateTime).getTime() <= now,
        );
        setMeetings(held);
        const adoptedList = Array.isArray(adoptedResponse?.data)
          ? adoptedResponse.data
          : [];
        setAdoptedMeetingIds(
          new Set(
            adoptedList
              .map((resolution) => {
                const meeting = resolution?.meeting;
                const id =
                  meeting && typeof meeting === "object"
                    ? meeting._id || meeting.id
                    : meeting;
                return id ? String(id) : null;
              })
              .filter(Boolean),
          ),
        );
      })
      .catch(() => {
        if (isCurrent) {
          setMeetings([]);
          setAdoptedMeetingIds(new Set());
        }
      });
    return () => {
      isCurrent = false;
    };
  }, []);

  useEffect(() => {
    let isCurrent = true;
    API.get("/organization-documents/plan-status")
      .then((response) => {
        if (!isCurrent) return;
        setApprovedPlan(
          response?.data?.approved ? response.data.plan || null : null,
        );
      })
      .catch(() => {
        if (isCurrent) setApprovedPlan(null);
      });
    return () => {
      isCurrent = false;
    };
  }, []);

  useEffect(() => {
    let isCurrent = true;
    API.get("/fees/borrowing-sources")
      .then((response) => {
        if (!isCurrent) return;
        const fees = Array.isArray(response?.data) ? response.data : [];
        setDuesCollections(fees);
      })
      .catch(() => {
        if (isCurrent) setDuesCollections([]);
      });
    return () => {
      isCurrent = false;
    };
  }, []);

  // Close the source suggestion panel when the user clicks anywhere outside
  // it. The panel stops propagation on mousedown so a pick still registers.
  useEffect(() => {
    if (openSourceIndex < 0) return undefined;
    const closePanel = () => setOpenSourceIndex(-1);
    document.addEventListener("mousedown", closePanel);
    return () => document.removeEventListener("mousedown", closePanel);
  }, [openSourceIndex]);

  useEffect(() => {
    let isCurrent = true;
    API.get("/orgmembers")
      .then((response) => {
        if (!isCurrent) return;
        const roster = Array.isArray(response)
          ? response
          : response?.data || [];
        // Adviser and dean attend as signatories, and duplicate rows for an
        // officer are counted once, so this matches the member badge total.
        setRosterMembers(roster);
        setRosterCount(countUniqueMembers(roster));
      })
      .catch(() => {
        if (isCurrent) {
          setRosterMembers([]);
          setRosterCount(null);
        }
      });
    return () => {
      isCurrent = false;
    };
  }, []);

  // Prefill attendees from the org roster for new resolutions aimed at all
  // members, unless the user already picked a group or typed a value.
  // A roster of 0 is also filled through so an empty group is detected.
  useEffect(() => {
    if (isEditing || rosterCount == null) return;
    if (attendeesTouchedRef.current) return;
    setProposal((current) => {
      const hasStructuredAudience = Boolean(
        current.targetProgram ||
          current.targetYearLevel ||
          current.targetSection,
      );
      if (
        hasStructuredAudience ||
        current.targetAudience !== AUDIENCE_ALL_MEMBERS ||
        String(current.expectedAttendees ?? "").trim() !== ""
      ) {
        return current;
      }
      return { ...current, expectedAttendees: String(rosterCount) };
    });
  }, [rosterCount, isEditing]);

  // Resolve the secretary's identity: prefer the parent-provided account,
  // otherwise refresh from the session (with a localStorage fallback).
  useEffect(() => {
    let isCurrent = true;
    if (currentUser?.name || currentUser?.email) {
      const timer = window.setTimeout(() => {
        if (!isCurrent) return;
        setSecretaryInfo({
          name: currentUser.name || "",
          contact: currentUser.email || "",
        });
      }, 0);
      return () => {
        isCurrent = false;
        window.clearTimeout(timer);
      };
    }
    API.get("/auth/me")
      .then((response) => {
        if (!isCurrent) return;
        const me = response?.user || response || {};
        setSecretaryInfo({
          name: me.name || "",
          contact: me.email || "",
        });
      })
      .catch(() => {
        if (!isCurrent) return;
        try {
          const cached = JSON.parse(localStorage.getItem("user") || "null");
          setSecretaryInfo({
            name: cached?.name || "",
            contact: cached?.email || "",
          });
        } catch {
          // Leave the fields blank for manual entry.
        }
      });
    return () => {
      isCurrent = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Preview the next auto-generated number for a new draft. The backend still
  // assigns the authoritative number on save.
  useEffect(() => {
    if (isEditing) return;
    let isCurrent = true;
    API.get("/resolutions/next-number")
      .then((response) => {
        if (!isCurrent) return;
        setNextResolutionNumber(response?.data?.resolutionNumber || "");
      })
      .catch((error) => {
        if (!isCurrent) return;
        console.warn(
          "Could not load the next resolution number:",
          error?.message || error,
        );
        setNextResolutionNumber("");
      });
    return () => {
      isCurrent = false;
    };
  }, [isEditing]);

  // Prefill the project lead fields from the secretary's account for new
  // resolutions — unless the user has already typed a value.
  useEffect(() => {
    if (isEditing) return;
    if (!secretaryInfo.name && !secretaryInfo.contact) return;
    setProposal((current) => {
      const next = { ...current };
      let changed = false;
      if (
        !leadTouchedRef.current.person &&
        !String(current.projectLeadPerson || "").trim() &&
        secretaryInfo.name
      ) {
        next.projectLeadPerson = secretaryInfo.name;
        changed = true;
      }
      if (
        !leadTouchedRef.current.contact &&
        !String(current.projectLeadContact || "").trim() &&
        secretaryInfo.contact
      ) {
        next.projectLeadContact = secretaryInfo.contact;
        changed = true;
      }
      return changed ? next : current;
    });
  }, [secretaryInfo, isEditing]);

  const updateProposalField = (event) => {
    const { name, value, type, checked } = event.target;
    const nextValue =
      type === "checkbox"
        ? checked
        : name === "proposalTitle" ||
            name === "duesCollectionTitle" ||
            name === "duesCollectionCategoryLabel" ||
            name === "duesCollectionReasonOther"
          ? capitalizeTitle(value)
          : value;
    setProposal((current) => ({
      ...current,
      [name]: nextValue,
    }));
    clearFieldError(name);
  };

  const applyPlanProjectToProposal = (project) => {
    if (!project) return;
    const programService = String(project.programService || "").trim();
    // The resolution title follows the project's Program / Service, falling
    // back to its first title line. A manual title is never overwritten.
    const autoTitle = buildResolutionTitle(
      programService || getProjectTitleLine(project),
    );
    if (
      autoTitle &&
      (!String(title || "").trim() || title === autoResolutionTitleRef.current)
    ) {
      autoResolutionTitleRef.current = autoTitle;
      setTitle(autoTitle);
    }
    setProposal((current) => {
      // The linked project fixes the fee category, so it always follows the
      // project instead of a manual pick.
      const categoryLabel =
        programService || getProjectTitleLine(project);
      if (categoryLabel) autoFeeCategoryRef.current = categoryLabel;

      // The collection title follows the same project, but stays editable. A
      // manually typed title is kept.
      const projectTitleLine = getProjectTitleLine(project);
      const currentDuesTitle = String(
        current.duesCollectionTitle || "",
      ).trim();
      const shouldDefaultDuesTitle =
        Boolean(categoryLabel) &&
        (!currentDuesTitle ||
          currentDuesTitle === autoDuesTitleRef.current ||
          currentDuesTitle === projectTitleLine ||
          currentDuesTitle === String(current.proposalTitle || "").trim());
      if (shouldDefaultDuesTitle) autoDuesTitleRef.current = categoryLabel;

      return {
        ...current,
        proposalTitle: buildProposalTitle(programService, projectTitleLine) ||
          current.proposalTitle,
        projectObjectives: project.objectives || current.projectObjectives,
        ...(categoryLabel
          ? {
              duesCollectionCategory: categoryLabel,
              duesCollectionCategoryLabel: categoryLabel,
            }
          : {}),
        ...(shouldDefaultDuesTitle
          ? { duesCollectionTitle: categoryLabel }
          : {}),
      };
    });
  };

  const handleMeetingChange = (event) => {
    const nextMeetingId = event.target.value;
    setMeetingId(nextMeetingId);
    clearFieldError("meetingId");

    const meeting = meetings.find(
      (item) => String(item._id) === String(nextMeetingId),
    );
    const projectId = meeting?.plan?.projectId;

    // A meeting without a plan snapshot clears any plan project carried over
    // from the previous meeting.
    if (!projectId) {
      setSelectedPlanProjectId("");
      // Drop a title that only came from the previous meeting's project.
      if (title === autoResolutionTitleRef.current) {
        autoResolutionTitleRef.current = "";
        setTitle("");
      }
      return;
    }

    const linkedId = String(projectId);
    setSelectedPlanProjectId(linkedId);

    const project = (approvedPlan?.plan?.projects || []).find(
      (item) => String(item._id) === linkedId,
    );
    applyPlanProjectToProposal(
      project || {
        _id: linkedId,
        programService: meeting.plan?.programService || "",
        title: meeting.plan?.projectTitle || "",
        objectives: "",
        budgetAmount: 0,
      },
    );
    clearFieldError("proposalTitle");
    clearFieldError("projectObjectives");
  };

  const handleFeeCollectionToggle = (event) => {
    const checked = event.target.checked;
    const linkedProgramService = getProjectFeeCategory(selectedPlanProject);
    duesHintAcknowledgedRef.current = false;
    setShowDuesHint(false);
    setIsDuesPlanCollapsed(false);
    setProposal((current) => {
      const currentCategory = String(
        current.duesCollectionCategory || "",
      ).trim();
      const shouldDefaultCategory =
        checked &&
        Boolean(linkedProgramService) &&
        (!currentCategory || currentCategory === autoFeeCategoryRef.current);
      if (shouldDefaultCategory) autoFeeCategoryRef.current = linkedProgramService;
      // The collection title also follows the linked project while it is still
      // empty or was previously auto-filled.
      const currentDuesTitle = String(
        current.duesCollectionTitle || "",
      ).trim();
      const shouldDefaultDuesTitle =
        checked &&
        Boolean(linkedProgramService) &&
        (!currentDuesTitle ||
          currentDuesTitle === autoDuesTitleRef.current ||
          currentDuesTitle === String(current.proposalTitle || "").trim());
      if (shouldDefaultDuesTitle) autoDuesTitleRef.current = linkedProgramService;
      return {
        ...current,
        requiresFeeCollection: checked,
        duesCollectionTitle: shouldDefaultDuesTitle
          ? linkedProgramService
          : current.duesCollectionTitle ||
            (checked ? current.proposalTitle || "" : ""),
        // Fall back to the meeting's Program / Service when the collection is
        // enabled before a project has been applied to the proposal.
        ...(shouldDefaultCategory
          ? {
              duesCollectionCategory: linkedProgramService,
              duesCollectionCategoryLabel: linkedProgramService,
            }
          : {}),
      };
    });
  };

  const handleDuesCategoryChange = (event) => {
    const value = event.target.value;
    // A manual pick wins over the project's default from here on.
    autoFeeCategoryRef.current = "";
    const category = feeCategories.find((item) => item.value === value);
    clearFieldError("duesCollectionCategory");
    clearFieldError("duesCollectionCategoryLabel");
    clearFieldError("duesCollectionTitle");
    setProposal((current) => {
      const previousCategoryLabel =
        feeCategories.find(
          (item) => item.value === current.duesCollectionCategory,
        )?.label || "";
      const currentTitle = String(current.duesCollectionTitle || "").trim();
      // Only replace a title that is empty or was auto-filled from the previous
      // category or the activity/resolution title, so a manually typed
      // collection title is never overwritten.
      const titleWasAutoFilled =
        !currentTitle ||
        currentTitle === previousCategoryLabel ||
        currentTitle === String(current.proposalTitle || "").trim() ||
        currentTitle === String(title || "").trim();
      const nextLabel =
        value === "others"
          ? ""
          : category?.label ||
            (value === current.duesCollectionCategory
              ? String(current.duesCollectionCategoryLabel || "").trim()
              : "");
      const nextTitle =
        titleWasAutoFilled && value === "others"
          ? ""
          : titleWasAutoFilled && category?.label
            ? category.label
            : current.duesCollectionTitle;
      if (nextTitle && nextTitle !== current.duesCollectionTitle) {
        autoDuesTitleRef.current = nextTitle;
      }
      return {
        ...current,
        duesCollectionCategory: value,
        duesCollectionCategoryLabel: nextLabel,
        duesCollectionTitle: nextTitle,
      };
    });
  };

  const collectionMemberCount = (yearLevel) => {
    const target = String(yearLevel || "All").trim();
    if (rosterMembers.length === 0) {
      return target === "All" ? Number(rosterCount) || 0 : 0;
    }
    const filtered =
      target === "All"
        ? rosterMembers
        : rosterMembers.filter(
            (member) => String(member.year || "").trim() === target,
          );
    const eligible = filtered.filter((member) => {
      const status = String(member?.verificationStatus || "")
        .trim()
        .toLowerCase();
      return status !== "pending" && status !== "rejected";
    });
    return countUniqueMembers(eligible);
  };

  // The audience columns. Section is intentionally left out for now, so a
  // saved group only carries a program and a year level. A record saved with
  // an older single label is parsed into those two columns.
  const audienceSelection = useMemo(() => {
    const targetProgram = String(proposal.targetProgram || "").trim();
    const structured = {
      program:
        targetProgram === AUDIENCE_ORG_OFFICERS
          ? AUDIENCE_ORG_OFFICERS
          : programShortLabel(targetProgram),
      year: String(proposal.targetYearLevel || "").trim(),
    };
    if (structured.program || structured.year) return structured;
    const parsed = parseAudienceSelection(
      proposal.targetAudience,
      rosterMembers,
    );
    if (!parsed) return null;
    return { program: parsed.program, year: parsed.year };
  }, [
    proposal.targetAudience,
    proposal.targetProgram,
    proposal.targetYearLevel,
    rosterMembers,
  ]);
  const audienceProgram = audienceSelection?.program || "";
  const audienceYear = audienceSelection?.year || "";
  const audienceGroups = useMemo(
    () =>
      buildAudienceGroups(rosterMembers, {
        program: audienceProgram,
        year: audienceYear,
      }),
    [rosterMembers, audienceProgram, audienceYear],
  );
  const audienceTracksRoster = Boolean(audienceSelection);
  const audienceRosterCount = audienceTracksRoster
    ? countAudienceMembers(rosterMembers, audienceSelection, rosterCount)
    : null;
  const audienceLabel = audienceSelection
    ? composeAudienceLabel(audienceSelection)
    : String(proposal.targetAudience || "").trim();

  const handleCollectionOnlyToggle = (event) => {
    const checked = event.target.checked;
    setProposal((current) => {
      const targetYear = current.duesCollectionTargetYearLevel || "All";
      const memberCount = collectionMemberCount(targetYear);
      return {
        ...current,
        proposalType: checked ? "collection" : "activity",
        requiresFeeCollection: checked
          ? true
          : current.requiresFeeCollection,
        duesCollectionTargetYearLevel: targetYear,
        ...(checked
          ? memberCount > 0
            ? { expectedAttendees: String(memberCount) }
            : {}
          : { duesCollectionReason: "", duesCollectionReasonOther: "" }),
      };
    });
    if (checked) {
      attendeesTouchedRef.current = false;
      setShowDuesHint(false);
      setIsDuesPlanCollapsed(false);
    }
  };

  const handleCollectionTargetYearChange = (event) => {
    const value = event.target.value;
    const memberCount = collectionMemberCount(value);
    setProposal((current) => ({
      ...current,
      duesCollectionTargetYearLevel: value,
      ...(memberCount > 0
        ? { expectedAttendees: String(memberCount) }
        : {}),
    }));
    attendeesTouchedRef.current = false;
    clearFieldError("duesCollectionTargetYearLevel");
  };

  const handleDuesAmountChange = (event) => {
    const value = formatAmountInput(event.target.value);
    duesAmountTouchedRef.current = true;
    setSuggestionCollapsed(false);
    clearFieldError("duesCollectionAmount");
    setProposal((current) => ({
      ...current,
      duesCollectionAmount: value,
      duesManualOverride: parseAmountInput(value) > 0,
    }));
  };

  const handleDuesAmountBlur = () => {
    setProposal((current) => ({
      ...current,
      duesCollectionAmount: String(current.duesCollectionAmount || "").trim()
        ? formatAmountValue(current.duesCollectionAmount)
        : "",
    }));
  };

  const continueWithoutDues = () => {
    duesHintAcknowledgedRef.current = true;
    setShowDuesHint(false);
    resolutionFormRef.current?.requestSubmit();
  };

  // Changing the program or year recomposes the saved label and fills
  // attendees from that roster group. The field stays editable so the user
  // can always type a manual count afterwards.
  const handleAudienceSelectChange = (field) => (event) => {
    const value = event.target.value;
    setProposal((current) => {
      const base = audienceSelection || {
        program: "",
        year: "",
      };
      const next = { ...base, [field]: value };

      // A new program can drop the current year. Reset it instead of keeping
      // a group that no longer exists in the roster.
      const yearGroups = buildAudienceGroups(rosterMembers, {
        program: next.program,
      });
      if (next.year && !yearGroups.years.includes(next.year)) next.year = "";

      const audienceCount = countAudienceMembers(
        rosterMembers,
        next,
        rosterCount,
      );
      return {
        ...current,
        targetProgram: next.program,
        targetYearLevel: next.year,
        targetSection: "",
        targetAudience: composeAudienceLabel(next),
        ...(audienceCount != null
          ? { expectedAttendees: String(audienceCount) }
          : {}),
      };
    });
    attendeesTouchedRef.current = false;
  };

  const handleAttendeesChange = (event) => {
    attendeesTouchedRef.current = true;
    updateProposalField(event);
  };

  const handleLeadPersonChange = (event) => {
    leadTouchedRef.current.person = true;
    updateProposalField(event);
  };

  const handleLeadContactChange = (event) => {
    leadTouchedRef.current.contact = true;
    updateProposalField(event);
  };

  // Funding rows: each source carries its own amount, and the total is the
  // sum of all rows. Selecting a dues collection fills that row if empty.
  const updateSourceRow = (index, field, value) => {
    if (field === "name") clearFieldError(`sourceName-${index}`);
    if (field === "amount") clearFieldError(`sourceAmount-${index}`);
    setProposal((current) => {
      const rows = (current.fundSources || []).map((row) => ({ ...row }));
      if (!rows[index]) return current;
      rows[index][field] = value;
      if (field === "name") {
        const fee = findFeeForSource(value);
        if (fee) {
          Object.assign(rows[index], feeSourceDetails(fee));
        }
        const suggested = preferredSourceAmount(fee);
        const currentAmount = String(rows[index].amount ?? "").trim();
        if (
          suggested != null &&
          (currentAmount === "" || parseAmountInput(currentAmount) === 0)
        ) {
          rows[index].amount = formatAmountValue(suggested);
          rows[index].basis =
            feeCollectedAmount(fee) > 0 ? "Collected" : "Expected";
        }
      }
      return { ...current, fundSources: rows };
    });
  };

  const addSourceRow = () => {
    setProposal((current) => ({
      ...current,
      fundSources: [
        ...(current.fundSources || []),
        { rowId: createClientRowId(), name: "", amount: "0.00", basis: "Manual" },
      ],
    }));
  };

  const removeSourceRow = (index) => {
    setOpenSourceIndex(-1);
    const removedRowId = (proposal.fundSources || [])[index]?.rowId;
    if (removedRowId) {
      setCollapsedBorrowedRowIds((current) => {
        if (!current.has(removedRowId)) return current;
        const next = new Set(current);
        next.delete(removedRowId);
        return next;
      });
      setCollapsedSourceRowIds((current) => {
        if (!current.has(removedRowId)) return current;
        const next = new Set(current);
        next.delete(removedRowId);
        return next;
      });
    }
    setProposal((current) => {
      const rows = (current.fundSources || []).filter(
        (_, rowIndex) => rowIndex !== index,
      );
      return {
        ...current,
        fundSources: rows,
      };
    });
  };

  // Borrowed rows live in the same list but use their own editor: a lender
  // type, the lender itself, the principal, and the repayment due date.
  const addBorrowedSourceRow = () => {
    setProposal((current) => ({
      ...current,
      fundSources: [
        ...(current.fundSources || []),
        {
          rowId: createClientRowId(),
          name: "",
          amount: "0.00",
          basis: "Borrowed",
          sourceType: "Borrowed",
          borrowedFromType: "Dues",
          borrowedFromFee: "",
          borrowedFromName: "",
          borrowedFromContact: "",
          borrowedFromReference: "",
          repaymentDueDate: "",
          borrowingNotes: "",
        },
      ],
    }));
  };

  const updateBorrowedRow = (index, field, value) => {
    if (field === "amount") clearFieldError(`sourceAmount-${index}`);
    if (field === "repaymentDueDate") clearFieldError(`sourceDueDate-${index}`);
    if (field === "borrowedFromFee") clearFieldError(`sourceFee-${index}`);
    if (field === "borrowedFromName") clearFieldError(`sourceLender-${index}`);
    setProposal((current) => {
      const rows = (current.fundSources || []).map((row) => ({ ...row }));
      if (!rows[index]) return current;
      rows[index][field] = value;
      if (field === "borrowedFromType") {
        if (value === "Dues") {
          rows[index].borrowedFromName = "";
        } else {
          rows[index].borrowedFromFee = "";
        }
      }
      if (field === "borrowedFromFee" || field === "borrowedFromName") {
        const fee = duesCollections.find(
          (item) => String(item._id) === String(rows[index].borrowedFromFee),
        );
        const lender =
          rows[index].borrowedFromType === "Dues"
            ? fee?.title || ""
            : String(rows[index].borrowedFromName || "").trim();
        rows[index].name = lender ? `Borrowed from ${lender}` : "";
      }
      return { ...current, fundSources: rows };
    });
  };

  const collapseBorrowedRow = (index) => {
    const row = (proposal.fundSources || [])[index];
    if (!row?.rowId) return;

    const errors = borrowedRowFieldErrors(row, index);
    if (errors.length > 0) {
      setFieldErrors((current) => {
        const next = { ...current };
        errors.forEach((field) => {
          next[field] = true;
        });
        return next;
      });
      setError("Complete the highlighted borrowed funds fields.");
      return;
    }

    setCollapsedBorrowedRowIds((current) => {
      const next = new Set(current);
      next.add(row.rowId);
      return next;
    });
  };

  const expandBorrowedRow = (rowId) => {
    if (!rowId) return;
    setCollapsedBorrowedRowIds((current) => {
      if (!current.has(rowId)) return current;
      const next = new Set(current);
      next.delete(rowId);
      return next;
    });
  };

  const collapseDuesPlan = () => {
    const errors = duesPlanFieldErrors(effectiveProposal);
    if (errors.length > 0) {
      setFieldErrors((current) => {
        const next = { ...current };
        errors.forEach((field) => {
          next[field] = true;
        });
        return next;
      });
      setError("Complete the highlighted dues collection plan fields.");
      return;
    }
    setIsDuesPlanCollapsed(true);
  };

  const collapseSourceRow = (index) => {
    const row = (proposal.fundSources || [])[index];
    if (!row?.rowId) return;

    const errors = sourceRowFieldErrors(row, index);
    if (errors.length > 0) {
      setFieldErrors((current) => {
        const next = { ...current };
        errors.forEach((field) => {
          next[field] = true;
        });
        return next;
      });
      setError("Complete the highlighted source of funds fields.");
      return;
    }

    setCollapsedSourceRowIds((current) => {
      const next = new Set(current);
      next.add(row.rowId);
      return next;
    });
  };

  const expandSourceRow = (rowId) => {
    if (!rowId) return;
    setCollapsedSourceRowIds((current) => {
      if (!current.has(rowId)) return current;
      const next = new Set(current);
      next.delete(rowId);
      return next;
    });
  };

  const applyFeeAmount = (amount, basis) => {
    if (linkedSourceIndex < 0 || amount == null) return;
    setProposal((current) => {
      const rows = (current.fundSources || []).map((row) => ({ ...row }));
      if (!rows[linkedSourceIndex]) return current;
      if (linkedFee) {
        Object.assign(rows[linkedSourceIndex], feeSourceDetails(linkedFee));
      }
      rows[linkedSourceIndex].amount = formatAmountValue(amount);
      rows[linkedSourceIndex].basis = basis || "Manual";
      return { ...current, fundSources: rows };
    });
  };

  // Typing an amount by hand makes the row a manual amount. A dues-linked row
  // keeps its collection details.
  const updateRowAmount = (index, value) => {
    clearFieldError(`sourceAmount-${index}`);
    setProposal((current) => {
      const rows = (current.fundSources || []).map((row) => ({ ...row }));
      if (!rows[index]) return current;
      rows[index].amount = formatAmountInput(value);
      rows[index].basis = "Manual";
      const fee = findFeeForSource(rows[index].name);
      if (fee) {
        Object.assign(rows[index], feeSourceDetails(fee));
      } else {
        rows[index].sourceType = "Manual";
        rows[index].studentCount = 0;
        rows[index].collectedAmount = 0;
        rows[index].expectedCollection = 0;
        rows[index].ratePerStudent = 0;
      }
      return { ...current, fundSources: rows };
    });
  };

  const fillAttendeesFromRoster = () => {
    if (audienceRosterCount == null) return;
    setProposal((current) => ({
      ...current,
      expectedAttendees: String(audienceRosterCount),
    }));
  };

  const handleFiles = (event, kind) => {
    const selected = Array.from(event.target.files || []);
    const retained =
      kind === "resolution" ? retainedResolutionFiles : retainedProposalFiles;
    const pending = kind === "resolution" ? newResolutionFiles : newProposalFiles;
    if (retained.length + pending.length + selected.length > 5) {
      setError("Each attachment group can contain no more than 5 files.");
      event.target.value = "";
      return;
    }
    const invalidFile = selected.find((file) => {
      const extension = file.name.split(".").pop()?.toLowerCase();
      return (
        !acceptedExtensions.includes(extension) || file.size > 10 * 1024 * 1024
      );
    });
    if (invalidFile) {
      setError(`${invalidFile.name} is unsupported or exceeds 10 MB.`);
      event.target.value = "";
      return;
    }
    setError("");
    if (kind === "resolution") {
      clearFieldError("resolutionFiles");
      setNewResolutionFiles((current) => [...current, ...selected]);
    } else {
      setNewProposalFiles((current) => [...current, ...selected]);
    }
    event.target.value = "";
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError("");
    setFieldErrors({});

    const nextFieldErrors = {};
    const borrowedRowsWithErrors = new Set();
    const sourceRowsWithErrors = new Set();
    const mark = (field) => {
      nextFieldErrors[field] = true;
    };

    if (!meetingId) mark("meetingId");
    if (!String(title || "").trim()) mark("title");

    const isCollectionOnly = proposal.proposalType === "collection";
    if (!isCollectionOnly) {
      if (!String(proposal.proposalTitle || "").trim()) {
        mark("proposalTitle");
      }
      if (!String(proposal.projectObjectives || "").trim()) {
        mark("projectObjectives");
      }
      if (!String(proposal.projectDescription || "").trim()) {
        mark("projectDescription");
      }
      if (!proposal.requestedStartDateTime) mark("requestedStartDateTime");
      if (!proposal.requestedEndDateTime) mark("requestedEndDateTime");
      if (
        proposal.activityCategory === "Others" &&
        !String(proposal.activityCategoryOther || "").trim()
      ) {
        mark("activityCategoryOther");
      }
      if (
        proposal.targetVenue === "Others" &&
        !String(proposal.targetVenueOther || "").trim()
      ) {
        mark("targetVenueOther");
      }
    }

    if (isCollectionOnly) {
      if (
        String(proposal.expectedAttendees ?? "").trim() === "" ||
        !Number.isFinite(Number(proposal.expectedAttendees)) ||
        Number(proposal.expectedAttendees) <= 0
      ) {
        mark("expectedAttendees");
        setIsDuesPlanCollapsed(false);
      }
    } else if (
      String(proposal.expectedAttendees ?? "").trim() === "" ||
      !Number.isFinite(Number(proposal.expectedAttendees)) ||
      Number(proposal.expectedAttendees) < 0
    ) {
      mark("expectedAttendees");
    }
    if (!String(proposal.projectLeadPerson || "").trim()) {
      mark("projectLeadPerson");
    }
    if (!String(proposal.projectLeadContact || "").trim()) {
      mark("projectLeadContact");
    }

    if (proposal.requiresFeeCollection) {
      const duesErrors = duesPlanFieldErrors(effectiveProposal);
      duesErrors.forEach(mark);
      if (duesErrors.length > 0) {
        setIsDuesPlanCollapsed(false);
      }
    }

    (proposal.fundSources || []).forEach((row, index) => {
      if (isDuesSourceName(row.name)) return;
      const amount = parseAmountInput(row.amount);
      if (row.sourceType === "Borrowed") {
        const borrowedErrors = borrowedRowFieldErrors(row, index);
        borrowedErrors.forEach(mark);

        if (
          row.borrowedFromType === "Dues" &&
          String(row.borrowedFromFee || "").trim()
        ) {
          const lenderFee = duesCollections.find(
            (fee) => String(fee._id) === String(row.borrowedFromFee),
          );
          if (lenderFee) {
            const remainingAvailable = Math.max(
              0,
              Number(lenderFee.availableForBorrowing || 0) -
                otherBorrowedFromFeeTotal(
                  proposal.fundSources,
                  index,
                  row.borrowedFromFee,
                ),
            );
            if (amount > remainingAvailable) {
              mark(`sourceAmount-${index}`);
              borrowedErrors.push(`sourceAmount-${index}`);
            }
          }
        }

        if (borrowedErrors.length > 0 && row.rowId) {
          borrowedRowsWithErrors.add(row.rowId);
        }
        return;
      }
      const name = String(row.name || "").trim();
      const rawAmount = String(row.amount ?? "").trim();
      const sourceErrors = [];
      if (!name && amount > 0) sourceErrors.push(`sourceName-${index}`);
      if (name && rawAmount === "") sourceErrors.push(`sourceAmount-${index}`);
      sourceErrors.forEach(mark);
      if (sourceErrors.length > 0 && row.rowId) {
        sourceRowsWithErrors.add(row.rowId);
      }
    });

    const manualSourceRows = (proposal.fundSources || []).filter(
      (row) => !isDuesSourceName(row.name),
    );
    const sourceRowsForSubmit = isCollectionOnly
      ? duesSource
        ? [duesSource]
        : []
      : [...(duesSource ? [duesSource] : []), ...manualSourceRows];
    const fundSourcesForSubmit = sourceRowsForSubmit
      .map((row) => {
        const amount = rowAmount(row);
        const isBorrowed = row.sourceType === "Borrowed";
        const lender =
          row.borrowedFromType === "External"
            ? String(row.borrowedFromName || "").trim()
            : "";
        return {
          name:
            String(row.name || "").trim() ||
            (isBorrowed && lender ? `Borrowed from ${lender}` : ""),
          amount,
          basis: row.basis || "Manual",
          sourceType: row.sourceType || "Manual",
          studentCount: Number(row.studentCount) || 0,
          collectedAmount: Number(row.collectedAmount) || 0,
          expectedCollection: Number(row.expectedCollection) || 0,
          ratePerStudent: Number(row.ratePerStudent) || 0,
          linkedToDuesPlan: Boolean(row.linkedToDuesPlan),
          ...(isBorrowed
            ? {
                borrowedFromType: row.borrowedFromType || "Dues",
                borrowedFromFee: row.borrowedFromFee || null,
                borrowedFromName: lender,
                borrowedFromContact: String(
                  row.borrowedFromContact || "",
                ).trim(),
                borrowedFromReference: String(
                  row.borrowedFromReference || "",
                ).trim(),
                repaymentDueDate: row.repaymentDueDate || null,
                borrowingNotes: String(row.borrowingNotes || "").trim(),
              }
            : {}),
        };
      })
      .filter((row) => row.name || row.amount > 0);

    if (fundSourcesForSubmit.length === 0 && !isCollectionOnly) {
      mark("fundSources");
    }
    if (
      !isCollectionOnly &&
      proposal.requestedStartDateTime &&
      proposal.requestedEndDateTime &&
      new Date(proposal.requestedEndDateTime) <=
        new Date(proposal.requestedStartDateTime)
    ) {
      mark("requestedEndDateTime");
    }

    if (borrowedRowsWithErrors.size > 0) {
      setCollapsedBorrowedRowIds((current) => {
        const next = new Set(current);
        borrowedRowsWithErrors.forEach((rowId) => next.delete(rowId));
        return next;
      });
    }

    if (sourceRowsWithErrors.size > 0) {
      setCollapsedSourceRowIds((current) => {
        const next = new Set(current);
        sourceRowsWithErrors.forEach((rowId) => next.delete(rowId));
        return next;
      });
    }

    if (Object.keys(nextFieldErrors).length > 0) {
      setFieldErrors(nextFieldErrors);
      const onlyFundSources =
        Object.keys(nextFieldErrors).length === 1 &&
        nextFieldErrors.fundSources;
      setError(
        onlyFundSources
          ? "Add at least one source of funds."
          : "Please complete the highlighted fields.",
      );
      return;
    }

    const normalizedFundSources = fundSourcesForSubmit.map((row) => ({
      name: row.name,
      amount: row.amount,
      basis: row.basis,
      sourceType: row.sourceType,
      studentCount: row.studentCount,
      collectedAmount: row.collectedAmount,
      expectedCollection: row.expectedCollection,
      ratePerStudent: row.ratePerStudent,
      linkedToDuesPlan: row.linkedToDuesPlan,
      ...(row.sourceType === "Borrowed"
        ? {
            borrowedFromType: row.borrowedFromType,
            borrowedFromFee: row.borrowedFromFee,
            borrowedFromName: row.borrowedFromName,
            borrowedFromContact: row.borrowedFromContact,
            borrowedFromReference: row.borrowedFromReference,
            repaymentDueDate: row.repaymentDueDate,
            borrowingNotes: row.borrowingNotes,
          }
        : {}),
    }));
    const computedBudget =
      Math.round(
        normalizedFundSources.reduce((sum, row) => sum + row.amount, 0) * 100,
      ) / 100;

    const collectionTitle = String(proposal.duesCollectionTitle || "").trim();
    const collectionAmount = parseAmountInput(proposal.duesCollectionAmount);
    const collectionMembers = Math.max(
      0,
      Number(proposal.expectedAttendees) || 0,
    );
    const collectionTotal =
      Math.round(collectionMembers * collectionAmount * 100) / 100;
    const meetingVenue = String(selectedMeeting?.venue || "").trim();
    const venueIsKnown = venues.includes(meetingVenue);

    const audiencePayload = audienceSelection
      ? {
          targetAudience: composeAudienceLabel(audienceSelection),
          targetProgram: audienceSelection.program,
          targetYearLevel: audienceSelection.year,
          targetSection: "",
        }
      : { targetAudience: audienceLabel };

    const activityProposal = {
      ...effectiveProposal,
      ...audiencePayload,
      proposalType: proposal.proposalType,
      // Send a numeric value. The form formats the amount with commas, and
      // Number("1,100.00") is NaN on the server.
      duesCollectionAmount: collectionAmount,
      duesCollectionTargetYearLevel:
        proposal.duesCollectionTargetYearLevel || "All",
      duesSuggestedRate: duesSuggestion.rate,
      duesSuggestedTargetCount: duesSuggestion.targetCount,
      duesSuggestedBudget: duesSuggestion.budget,
      duesSuggestedOtherFunding: duesSuggestion.otherFunding,
      duesManualOverride: duesIsManuallyAdjusted,
      requestedStartDateTime: toApiDateTime(proposal.requestedStartDateTime),
      requestedEndDateTime: toApiDateTime(proposal.requestedEndDateTime),
      fundSources: normalizedFundSources,
      sourceOfFunds: normalizedFundSources
        .map((row) => row.name)
        .join("\n"),
      totalBudgetAllocation: computedBudget,
      ...(isCollectionOnly
        ? {
            proposalTitle: collectionTitle || proposal.proposalTitle || title,
            activityCategory: "Others",
            activityCategoryOther: "Collection",
            projectObjectives: `Authorize the collection of ${collectionTitle}.`,
            projectDescription: `Collection of ${collectionTitle} at ${formatPeso(
              collectionAmount,
            )} per student.`,
            requestedStartDateTime:
              selectedMeeting?.startDateTime || "1970-01-01T00:00:00.000Z",
            requestedEndDateTime:
              selectedMeeting?.endDateTime || "1970-01-01T01:00:00.000Z",
            targetVenue: venueIsKnown ? meetingVenue : "Others",
            targetVenueOther: venueIsKnown
              ? ""
              : meetingVenue || "Not applicable",
            expectedAttendees: collectionMembers,
            targetAudience: AUDIENCE_ALL_MEMBERS,
            targetProgram: "",
            targetYearLevel: "",
            targetSection: "",
            sourceOfFunds: collectionTitle,
            totalBudgetAllocation: collectionTotal,
            requiresFeeCollection: true,
          }
        : {}),
    };

    if (!proposal.requiresFeeCollection && !duesHintAcknowledgedRef.current) {
      setShowDuesHint(true);
      window.requestAnimationFrame(() => {
        duesHintRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "center",
        });
      });
      return;
    }

    const payload = new FormData();
    payload.append("meeting", meetingId);
    payload.append("title", title);
    payload.append("subject", existingSubject);
    payload.append(
      "whereasClauses",
      JSON.stringify(
        existingWhereasClauses.map((c) => String(c).trim()).filter(Boolean),
      ),
    );
    payload.append(
      "resolvedClauses",
      JSON.stringify(
        existingResolvedClauses.map((c) => String(c).trim()).filter(Boolean),
      ),
    );
    payload.append("activityProposal", JSON.stringify(activityProposal));
    const planDocumentId =
      meetingPlan?.document?._id ||
      meetingPlan?.document ||
      approvedPlan?._id ||
      resolution?.plan?.document?._id ||
      resolution?.plan?.document ||
      "";
    const planProjectId = meetingPlanLocked
      ? meetingPlan.projectId
      : selectedPlanProjectId;
    payload.append(
      "plan",
      JSON.stringify(
        planProjectId
          ? { document: planDocumentId, projectId: planProjectId }
          : null,
      ),
    );
    payload.append(
      "retainedAttachmentIds",
      JSON.stringify(retainedResolutionFiles.map((item) => item._id)),
    );
    payload.append(
      "retainedProposalAttachmentIds",
      JSON.stringify(retainedProposalFiles.map((item) => item._id)),
    );
    newResolutionFiles.forEach((file) => payload.append("attachments", file));
    newProposalFiles.forEach((file) =>
      payload.append("proposalAttachments", file),
    );

    setIsSaving(true);
    try {
      const response = isEditing
        ? await API.put(`/resolutions/${resolution._id}`, payload)
        : await API.post("/resolutions", payload);
      const action = isEditing ? "updated" : "created";
      const savedNumber = response.data?.resolutionNumber;
      showToast(
        action === "created" && savedNumber
          ? `Resolution created successfully: ${savedNumber}.`
          : `Resolution ${action} successfully.`,
        "success",
      );
      onSaved(response.data, action);
    } catch (requestError) {
      const message = requestError.message || "Unable to save the resolution.";
      setError(message);
      showToast(message, "error");
    } finally {
      setIsSaving(false);
    }
  };

  const inputClass =
    "mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 outline-none transition placeholder:text-slate-400 placeholder:opacity-60 focus:border-[#4A0E17] focus:ring-2 focus:ring-[#4A0E17]/10";
  const labelClass = "text-[11px] font-bold text-slate-700";

  const withFieldError = (field, base = inputClass) =>
    fieldErrors[field]
      ? `${String(base).replace(
          /border-(slate|gray|rose)-\d+/,
          "border-rose-400",
        )} ring-2 ring-rose-100`
      : base;

  const clearFieldError = (field) => {
    setFieldErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  };

  // The hint below Expected Attendees reacts to the attendee number itself.
  const attendeesRaw = String(proposal.expectedAttendees ?? "").trim();
  const hasZeroAttendees =
    attendeesRaw !== "" && Number(attendeesRaw) === 0;
  const fundSourceRows = Array.isArray(proposal.fundSources)
    ? proposal.fundSources
    : [];
  const expectedAttendeeCount = Math.max(
    0,
    Math.floor(Number(proposal.expectedAttendees) || 0),
  );
  // A row with a rate stays live-linked to the expected attendee count.
  const rowAmount = (row) => parseAmountInput(row?.amount);

  // The dues collection plan feeds an expected-only source row automatically.
  const duesRatePerStudent = parseAmountInput(proposal.duesCollectionAmount);
  const duesExpectedTotal =
    Math.round(duesRatePerStudent * expectedAttendeeCount * 100) / 100;
  const hasDuesSource =
    proposal.requiresFeeCollection &&
    duesRatePerStudent > 0 &&
    expectedAttendeeCount > 0;
  const duesSourceName = String(
    proposal.duesCollectionTitle || "Dues Collection",
  ).trim();
  const duesCategoryLabel =
    effectiveProposal.duesCollectionCategory === "others"
      ? String(effectiveProposal.duesCollectionCategoryLabel || "").trim()
      : feeCategories.find(
          (item) => item.value === effectiveProposal.duesCollectionCategory,
        )?.label ||
        String(effectiveProposal.duesCollectionCategoryLabel || "").trim() ||
        String(effectiveProposal.duesCollectionCategory || "").trim();
  const duesSource = hasDuesSource
    ? {
        name: duesSourceName,
        amount: duesExpectedTotal,
        basis: "Expected",
        sourceType: "Rate",
        studentCount: expectedAttendeeCount,
        collectedAmount: 0,
        expectedCollection: duesExpectedTotal,
        ratePerStudent: duesRatePerStudent,
        linkedToDuesPlan: true,
      }
    : null;
  const isDuesSourceName = (name) =>
    Boolean(duesSource) &&
    String(name || "").trim().toLowerCase() === duesSourceName.toLowerCase();
  const isCollectionOnly = proposal.proposalType === "collection";
  const editableFundSourceRows = isCollectionOnly
    ? []
    : fundSourceRows.filter((row) => !isDuesSourceName(row.name));
  const totalSourceCount =
    editableFundSourceRows.length + (duesSource ? 1 : 0);
  const proposalTotal =
    Math.round(
      (editableFundSourceRows.reduce((sum, row) => {
        const amount = rowAmount(row);
        return sum + (amount > 0 ? amount : 0);
      }, 0) +
        (duesSource ? duesSource.amount : 0)) *
        100,
    ) / 100;

  const otherFundingTotal =
    Math.round(
      editableFundSourceRows.reduce((sum, row) => {
        const amount = rowAmount(row);
        return sum + (amount > 0 ? amount : 0);
      }, 0) * 100,
    ) / 100;
  const duesSuggestion = computeSuggestedContribution({
    budget: expectedProjectBudget,
    otherFunding: otherFundingTotal,
    targetCount: proposal.requiresFeeCollection ? expectedAttendeeCount : 0,
  });
  const duesSuggestionAvailable =
    Boolean(proposal.requiresFeeCollection) &&
    duesSuggestion.budget > 0 &&
    duesSuggestion.targetCount > 0;
  const duesSuggestionNeeded =
    duesSuggestionAvailable && duesSuggestion.rate > 0;
  const currentDuesRate = duesRatePerStudent;
  const duesIsManuallyAdjusted =
    currentDuesRate > 0 &&
    duesSuggestion.rate > 0 &&
    Math.abs(currentDuesRate - duesSuggestion.rate) > 0.005;

  useEffect(() => {
    if (!duesSuggestionAvailable || duesSuggestion.rate <= 0) return undefined;
    if (duesAmountTouchedRef.current) return undefined;
    const currentAmount = parseAmountInput(proposal.duesCollectionAmount);
    if (
      currentAmount > 0 &&
      Math.abs(currentAmount - duesSuggestion.rate) < 0.005
    ) {
      return undefined;
    }
    const isAutoValue =
      currentAmount === 0 ||
      Math.abs(currentAmount - autoDuesRateRef.current) < 0.005;
    if (!isAutoValue) return undefined;

    const timer = window.setTimeout(() => {
      autoDuesRateRef.current = duesSuggestion.rate;
      setProposal((current) => ({
        ...current,
        duesCollectionAmount: formatAmountValue(duesSuggestion.rate),
        duesSuggestedRate: duesSuggestion.rate,
        duesSuggestedTargetCount: duesSuggestion.targetCount,
        duesSuggestedBudget: duesSuggestion.budget,
        duesSuggestedOtherFunding: duesSuggestion.otherFunding,
        duesManualOverride: false,
      }));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [
    duesSuggestionAvailable,
    duesSuggestion.rate,
    duesSuggestion.targetCount,
    duesSuggestion.budget,
    duesSuggestion.otherFunding,
    proposal.duesCollectionAmount,
  ]);

  const applySuggestedDuesAmount = () => {
    if (duesSuggestion.rate <= 0) return;
    duesAmountTouchedRef.current = false;
    autoDuesRateRef.current = duesSuggestion.rate;
    setSuggestionCollapsed(true);
    setProposal((current) => ({
      ...current,
      duesCollectionAmount: formatAmountValue(duesSuggestion.rate),
      duesSuggestedRate: duesSuggestion.rate,
      duesSuggestedTargetCount: duesSuggestion.targetCount,
      duesSuggestedBudget: duesSuggestion.budget,
      duesSuggestedOtherFunding: duesSuggestion.otherFunding,
      duesManualOverride: false,
    }));
    clearFieldError("duesCollectionAmount");
  };

  // Warning-only comparison against the plan project's expected budget.
  const fundingComparison = compareFundingToBudget({
    expectedBudget: expectedProjectBudget,
    duesExpected: duesExpectedTotal,
    totalFunding: proposalTotal,
  });
  const fundingNotice =
    fundingComparison.status === "below"
      ? {
          className: "border-amber-300 bg-amber-50 text-amber-900",
          title: "Below expected budget",
          message: `Total expected funding is ${formatPeso(proposalTotal)}, below the ${formatPeso(expectedProjectBudget)} expected budget by ${formatPeso(fundingComparison.gap)}.`,
          hint: "Increase the collection or add another source of funds.",
        }
      : fundingComparison.status === "covered"
        ? {
            className: "border-slate-300 bg-white text-slate-700",
            title: "Collection below budget, covered by other sources",
            message: `Dues collection is ${formatPeso(duesExpectedTotal)}, ${formatPeso(fundingComparison.duesGap)} below the ${formatPeso(expectedProjectBudget)} expected budget. Other sources cover the remaining amount.`,
            hint: "",
          }
        : fundingComparison.status === "met"
          ? {
              className: "border-emerald-200 bg-emerald-50 text-emerald-800",
              title: "Meets expected budget",
              message: `Total expected funding meets the ${formatPeso(expectedProjectBudget)} expected budget for this project / program.`,
              hint: "",
            }
          : null;

  // Link a funding row to a created dues collection so the row amount can be
  // filled from its expected total. Matching accepts both the dropdown value
  // ("Dues Collection: <title>") and a plain title typed by hand.
  const findFeeForSource = (sourceText) => {
    const normalized = String(sourceText || "").trim().toLowerCase();
    if (!normalized) return null;
    return (
      duesCollections.find((fee) => {
        const title = String(fee?.title || "").trim().toLowerCase();
        return (
          normalized === `dues collection: ${title}` || normalized === title
        );
      }) || null
    );
  };

  const feeExpectedTotal = (fee) => {
    if (!fee) return null;
    const expected = Number(fee.expectedCollection);
    if (Number.isFinite(expected)) return expected;
    const amount = Number(fee.amount);
    return Number.isFinite(amount) ? amount : null;
  };

  // Verified payments collected so far for a dues collection.
  const feeCollectedAmount = (fee) => {
    const collected = Number(fee?.collectedAmount);
    return Number.isFinite(collected) && collected > 0 ? collected : 0;
  };

  // Picking a dues collection fills what has already been collected; when
  // nothing is collected yet it falls back to the expected total.
  const preferredSourceAmount = (fee) => {
    const collected = feeCollectedAmount(fee);
    if (collected > 0) return collected;
    return feeExpectedTotal(fee);
  };

  // Snapshot of the dues breakdown stored with the fund source so reviewers can
  // expand the row and see how the amount was computed.
  const feeSourceDetails = (fee) => ({
    sourceType: "Dues",
    studentCount: Math.max(0, Number(fee?.targetMemberCount) || 0),
    collectedAmount: feeCollectedAmount(fee),
    expectedCollection: feeExpectedTotal(fee) ?? 0,
    ratePerStudent: Math.max(0, Number(fee?.amount) || 0),
  });

  const linkedSourceIndex = fundSourceRows.findIndex((row) =>
    findFeeForSource(row.name),
  );
  const linkedFee =
    linkedSourceIndex >= 0
      ? findFeeForSource(fundSourceRows[linkedSourceIndex].name)
      : null;
  const linkedFeeTotal = feeExpectedTotal(linkedFee);
  const linkedFeeCollected = feeCollectedAmount(linkedFee);

  const chooseSourceSuggestion = (index, suggestion) => {
    if (suggestion.kind === "duesPlan") {
      setOpenSourceIndex(-1);
      setHighlightDuesSource(true);
      window.requestAnimationFrame(() => {
        document
          .getElementById("dues-collection-source")
          ?.scrollIntoView({
            behavior: "smooth",
            block: "center",
          });
      });
      window.setTimeout(() => setHighlightDuesSource(false), 1800);
      return;
    }
    setProposal((current) => {
      const rows = (current.fundSources || []).map((row) => ({ ...row }));
      if (!rows[index]) return current;
      if (suggestion.kind === "other") {
        // "Others" means a typed source name, so empty the field and let the
        // user type without the suggestion list reopening over the text.
        rows[index].name = "";
        rows[index].sourceType = "Manual";
        rows[index].studentCount = 0;
        rows[index].collectedAmount = 0;
        rows[index].expectedCollection = 0;
        rows[index].ratePerStudent = 0;
        setSuppressSourceSuggestIndex(index);
        return { ...current, fundSources: rows };
      }
      rows[index].name = suggestion.name;
      if (suggestion.kind === "fee") {
        rows[index].sourceType = "Dues";
        rows[index].studentCount = suggestion.studentCount || 0;
        rows[index].collectedAmount = suggestion.collected || 0;
        rows[index].expectedCollection = suggestion.expected || 0;
        rows[index].ratePerStudent = suggestion.ratePerStudent || 0;
        const currentAmount = String(rows[index].amount ?? "").trim();
        if (
          suggestion.amount != null &&
          (currentAmount === "" || parseAmountInput(currentAmount) === 0)
        ) {
          rows[index].amount = formatAmountValue(suggestion.amount);
          rows[index].basis =
            suggestion.collected > 0 ? "Collected" : "Expected";
        }
      } else {
        rows[index].sourceType = "Manual";
        rows[index].studentCount = 0;
        rows[index].collectedAmount = 0;
        rows[index].expectedCollection = 0;
        rows[index].ratePerStudent = 0;
      }
      return { ...current, fundSources: rows };
    });
    setOpenSourceIndex(-1);
  };

  const renderFileList = (retained, pending, setRetained, setPending) =>
    (retained.length > 0 || pending.length > 0) && (
      <div className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-200">
        {retained.map((file) => (
          <div
            key={file._id}
            className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
          >
            <span className="truncate text-slate-700">{file.originalName}</span>
            <button
              type="button"
              onClick={() =>
                setRetained((items) =>
                  items.filter((item) => item._id !== file._id),
                )
              }
              className="font-bold text-rose-600 hover:text-rose-800"
            >
              Remove
            </button>
          </div>
        ))}
        {pending.map((file, index) => (
          <div
            key={`${file.name}-${index}`}
            className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
          >
            <span className="truncate text-slate-700">{file.name}</span>
            <button
              type="button"
              onClick={() =>
                setPending((items) =>
                  items.filter((_, itemIndex) => itemIndex !== index),
                )
              }
              className="font-bold text-rose-600 hover:text-rose-800"
            >
              Remove
            </button>
          </div>
        ))}
      </div>
    );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="resolution-modal-title"
    >
      <div className="flex max-h-[94vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl">
        <div className="flex items-start justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2
              id="resolution-modal-title"
              className="text-base font-extrabold text-[#4A0E17]"
            >
              {isEditing ? "Edit Resolution" : "Create Resolution"}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {isEditing
                ? "Update the drafted resolution and its embedded activity proposal."
                : "Draft a resolution grounded on a held meeting, with its activity proposal embedded."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close resolution form"
          >
            ✕
          </button>
        </div>

        <form
          ref={resolutionFormRef}
          onSubmit={handleSubmit}
          noValidate
          className="flex min-h-0 flex-1 flex-col"
        >
          <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-6 py-5">
            {error && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700">
                {error}
              </div>
            )}

            <section>
              <h3 className="border-b border-slate-200 pb-2 text-xs font-extrabold uppercase text-[#4A0E17]">
                Resolution Details
              </h3>
              <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
                <label className={`${labelClass} md:col-span-2`}>
                  Basis Meeting <span className="text-rose-600">*</span>
                  <select
                    className={withFieldError("meetingId")}
                    value={meetingId}
                    onChange={handleMeetingChange}
                    required
                  >
                    <option value="">Choose a held meeting</option>
                    {meetings.map((meeting) => {
                      const isAdopted = adoptedMeetingIds.has(
                        String(meeting._id),
                      );
                      return (
                        <option
                          key={meeting._id}
                          value={meeting._id}
                          disabled={isAdopted}
                        >
                          {formatMeetingLabel(meeting, isAdopted)}
                        </option>
                      );
                    })}
                  </select>
                  {meetings.length === 0 && (
                    <span className="mt-1 block text-[10px] font-normal text-slate-500">
                      No concluded meetings are available yet. Hold the meeting
                      first, then draft its resolution.
                    </span>
                  )}
                </label>
                <label className={`${labelClass} md:col-span-2`}>
                  Resolution Number
                  <input
                    className={`${inputClass} bg-slate-50 text-slate-500`}
                    value={
                      resolution?.resolutionNumber ||
                      nextResolutionNumber ||
                      "Generating..."
                    }
                    readOnly
                    tabIndex={-1}
                    aria-label="Resolution number"
                  />
                  <span className="mt-1 block text-[10px] font-normal text-slate-400">
                    Assigned automatically using the organization acronym,
                    academic year, and sequence.
                  </span>
                </label>
                <label className={`${labelClass} md:col-span-2`}>
                  Resolution Title <span className="text-rose-600">*</span>
                  <input
                    className={withFieldError("title")}
                    value={title}
                    onChange={(event) => {
                      setTitle(event.target.value.toUpperCase());
                      clearFieldError("title");
                    }}
                    maxLength={200}
                    placeholder="CICSSO Week Resolution"
                    required
                  />
                  <span className="mt-1 flex items-center justify-between gap-2 text-[10px] font-normal text-slate-400">
                    <span>
                      Auto-filled from the meeting's Program / Service. You can
                      edit it.
                    </span>
                    <span>{String(title || "").length}/200</span>
                  </span>
                </label>
              </div>
            </section>

            <section>
              <h3 className="border-b border-slate-200 pb-2 text-xs font-extrabold uppercase text-[#4A0E17]">
                {proposal.proposalType === "collection"
                  ? "Collection Resolution"
                  : "Embedded Activity Proposal"}
              </h3>
              <label className="mt-3 flex items-center gap-2 text-[11px] font-bold text-slate-700">
                <input
                  type="checkbox"
                  checked={proposal.proposalType === "collection"}
                  onChange={handleCollectionOnlyToggle}
                  className="h-4 w-4 rounded border-slate-300 text-[#4A0E17]"
                />
                Collection only (no activity will be held)
              </label>
              {proposal.proposalType === "collection" && (
                <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
                  <label className={labelClass}>
                    Reason for collection{" "}
                    <span className="text-rose-600">*</span>
                    <select
                      className={withFieldError("duesCollectionReason")}
                      name="duesCollectionReason"
                      value={proposal.duesCollectionReason}
                      onChange={(event) => {
                        const value = event.target.value;
                        setProposal((current) => ({
                          ...current,
                          duesCollectionReason: value,
                          ...(value === "Others"
                            ? {}
                            : { duesCollectionReasonOther: "" }),
                        }));
                        clearFieldError("duesCollectionReason");
                        if (value !== "Others") {
                          clearFieldError("duesCollectionReasonOther");
                        }
                      }}
                      required
                    >
                      <option value="">Select a reason</option>
                      {COLLECTION_REASONS.map((reason) => (
                        <option key={reason} value={reason}>
                          {reason}
                        </option>
                      ))}
                      <option value="Others">Others</option>
                    </select>
                    <span className="mt-1 block text-[10px] font-normal text-slate-500">
                      Collection only resolutions hold no activity, so the
                      reason is recorded here.
                    </span>
                  </label>
                  {proposal.duesCollectionReason === "Others" && (
                    <label className={labelClass}>
                      Specify reason{" "}
                      <span className="text-rose-600">*</span>
                      <input
                        className={withFieldError("duesCollectionReasonOther")}
                        name="duesCollectionReasonOther"
                        value={proposal.duesCollectionReasonOther}
                        onChange={updateProposalField}
                        maxLength={150}
                        placeholder="Fine collection for missed activities"
                        required
                      />
                    </label>
                  )}
                </div>
              )}
              <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
                <div
                  className={
                    proposal.proposalType === "collection"
                      ? "hidden"
                      : "contents"
                  }
                >
                {meetingPlanLocked && (
                  <div className={`${labelClass} md:col-span-2`}>
                    Program / Service
                    <div className="mt-1 flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                      <span className="text-xs font-bold text-slate-700">
                        {meetingPlan.programService ||
                          getProjectTitleLine({
                            title: meetingPlan.projectTitle,
                          }) ||
                          "Linked Organization Plan project"}
                      </span>
                      <span className="rounded-md border border-[#4A0E17]/20 bg-[#4A0E17]/5 px-2 py-0.5 text-[10px] font-bold text-[#4A0E17]">
                        From meeting
                      </span>
                    </div>
                    <span className="mt-1 block text-[10px] font-normal text-slate-400">
                      Locked to the Program / Service of the selected meeting.
                    </span>
                  </div>
                )}
                {selectedPlanProject && (
                  <div className={`${labelClass} md:col-span-2`}>
                    Expected budget for this project / program
                    <div className="mt-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                      <span className="text-xs font-bold text-slate-700">
                        {expectedProjectBudget > 0
                          ? formatPeso(expectedProjectBudget)
                          : "No expected budget set in the plan"}
                      </span>
                    </div>
                    <span className="mt-1 block text-[10px] font-normal text-slate-400">
                      For reference only. Add the actual source of funds below.
                    </span>
                  </div>
                )}
                <label className={labelClass}>
                  Proposal Title <span className="text-rose-600">*</span>
                  <input
                    className={withFieldError("proposalTitle")}
                    name="proposalTitle"
                    value={proposal.proposalTitle}
                    onChange={updateProposalField}
                    maxLength={150}
                    placeholder="Intrams 2026"
                    required
                  />
                  <span className="mt-1 block text-right text-[10px] font-normal text-slate-400">
                    {String(proposal.proposalTitle || "").length}/150
                  </span>
                </label>
                <label className={labelClass}>
                  Activity Category <span className="text-rose-600">*</span>
                  <select
                    className={inputClass}
                    name="activityCategory"
                    value={proposal.activityCategory}
                    onChange={updateProposalField}
                    required
                  >
                    {activityCategories.map((item) => (
                      <option key={item}>{item}</option>
                    ))}
                  </select>
                </label>
                {proposal.activityCategory === "Others" && (
                  <label className={labelClass}>
                    Specify Category <span className="text-rose-600">*</span>
                    <input
                      className={withFieldError("activityCategoryOther")}
                      name="activityCategoryOther"
                      value={proposal.activityCategoryOther || ""}
                      onChange={updateProposalField}
                      maxLength={100}
                      placeholder="Cultural Presentation"
                      required
                    />
                  </label>
                )}
                <label className={`${labelClass} md:col-span-2`}>
                  Project Objectives <span className="text-rose-600">*</span>
                  <textarea
                    className={withFieldError("projectObjectives")}
                    name="projectObjectives"
                    value={proposal.projectObjectives}
                    onChange={updateProposalField}
                    rows={3}
                    placeholder="Promote school spirit and teamwork"
                    required
                  />
                </label>
                <label className={`${labelClass} md:col-span-2`}>
                  Project Description <span className="text-rose-600">*</span>
                  <textarea
                    className={withFieldError("projectDescription")}
                    name="projectDescription"
                    value={proposal.projectDescription}
                    onChange={updateProposalField}
                    rows={4}
                    placeholder="A three-day sports event for all students"
                    required
                  />
                </label>
                <label className={labelClass}>
                  Requested Start <span className="text-rose-600">*</span>
                  <input
                    type="datetime-local"
                    className={withFieldError("requestedStartDateTime")}
                    name="requestedStartDateTime"
                    value={proposal.requestedStartDateTime}
                    onChange={updateProposalField}
                    required
                  />
                </label>
                <label className={labelClass}>
                  Requested End <span className="text-rose-600">*</span>
                  <input
                    type="datetime-local"
                    className={withFieldError("requestedEndDateTime")}
                    name="requestedEndDateTime"
                    value={proposal.requestedEndDateTime}
                    onChange={updateProposalField}
                    required
                  />
                </label>
                <label className={labelClass}>
                  Target Venue <span className="text-rose-600">*</span>
                  <select
                    className={inputClass}
                    name="targetVenue"
                    value={proposal.targetVenue}
                    onChange={updateProposalField}
                    required
                  >
                    {venues.map((item) => (
                      <option key={item}>{item}</option>
                    ))}
                  </select>
                </label>
                {proposal.targetVenue === "Others" && (
                  <label className={labelClass}>
                    Specify Venue <span className="text-rose-600">*</span>
                    <input
                      className={withFieldError("targetVenueOther")}
                      name="targetVenueOther"
                      value={proposal.targetVenueOther || ""}
                      onChange={updateProposalField}
                      maxLength={150}
                      placeholder="Mini forest"
                      required
                    />
                  </label>
                )}
                <div className={`${labelClass} md:col-span-2`}>
                  <span>
                    Target Audience <span className="text-rose-600">*</span>
                  </span>
                  <div className="mt-1 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <label className="text-[10px] font-bold text-slate-500">
                      Audience
                      <select
                        className={inputClass}
                        name="targetProgram"
                        value={audienceProgram}
                        onChange={handleAudienceSelectChange("program")}
                      >
                        <option value="">All members</option>
                        {audienceGroups.programs.map((program) => (
                          <option key={program} value={program}>
                            {program}
                          </option>
                        ))}
                        <option value={AUDIENCE_ORG_OFFICERS}>
                          Org Officers
                        </option>
                      </select>
                    </label>
                    {audienceProgram !== AUDIENCE_ORG_OFFICERS && (
                      <label className="text-[10px] font-bold text-slate-500">
                        Year level
                        <select
                          className={inputClass}
                          name="targetYearLevel"
                          value={audienceYear}
                          onChange={handleAudienceSelectChange("year")}
                        >
                          <option value="">All year levels</option>
                          {audienceGroups.years.map((year) => (
                            <option key={year} value={year}>
                              {year}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>
                  <span className="mt-1 block text-[10px] font-normal text-slate-500">
                    {audienceTracksRoster ? (
                      <>
                        Target audience:{" "}
                        <span className="font-bold text-slate-700">
                          {audienceLabel}
                        </span>
                        .
                        {audienceRosterCount != null &&
                          ` ${audienceRosterCount} ${
                            audienceRosterCount === 1 ? "member" : "members"
                          } registered.`}
                      </>
                    ) : (
                      <>
                        Saved audience:{" "}
                        <span className="font-bold text-slate-700">
                          {audienceLabel}
                        </span>
                        . Pick a program, year level, or section to update it.
                      </>
                    )}
                  </span>
                </div>
                <label className={labelClass}>
                  Expected Attendees <span className="text-rose-600">*</span>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    className={withFieldError("expectedAttendees")}
                    name="expectedAttendees"
                    value={proposal.expectedAttendees}
                    onChange={handleAttendeesChange}
                    placeholder="50"
                    required
                  />
                  {rosterCount != null && (
                    <span className="mt-1 block text-[10px] font-normal text-slate-500">
                      {hasZeroAttendees ? (
                        <span className="font-bold text-amber-700">
                          No attendees in {audienceLabel}.
                        </span>
                      ) : audienceTracksRoster ? (
                        <>
                          Members registered in {audienceLabel}:{" "}
                          {audienceRosterCount}.{" "}
                          {audienceRosterCount === 0 &&
                            "No members to invite yet. Register members first. "}
                        </>
                      ) : (
                        <>
                          Enter the expected number of attendees for{" "}
                          {audienceLabel}.
                        </>
                      )}{" "}
                      {audienceTracksRoster && (
                        <button
                          type="button"
                          onClick={fillAttendeesFromRoster}
                          className="font-bold text-[#4A0E17] hover:underline"
                        >
                          Use roster count
                        </button>
                      )}
                    </span>
                  )}
                </label>
                </div>
                {proposal.proposalType !== "collection" && (
                  <div ref={duesHintRef} className="relative mt-1 md:col-span-2">
                    <label className="flex items-center gap-2 text-[11px] font-bold text-slate-700">
                    <input
                      type="checkbox"
                      name="requiresFeeCollection"
                      checked={proposal.requiresFeeCollection}
                      onChange={handleFeeCollectionToggle}
                      className="h-4 w-4 rounded border-slate-300 text-[#4A0E17]"
                    />
                    This activity will require a dues collection.
                  </label>
                  {showDuesHint && !proposal.requiresFeeCollection && (
                    <div className="absolute left-0 top-full z-30 mt-2 w-full max-w-lg">
                      <div className="absolute -top-1.5 left-6 h-3 w-3 rotate-45 border-l border-t border-amber-200 bg-amber-50" />
                      <div className="relative rounded-lg border border-amber-200 bg-amber-50 p-3 text-[11px] leading-5 text-amber-900 shadow-lg">
                        <p className="font-semibold">
                          Tick this only if students will pay a dues collection
                          for this activity. If the activity is funded by org
                          funds or sponsors, leave it unticked and add those
                          sources below.
                        </p>
                        <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={continueWithoutDues}
                            className="rounded-md border border-amber-300 bg-white px-2.5 py-1 text-[10px] font-bold text-amber-900 hover:bg-amber-100"
                          >
                            Continue without a dues collection
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowDuesHint(false)}
                            aria-label="Dismiss hint"
                            className="rounded-md px-2 py-1 text-xs font-bold text-amber-700 hover:bg-amber-100"
                          >
                            ✕
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                  </div>
                )}
                {proposal.requiresFeeCollection && (
                  <div className="mt-1 rounded-xl border border-slate-200 bg-slate-50/70 p-4 md:col-span-2">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[10px] font-black uppercase tracking-[0.15em] text-slate-500">
                        Dues Collection Plan
                      </p>
                      <div className="flex shrink-0 items-center gap-1">
                        {isDuesPlanCollapsed ? (
                          <button
                            type="button"
                            onClick={() => setIsDuesPlanCollapsed(false)}
                            className="rounded-lg border border-slate-300 bg-white px-3 py-1 text-[10px] font-black text-[#4A0E17] hover:bg-slate-100"
                          >
                            Edit
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={collapseDuesPlan}
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[10px] font-black text-[#4A0E17] hover:bg-slate-100"
                          >
                            Done
                          </button>
                        )}
                      </div>
                    </div>
                    {isDuesPlanCollapsed ? (
                      <div className="mt-3 rounded-lg border border-slate-200 bg-white px-3 py-2">
                        <p className="text-xs font-black text-slate-800">
                          {proposal.duesCollectionTitle || "Dues Collection"}
                        </p>
                        <p className="mt-0.5 text-[10px] font-semibold text-slate-500">
                          {duesCategoryLabel || "No category"} ·{" "}
                          {formatPeso(duesRatePerStudent)} per student
                        </p>
                        {proposal.proposalType === "collection" && (
                          <p className="mt-0.5 text-[10px] font-semibold text-slate-500">
                            {proposal.duesCollectionTargetYearLevel || "All"} ·{" "}
                            {expectedAttendeeCount} members
                          </p>
                        )}
                        <p className="mt-0.5 text-[10px] font-bold text-slate-700">
                          Expected total:{" "}
                          {formatPeso(
                            Math.round(
                              duesRatePerStudent * expectedAttendeeCount * 100,
                            ) / 100,
                          )}
                        </p>
                      </div>
                    ) : (
                      <>
                    <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                      <label className={labelClass}>
                        Fee Category{" "}
                        <span className="text-rose-600">*</span>
                        <select
                          className={withFieldError("duesCollectionCategory")}
                          value={
                            lockedFeeCategory ||
                            proposal.duesCollectionCategory
                          }
                          onChange={handleDuesCategoryChange}
                          required
                        >
                          <option value="">Select a fee category</option>
                          {feeCategories.map((item) => (
                            <option
                              key={item.value}
                              value={item.value}
                              disabled={
                                Boolean(lockedFeeCategory) &&
                                item.value !== lockedFeeCategory
                              }
                            >
                              {item.label}
                            </option>
                          ))}
                          {lockedFeeCategory &&
                            !feeCategories.some(
                              (item) => item.value === lockedFeeCategory,
                            ) && (
                              <option value={lockedFeeCategory}>
                                {lockedFeeCategory}
                              </option>
                            )}
                          {proposal.duesCollectionCategory &&
                            proposal.duesCollectionCategory !==
                              lockedFeeCategory &&
                            !feeCategories.some(
                              (item) =>
                                item.value === proposal.duesCollectionCategory,
                            ) && (
                              <option
                                value={proposal.duesCollectionCategory}
                                disabled={Boolean(lockedFeeCategory)}
                              >
                                {String(
                                  proposal.duesCollectionCategoryLabel || "",
                                ).trim() ||
                                  proposal.duesCollectionCategory}
                              </option>
                            )}
                        </select>
                        <span className="mt-1 block text-[10px] font-normal text-slate-500">
                          {lockedFeeCategory
                            ? "Locked to the Program / Service of the linked Organization Plan project."
                            : feeCategories.length > 0
                              ? "Categories come from the approved Organization Plan projects."
                              : "No approved Organization Plan projects found. Approve a plan first."}
                        </span>
                      </label>
                      {effectiveProposal.duesCollectionCategory === "others" && (
                        <label className={labelClass}>
                          Specify Fee Category{" "}
                          <span className="text-rose-600">*</span>
                          <input
                            className={withFieldError(
                              "duesCollectionCategoryLabel",
                            )}
                            name="duesCollectionCategoryLabel"
                            value={proposal.duesCollectionCategoryLabel}
                            onChange={updateProposalField}
                            maxLength={150}
                            placeholder="Cultural Fee"
                            required
                          />
                        </label>
                      )}
                      <label className={labelClass}>
                        Collection Title{" "}
                        <span className="text-rose-600">*</span>
                        <input
                          className={withFieldError("duesCollectionTitle")}
                          name="duesCollectionTitle"
                          value={proposal.duesCollectionTitle}
                          onChange={updateProposalField}
                          maxLength={50}
                          placeholder="Intrams 2026"
                          required
                        />
                        <span className="mt-1 block text-right text-[10px] font-normal text-slate-400">
                          {String(proposal.duesCollectionTitle || "").length}
                          /50
                        </span>
                      </label>
                      <label className={labelClass}>
                        Amount per Student{" "}
                        <span className="text-rose-600">*</span>
                        <div className="relative mt-1">
                          <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-xs font-bold text-slate-500">
                            ₱
                          </span>
                          <input
                            type="text"
                            inputMode="decimal"
                            autoComplete="off"
                            className={withFieldError(
                              "duesCollectionAmount",
                              "w-full rounded-lg border border-slate-300 bg-white py-2 pl-7 pr-3 text-right text-xs text-slate-800 outline-none transition placeholder:text-slate-400 placeholder:opacity-60 focus:border-[#4A0E17] focus:ring-2 focus:ring-[#4A0E17]/10",
                            )}
                            value={proposal.duesCollectionAmount}
                            onChange={handleDuesAmountChange}
                            onBlur={handleDuesAmountBlur}
                            placeholder="0.00"
                            required
                          />
                        </div>
                      </label>
                      {proposal.proposalType === "collection" && (
                        <>
                          <label className={labelClass}>
                            Target Year Level{" "}
                            <span className="text-rose-600">*</span>
                            <select
                              className={withFieldError(
                                "duesCollectionTargetYearLevel",
                              )}
                              value={
                                proposal.duesCollectionTargetYearLevel || "All"
                              }
                              onChange={handleCollectionTargetYearChange}
                              required
                            >
                              {[
                                "All",
                                "1st Year",
                                "2nd Year",
                                "3rd Year",
                                "4th Year",
                                "5th Year+",
                              ].map((year) => (
                                <option key={year} value={year}>
                                  {year === "All" ? "All year levels" : year}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className={labelClass}>
                            Expected Members{" "}
                            <span className="text-rose-600">*</span>
                            <input
                              type="number"
                              min="1"
                              step="1"
                              className={withFieldError("expectedAttendees")}
                              name="expectedAttendees"
                              value={proposal.expectedAttendees}
                              onChange={handleAttendeesChange}
                              placeholder="0"
                              required
                            />
                            <span className="mt-1 block text-[10px] font-normal text-slate-500">
                              Auto-filled from the roster for the selected year
                              level. You can adjust it.
                            </span>
                          </label>
                          <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 md:col-span-2">
                            <p className="text-[9px] font-black uppercase tracking-wide text-slate-400">
                              Expected Collection
                            </p>
                            <p className="mt-0.5 text-sm font-black text-[#4A0E17]">
                              {formatPeso(duesExpectedTotal)}
                            </p>
                            <p className="mt-0.5 text-[10px] font-semibold text-slate-500">
                              {expectedAttendeeCount} members ×{" "}
                              {formatPeso(duesRatePerStudent)}
                            </p>
                          </div>
                        </>
                      )}
                      {duesSuggestionNeeded &&
                        suggestionCollapsed &&
                        !duesIsManuallyAdjusted && (
                          <div className="overflow-hidden rounded-xl border border-emerald-200 bg-white shadow-sm md:col-span-2">
                            <div className="flex flex-wrap items-center justify-between gap-2 border-l-4 border-emerald-500 px-4 py-3">
                              <div className="flex items-start gap-2.5">
                                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200">
                                  <CheckCircle2
                                    className="h-4 w-4"
                                    aria-hidden="true"
                                  />
                                </span>
                                <div>
                                  <p className="text-[10px] font-black uppercase tracking-wide text-emerald-800">
                                    Suggested amount applied
                                  </p>
                                  <p className="mt-0.5 text-[10px] font-semibold text-emerald-900">
                                    {formatPeso(duesSuggestion.rate)} per
                                    student · Projected{" "}
                                    {formatPeso(duesSuggestion.projected)}
                                  </p>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => setSuggestionCollapsed(false)}
                                className="rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-[10px] font-bold text-emerald-800 hover:bg-emerald-50"
                              >
                                Show details
                              </button>
                            </div>
                          </div>
                        )}
                      {duesSuggestionNeeded &&
                        (!suggestionCollapsed || duesIsManuallyAdjusted) && (
                        <div className="overflow-hidden rounded-xl border border-[#D4AF37]/50 bg-white shadow-sm md:col-span-2">
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D4AF37]/30 bg-[#FFF8E1] px-3 py-2">
                            <div className="flex items-center gap-2">
                              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[#4A0E17] text-[#F3D27A]">
                                <Calculator
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                              </span>
                              <div>
                                <p className="text-[8px] font-black uppercase tracking-[0.14em] text-[#7A610D]">
                                  Suggested Contribution
                                </p>
                                <p className="text-[9px] leading-tight text-slate-600">
                                  Based on the approved plan budget and target
                                  students.
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={applySuggestedDuesAmount}
                              className="inline-flex items-center justify-center gap-1 rounded-lg bg-[#4A0E17] px-2.5 py-1.5 text-[10px] font-extrabold text-[#F3D27A] shadow-sm transition hover:bg-[#601520]"
                            >
                              Use suggested amount
                              <ArrowRight
                                className="h-3 w-3"
                                aria-hidden="true"
                              />
                            </button>
                          </div>

                          <div className="grid gap-2 px-3 py-2.5 lg:grid-cols-[minmax(0,0.7fr)_minmax(0,2fr)]">
                            <div className="flex flex-col justify-between rounded-lg border border-[#D4AF37]/50 bg-[#FFF8E1] p-2.5">
                              <div>
                                <p className="text-[8px] font-black uppercase tracking-[0.12em] text-[#7A610D]">
                                  Suggested per student
                                </p>
                                <p className="mt-1 text-xl font-black leading-none text-[#4A0E17]">
                                  {formatPeso(duesSuggestion.rate)}
                                </p>
                              </div>
                              <p className="mt-1.5 flex items-center gap-1 text-[9px] font-semibold text-slate-600">
                                <Users
                                  className="h-3 w-3 text-[#7A610D]"
                                  aria-hidden="true"
                                />
                                {duesSuggestion.targetCount} target students
                              </p>
                            </div>

                            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                              <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-2">
                                <p className="flex items-center gap-1.5 text-[8px] font-extrabold uppercase tracking-wide text-slate-400">
                                  <Wallet
                                    className="h-3.5 w-3.5"
                                    aria-hidden="true"
                                  />
                                  Plan budget
                                </p>
                                <p className="mt-0.5 text-xs font-black text-slate-800">
                                  {formatPeso(duesSuggestion.budget)}
                                </p>
                                <p className="mt-0.5 text-[8px] leading-tight text-slate-400">
                                  Other funding{" "}
                                  {formatPeso(duesSuggestion.otherFunding)}
                                </p>
                              </div>

                              <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-2">
                                <p className="flex items-center gap-1.5 text-[8px] font-extrabold uppercase tracking-wide text-slate-400">
                                  <Calculator
                                    className="h-3.5 w-3.5"
                                    aria-hidden="true"
                                  />
                                  Required from students
                                </p>
                                <p className="mt-0.5 text-xs font-black text-slate-800">
                                  {formatPeso(duesSuggestion.required)}
                                </p>
                                <p className="mt-0.5 text-[8px] leading-tight text-slate-400">
                                  Plan budget less other funding
                                </p>
                              </div>

                              <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-2">
                                <p className="flex items-center gap-1.5 text-[8px] font-extrabold uppercase tracking-wide text-slate-400">
                                  <TrendingUp
                                    className="h-3.5 w-3.5"
                                    aria-hidden="true"
                                  />
                                  Projected collection
                                </p>
                                <p className="mt-0.5 text-xs font-black text-slate-800">
                                  {formatPeso(duesSuggestion.projected)}
                                </p>
                                <p className="mt-0.5 text-[8px] leading-tight text-slate-400">
                                  {duesSuggestion.targetCount} x{" "}
                                  {formatPeso(duesSuggestion.rate)}
                                </p>
                              </div>

                              <div
                                className={`rounded-lg border px-2.5 py-2 ${
                                  duesSuggestion.surplus > 0
                                    ? "border-emerald-200 bg-emerald-50"
                                    : "border-slate-200 bg-slate-50/70"
                                }`}
                              >
                                <p
                                  className={`flex items-center gap-1.5 text-[8px] font-extrabold uppercase tracking-wide ${
                                    duesSuggestion.surplus > 0
                                      ? "text-emerald-700"
                                      : "text-slate-400"
                                  }`}
                                >
                                  <CheckCircle2
                                    className="h-3.5 w-3.5"
                                    aria-hidden="true"
                                  />
                                  {duesSuggestion.surplus > 0
                                    ? "Surplus"
                                    : "Balance"}
                                </p>
                                <p
                                  className={`mt-0.5 text-xs font-black ${
                                    duesSuggestion.surplus > 0
                                      ? "text-emerald-800"
                                      : "text-slate-800"
                                  }`}
                                >
                                  {formatPeso(duesSuggestion.surplus)}
                                </p>
                                <p
                                  className={`mt-0.5 text-[8px] leading-tight ${
                                    duesSuggestion.surplus > 0
                                      ? "text-emerald-600"
                                      : "text-slate-400"
                                  }`}
                                >
                                  {duesSuggestion.surplus > 0
                                    ? "After rounding up"
                                    : "Exact cover"}
                                </p>
                              </div>
                            </div>
                          </div>

                          {duesIsManuallyAdjusted && (
                            <div className="flex items-start gap-2 border-t border-amber-200 bg-amber-50 px-3 py-2 text-[9px] font-semibold text-amber-800">
                              <AlertCircle
                                className="mt-0.5 h-3 w-3 shrink-0"
                                aria-hidden="true"
                              />
                              Manually adjusted. The suggested amount is{" "}
                              {formatPeso(duesSuggestion.rate)} per student.
                            </div>
                          )}
                        </div>
                      )}
                      {proposal.requiresFeeCollection &&
                        duesSuggestionAvailable &&
                        duesSuggestion.rate <= 0 && (
                          <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[10px] font-semibold text-emerald-800 md:col-span-2">
                            The approved budget is already covered by other
                            funding sources. No student collection is needed.
                          </p>
                        )}
                      {proposal.requiresFeeCollection &&
                        !duesSuggestionAvailable && (
                          <p className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-[10px] font-semibold text-slate-500 md:col-span-2">
                            Set the expected attendees and link the resolution
                            to a plan project with a budget to compute a
                            suggested contribution.
                          </p>
                        )}
                    </div>
                    <p className="mt-2 text-[10px] font-normal text-slate-500">
                      This amount will be used when the dues collection is
                      created for this resolution.
                    </p>
                      </>
                    )}
                    {fundingNotice && (
                      <div
                        className={`mt-3 rounded-lg border px-3 py-2 ${fundingNotice.className}`}
                      >
                        <p className="text-[10px] font-black uppercase tracking-wide">
                          {fundingNotice.title}
                        </p>
                        <p className="mt-0.5 text-[10px] font-semibold">
                          {fundingNotice.message}
                        </p>
                        {fundingNotice.hint && (
                          <p className="mt-0.5 text-[10px] font-normal">
                            {fundingNotice.hint}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}
                <div className={`${labelClass} md:col-span-2`}>
                  Source of Funds <span className="text-rose-600">*</span>
                  <div className="space-y-2">
                    {duesSource && (
                      <div
                        id="dues-collection-source"
                        className={`rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 transition-shadow ${
                          highlightDuesSource
                            ? "ring-2 ring-emerald-300"
                            : ""
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-xs font-bold text-slate-800">
                              {duesSource.name}
                            </p>
                            <p className="text-[10px] font-semibold text-amber-800">
                              Auto from dues plan · {expectedAttendeeCount}{" "}
                              {proposal.proposalType === "collection"
                                ? "members"
                                : "attendees"}{" "}
                              × {formatPeso(duesRatePerStudent)}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <span className="rounded-md border border-amber-300 bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-900">
                              Expected
                            </span>
                            <span className="text-xs font-bold text-slate-800">
                              {formatPeso(duesSource.amount)}
                            </span>
                          </div>
                        </div>
                      </div>
                    )}
                    {proposal.proposalType !== "collection" &&
                      fundSourceRows.map((source, index) => {
                      if (isDuesSourceName(source.name)) return null;
                      if (source.sourceType === "Borrowed") {
                        const lenderFee =
                          source.borrowedFromType === "Dues"
                            ? duesCollections.find(
                                (fee) =>
                                  String(fee._id) ===
                                  String(source.borrowedFromFee),
                              )
                            : null;
                        const otherBorrowedTotal = lenderFee
                          ? otherBorrowedFromFeeTotal(
                              fundSourceRows,
                              index,
                              source.borrowedFromFee,
                            )
                          : 0;
                        const remainingAvailable = lenderFee
                          ? Math.max(
                              0,
                              Number(lenderFee.availableForBorrowing || 0) -
                                otherBorrowedTotal,
                            )
                          : 0;
                        const borrowedAmount = parseAmountInput(source.amount);
                        const exceedsAvailable =
                          Boolean(lenderFee) &&
                          borrowedAmount > remainingAvailable;

                        if (
                          source.rowId &&
                          collapsedBorrowedRowIds.has(source.rowId)
                        ) {
                          const lenderLabel =
                            lenderFee?.title ||
                            String(source.borrowedFromName || "").trim() ||
                            (source.borrowedFromType === "External"
                              ? "Other"
                              : "Dues collection");
                          return (
                            <div
                              key={index}
                              className="rounded-xl border border-violet-200 bg-violet-50/60 px-3 py-2"
                            >
                              <div className="flex items-center justify-between gap-3">
                                <div className="min-w-0">
                                  <p className="truncate text-xs font-black text-slate-800">
                                    Borrowed from {lenderLabel}
                                  </p>
                                  <p className="mt-0.5 text-[10px] font-semibold text-violet-700">
                                    {formatPeso(source.amount)} • Due{" "}
                                    {formatDisplayDate(source.repaymentDueDate)}
                                  </p>
                                  {exceedsAvailable && (
                                    <p className="mt-0.5 text-[9px] font-bold text-rose-600">
                                      Exceeds available balance of{" "}
                                      {formatPeso(remainingAvailable)}
                                    </p>
                                  )}
                                </div>
                                <div className="flex shrink-0 items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => expandBorrowedRow(source.rowId)}
                                    className="rounded-lg border border-violet-300 bg-white px-3 py-1.5 text-[10px] font-black text-violet-700 hover:bg-violet-100"
                                  >
                                    Edit
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => removeSourceRow(index)}
                                    aria-label={`Remove source of funds ${index + 1}`}
                                    className="rounded-lg border border-rose-200 bg-white px-2 py-1.5 text-[10px] font-bold text-rose-600 hover:bg-rose-50"
                                  >
                                    ✕
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        }

                        return (
                          <div
                            key={index}
                            className="space-y-2 rounded-xl border border-violet-200 bg-violet-50/50 p-3"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10px] font-black uppercase tracking-[0.12em] text-violet-700">
                                Borrowed funds
                              </span>
                              <div className="flex shrink-0 items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => collapseBorrowedRow(index)}
                                  className="rounded-lg border border-violet-300 bg-white px-2.5 py-1 text-[10px] font-black text-violet-700 hover:bg-violet-100"
                                >
                                  Done
                                </button>
                                <button
                                  type="button"
                                  onClick={() => removeSourceRow(index)}
                                  aria-label={`Remove source of funds ${index + 1}`}
                                  className="rounded-lg border border-rose-200 bg-white px-2 py-1 text-[10px] font-bold text-rose-600 hover:bg-rose-50"
                                >
                                  ✕
                                </button>
                              </div>
                            </div>
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              <label className="text-[10px] font-bold text-slate-600">
                                Borrow from
                                <select
                                  className={inputClass}
                                  value={source.borrowedFromType || "Dues"}
                                  onChange={(event) =>
                                    updateBorrowedRow(
                                      index,
                                      "borrowedFromType",
                                      event.target.value,
                                    )
                                  }
                                >
                                  <option value="Dues">
                                    Dues collection
                                  </option>
                                  <option value="External">
                                    Other
                                  </option>
                                </select>
                              </label>
                              {source.borrowedFromType === "Dues" ? (
                                <label className="text-[10px] font-bold text-slate-600">
                                  Dues collection
                                  <select
                                    className={withFieldError(
                                      `sourceFee-${index}`,
                                      inputClass,
                                    )}
                                    value={source.borrowedFromFee || ""}
                                    onChange={(event) =>
                                      updateBorrowedRow(
                                        index,
                                        "borrowedFromFee",
                                        event.target.value,
                                      )
                                    }
                                  >
                                    <option value="">Select a collection</option>
                                    {duesCollections.map((fee) => (
                                      <option key={fee._id} value={fee._id}>
                                        {fee.title} ·{" "}
                                        {formatPeso(fee.collectedAmount)}{" "}
                                        collected
                                      </option>
                                    ))}
                                  </select>
                                </label>
                              ) : (
                                <label className="text-[10px] font-bold text-slate-600">
                                  Source / lender
                                  <input
                                    className={withFieldError(
                                      `sourceLender-${index}`,
                                    )}
                                    value={source.borrowedFromName || ""}
                                    onChange={(event) =>
                                      updateBorrowedRow(
                                        index,
                                        "borrowedFromName",
                                        event.target.value,
                                      )
                                    }
                                    placeholder="Enter source or lender name"
                                    maxLength={200}
                                  />
                                </label>
                              )}
                              {source.borrowedFromType === "Dues" &&
                                lenderFee && (
                                  <div className="grid grid-cols-2 gap-2 rounded-lg border border-violet-100 bg-white px-3 py-2 text-[10px] sm:col-span-2">
                                    <div>
                                      <p className="font-black uppercase tracking-wide text-slate-400">
                                        Collected
                                      </p>
                                      <p className="mt-0.5 font-black text-slate-700">
                                        {formatPeso(
                                          lenderFee.collectedAmount,
                                        )}
                                      </p>
                                    </div>
                                    <div>
                                      <p className="font-black uppercase tracking-wide text-slate-400">
                                        Available to borrow
                                      </p>
                                      <p
                                        className={`mt-0.5 font-black ${
                                          remainingAvailable > 0
                                            ? "text-violet-700"
                                            : "text-rose-600"
                                        }`}
                                      >
                                        {formatPeso(remainingAvailable)}
                                      </p>
                                    </div>
                                  </div>
                                )}
                              <label className="text-[10px] font-bold text-slate-600">
                                Principal amount
                                <div className="relative mt-1">
                                  <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-xs font-bold text-slate-500">
                                    ₱
                                  </span>
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    autoComplete="off"
                                    className={withFieldError(
                                      `sourceAmount-${index}`,
                                      "w-full rounded-lg border border-slate-300 bg-white py-2 pl-7 pr-2 text-right text-xs text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-[#4A0E17] focus:ring-2 focus:ring-[#4A0E17]/10",
                                    )}
                                    value={source.amount || ""}
                                    onChange={(event) =>
                                      updateBorrowedRow(
                                        index,
                                        "amount",
                                        formatAmountInput(event.target.value),
                                      )
                                    }
                                    onFocus={(event) => event.target.select()}
                                    onBlur={(event) =>
                                      updateBorrowedRow(
                                        index,
                                        "amount",
                                        formatAmountValue(event.target.value),
                                      )
                                    }
                                    placeholder="0.00"
                                  />
                                </div>
                                {lenderFee && (
                                  <p
                                    className={`mt-1 text-[10px] font-semibold ${
                                      exceedsAvailable
                                        ? "text-rose-600"
                                        : "text-violet-600"
                                    }`}
                                  >
                                    {exceedsAvailable
                                      ? `Warning: exceeds available balance of ${formatPeso(
                                          remainingAvailable,
                                        )}.`
                                      : `Available to borrow: ${formatPeso(
                                          remainingAvailable,
                                        )}.`}
                                  </p>
                                )}
                              </label>
                              <label className="text-[10px] font-bold text-slate-600">
                                Repayment due date
                                <input
                                  type="date"
                                  className={withFieldError(
                                    `sourceDueDate-${index}`,
                                  )}
                                  value={source.repaymentDueDate || ""}
                                  onChange={(event) =>
                                    updateBorrowedRow(
                                      index,
                                      "repaymentDueDate",
                                      event.target.value,
                                    )
                                  }
                                />
                              </label>
                              {source.borrowedFromType === "External" && (
                                <>
                                  <label className="text-[10px] font-bold text-slate-600">
                                    Contact person{" "}
                                    <span className="font-normal text-slate-400">
                                      (optional)
                                    </span>
                                    <input
                                      className={inputClass}
                                      value={source.borrowedFromContact || ""}
                                      onChange={(event) =>
                                        updateBorrowedRow(
                                          index,
                                          "borrowedFromContact",
                                          event.target.value,
                                        )
                                      }
                                      placeholder="Contact person"
                                      maxLength={150}
                                    />
                                  </label>
                                  <label className="text-[10px] font-bold text-slate-600">
                                    Reference number{" "}
                                    <span className="font-normal text-slate-400">
                                      (optional)
                                    </span>
                                    <input
                                      className={inputClass}
                                      value={source.borrowedFromReference || ""}
                                      onChange={(event) =>
                                        updateBorrowedRow(
                                          index,
                                          "borrowedFromReference",
                                          event.target.value,
                                        )
                                      }
                                      placeholder="Reference number"
                                      maxLength={150}
                                    />
                                  </label>
                                </>
                              )}
                              <label className="text-[10px] font-bold text-slate-600 sm:col-span-2">
                                Notes{" "}
                                <span className="font-normal text-slate-400">
                                  (optional)
                                </span>
                                <input
                                  className={inputClass}
                                  value={source.borrowingNotes || ""}
                                  onChange={(event) =>
                                    updateBorrowedRow(
                                      index,
                                      "borrowingNotes",
                                      event.target.value,
                                    )
                                  }
                                  placeholder="Terms or remarks"
                                  maxLength={500}
                                />
                              </label>
                            </div>
                            <p className="text-[10px] font-semibold text-violet-700">
                              Recorded as a liability on adoption. Not counted
                              as income.
                            </p>
                          </div>
                        );
                      }
                      if (
                        source.rowId &&
                        collapsedSourceRowIds.has(source.rowId)
                      ) {
                        return (
                          <div
                            key={index}
                            className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2"
                          >
                            <div className="flex items-center justify-between gap-3">
                              <div className="min-w-0">
                                <p className="truncate text-xs font-black text-slate-800">
                                  {source.name}
                                </p>
                                <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] font-semibold text-slate-500">
                                  {formatPeso(source.amount)}
                                  <span
                                    className={`rounded-md border px-1.5 py-0.5 text-[9px] font-bold ${getFundSourceBasisClass(
                                      source.basis,
                                    )}`}
                                  >
                                    {source.basis || "Manual"}
                                  </span>
                                </p>
                              </div>
                              <div className="flex shrink-0 items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => expandSourceRow(source.rowId)}
                                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[10px] font-black text-[#4A0E17] hover:bg-slate-100"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => removeSourceRow(index)}
                                  aria-label={`Remove source of funds ${index + 1}`}
                                  className="rounded-lg border border-rose-200 bg-white px-2 py-1.5 text-[10px] font-bold text-rose-600 hover:bg-rose-50"
                                >
                                  ✕
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      }

                      return (
                        <div key={index} className="space-y-1.5">
                          <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
                        <div className="relative flex-1">
                          <input
                            className={withFieldError(
                              `sourceName-${index}`,
                              "mt-1 w-full rounded-lg border border-slate-300 bg-white py-2 pl-3 pr-9 text-xs text-slate-800 outline-none transition placeholder:text-slate-400 placeholder:opacity-60 focus:border-[#4A0E17] focus:ring-2 focus:ring-[#4A0E17]/10",
                            )}
                            value={source.name}
                            onChange={(event) => {
                              updateSourceRow(
                                index,
                                "name",
                                event.target.value,
                              );
                              if (suppressSourceSuggestIndex !== index) {
                                setOpenSourceIndex(index);
                              }
                            }}
                            onFocus={() => {
                              if (suppressSourceSuggestIndex !== index) {
                                setOpenSourceIndex(index);
                              }
                            }}
                            onBlur={() => {
                              if (suppressSourceSuggestIndex === index) {
                                setSuppressSourceSuggestIndex(-1);
                              }
                            }}
                            onKeyDown={(event) => {
                              if (event.key === "Escape") {
                                setOpenSourceIndex(-1);
                              }
                            }}
                            autoComplete="off"
                            maxLength={200}
                            placeholder="Select or type a source"
                            aria-label={`Source of funds ${index + 1}`}
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setOpenSourceIndex(
                                openSourceIndex === index ? -1 : index,
                              )
                            }
                            aria-label={`Show source suggestions for source of funds ${index + 1}`}
                            className="absolute bottom-0 right-1 top-1 flex items-center px-2 text-slate-400 transition hover:text-[#4A0E17]"
                          >
                            <ChevronDown className="h-4 w-4" />
                          </button>
                          {openSourceIndex === index &&
                            (() => {
                              const suggestions = buildSourceSuggestions(
                                source.name,
                              );
                              if (suggestions.length === 0) return null;
                              const commonSuggestions = suggestions.filter(
                                (item) => item.kind === "common",
                              );
                              const otherSuggestions = suggestions.filter(
                                (item) => item.kind === "other",
                              );
                              return (
                                <div
                                  onMouseDown={(event) => {
                                    event.preventDefault();
                                    event.stopPropagation();
                                  }}
                                  className="absolute left-0 right-0 top-full z-30 mt-1 max-h-64 overflow-y-auto rounded-xl border border-slate-200 bg-white py-1.5 shadow-2xl ring-1 ring-slate-900/5"
                                >
                                  {commonSuggestions.length > 0 && (
                                    <p className="px-3 pb-1 pt-2 text-[9px] font-black uppercase tracking-[0.12em] text-slate-400">
                                      Common sources
                                    </p>
                                  )}
                                  {commonSuggestions.map((item) => (
                                    <button
                                      key={item.key}
                                      type="button"
                                      onClick={() =>
                                        chooseSourceSuggestion(index, item)
                                      }
                                      className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-xs hover:bg-slate-50"
                                    >
                                      <span className="font-semibold text-slate-700">
                                        {item.name}
                                      </span>
                                      <span className="text-[10px] font-semibold text-slate-400">
                                        Add source
                                      </span>
                                    </button>
                                  ))}
                                  {otherSuggestions.length > 0 && (
                                    <>
                                      {commonSuggestions.length > 0 && (
                                        <div className="mx-3 my-1 border-t border-slate-100" />
                                      )}
                                      {otherSuggestions.map((item) => (
                                        <button
                                          key={item.key}
                                          type="button"
                                          onClick={() =>
                                            chooseSourceSuggestion(index, item)
                                          }
                                          className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-xs hover:bg-slate-50"
                                        >
                                          <span className="font-semibold text-slate-700">
                                            {item.name}
                                          </span>
                                          <span className="text-[10px] font-semibold text-slate-400">
                                            Type a custom source
                                          </span>
                                        </button>
                                      ))}
                                    </>
                                  )}
                                </div>
                              );
                            })()}
                        </div>
                        <div className="flex items-start justify-end gap-2 sm:justify-start">
                        <div className="relative mt-1 w-36 shrink-0">
                          <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-xs font-bold text-slate-500">
                            ₱
                          </span>
                          <input
                            type="text"
                            inputMode="decimal"
                            autoComplete="off"
                            className={withFieldError(
                              `sourceAmount-${index}`,
                              "w-full rounded-lg border border-slate-300 bg-white py-2 pl-7 pr-2 text-right text-xs text-slate-800 outline-none transition placeholder:text-slate-400 placeholder:opacity-60 focus:border-[#4A0E17] focus:ring-2 focus:ring-[#4A0E17]/10",
                            )}
                            value={source.amount}
                            onChange={(event) =>
                              updateRowAmount(index, event.target.value)
                            }
                            onFocus={(event) => event.target.select()}
                            onBlur={(event) =>
                              updateSourceRow(
                                index,
                                "amount",
                                formatAmountValue(event.target.value),
                              )
                            }
                            placeholder="0.00"
                            aria-label={`Amount for source of funds ${index + 1}`}
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => collapseSourceRow(index)}
                          className="mt-1 shrink-0 rounded-lg border border-slate-300 bg-white px-2 py-2 text-[10px] font-black text-[#4A0E17] hover:bg-slate-50"
                        >
                          Done
                        </button>
                        <button
                          type="button"
                          onClick={() => removeSourceRow(index)}
                          aria-label={`Remove source of funds ${index + 1}`}
                          className="mt-1 shrink-0 rounded-lg border border-rose-200 px-2.5 py-2 text-xs font-bold text-rose-600 hover:bg-rose-50"
                        >
                          ✕
                        </button>
                        </div>
                          </div>
                          {String(source.name || "").trim() && (
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`rounded-md border px-1.5 py-0.5 text-[9px] font-bold ${getFundSourceBasisClass(
                                  source.basis,
                                )}`}
                              >
                                {source.basis || "Manual"}
                              </span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  {proposal.proposalType !== "collection" && (
                    <>
                  <div className="mt-2 flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={addSourceRow}
                      className="text-[10px] font-bold text-[#4A0E17] hover:underline"
                    >
                      + Add another source
                    </button>
                    <button
                      type="button"
                      onClick={addBorrowedSourceRow}
                      className="text-[10px] font-bold text-violet-700 hover:underline"
                    >
                      + Add borrowed funds
                    </button>
                  </div>
                  {linkedFee && (
                    <span className="mt-2 block text-[10px] font-normal text-slate-500">
                      From {linkedFee.title}:{" "}
                      <span className="font-bold text-slate-700">
                        {formatPeso(linkedFeeCollected)} collected
                      </span>{" "}
                      of{" "}
                      {linkedFeeTotal != null
                        ? `${formatPeso(linkedFeeTotal)} expected`
                        : "no expected amount set"}
                      {Number(linkedFee.targetMemberCount) > 0 &&
                        Number(linkedFee.amount) > 0 &&
                        ` (${linkedFee.targetMemberCount} members × ${formatPeso(linkedFee.amount)})`}
                      .{" "}
                      <button
                        type="button"
                        onClick={() => applyFeeAmount(linkedFeeCollected, "Collected")}
                        className="font-bold text-[#4A0E17] hover:underline"
                      >
                        Use collected amount
                      </button>
                      {linkedFeeTotal != null && (
                        <>
                          {" or "}
                          <button
                            type="button"
                            onClick={() => applyFeeAmount(linkedFeeTotal, "Expected")}
                            className="font-bold text-[#4A0E17] hover:underline"
                          >
                            use expected amount
                          </button>
                        </>
                      )}
                    </span>
                  )}
                    </>
                  )}
                </div>
                <div className="rounded-xl border border-[#4A0E17]/15 border-l-4 border-l-[#D4AF37] bg-[#4A0E17]/5 p-4 md:col-span-2">
                  <p className="text-[10px] font-black uppercase tracking-[0.15em] text-[#7A610D]">
                    {proposal.proposalType === "collection"
                      ? "Expected Collection"
                      : "Total Budget Allocation"}
                  </p>
                  <p className="mt-1 text-xs font-bold text-[#4A0E17]">
                    {formatPeso(proposalTotal)}
                  </p>
                  <p className="mt-1 text-[10px] font-semibold text-slate-500">
                    Auto-computed from {totalSourceCount} source
                    {totalSourceCount === 1 ? "" : "s"}.
                  </p>
                </div>
                <label className={labelClass}>
                  Project Lead Person <span className="text-rose-600">*</span>
                  <input
                    className={withFieldError("projectLeadPerson")}
                    name="projectLeadPerson"
                    value={proposal.projectLeadPerson}
                    onChange={handleLeadPersonChange}
                    placeholder="Juan Dela Cruz"
                    required
                  />
                </label>
                <label className={labelClass}>
                  Project Lead Contact <span className="text-rose-600">*</span>
                  <input
                    className={withFieldError("projectLeadContact")}
                    name="projectLeadContact"
                    value={proposal.projectLeadContact}
                    onChange={handleLeadContactChange}
                    placeholder="Phone number or email address"
                    required
                  />
                </label>
              </div>
            </section>

            <section>
              <h3 className="border-b border-slate-200 pb-2 text-xs font-extrabold uppercase text-[#4A0E17]">
                Supporting Documents
              </h3>
              <div className="mt-4 grid grid-cols-1 gap-5 md:grid-cols-2">
                <div>
                  <label className={labelClass}>
                    Resolution Attachments{" "}
                    <span className="font-normal text-slate-400">
                      (Optional)
                    </span>
                    <input
                      type="file"
                      multiple
                      accept=".pdf,.docx,.xlsx,.png,.jpg,.jpeg"
                      onChange={(event) => handleFiles(event, "resolution")}
                      className={`${inputClass} file:mr-3 file:rounded-md file:border-0 file:bg-[#4A0E17] file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-white`}
                    />
                  </label>
                  {renderFileList(
                    retainedResolutionFiles,
                    newResolutionFiles,
                    setRetainedResolutionFiles,
                    setNewResolutionFiles,
                  )}
                </div>
                <div>
                  <label className={labelClass}>
                    Proposal Attachments{" "}
                    <span className="font-normal text-slate-400">
                      (Optional)
                    </span>
                    <input
                      type="file"
                      multiple
                      accept=".pdf,.docx,.xlsx,.png,.jpg,.jpeg"
                      onChange={(event) => handleFiles(event, "proposal")}
                      className={`${inputClass} file:mr-3 file:rounded-md file:border-0 file:bg-[#4A0E17] file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-white`}
                    />
                  </label>
                  {renderFileList(
                    retainedProposalFiles,
                    newProposalFiles,
                    setRetainedProposalFiles,
                    setNewProposalFiles,
                  )}
                </div>
              </div>
              <p className="mt-1.5 text-[10px] text-slate-500">
                PDF, DOCX, XLSX, PNG, JPG, or JPEG. Up to 5 files per group, 10
                MB each. Both attachment groups are optional.
              </p>
            </section>
          </div>

          <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 bg-slate-50 px-6 py-4">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="rounded-lg border border-[#4A0E17]/30 bg-white px-4 py-2 text-xs font-bold text-[#4A0E17] hover:bg-[#4A0E17]/5 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="rounded-lg bg-[#4A0E17] px-5 py-2 text-xs font-extrabold text-white hover:bg-[#601520] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSaving
                ? "Saving..."
                : isEditing
                  ? "Save Changes"
                  : "Create Resolution"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
