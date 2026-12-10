import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import API from "../api/axios";
import { useRealtimeRefresh } from "../util/useRealtimeRefresh";
import { confirmDialog } from "../component/confirmModal";
import { REJECTION_REASONS } from "../util/resolutionStatus";
import ResolutionReview from "../component/organization-main/resolutionReview";
import DueDateNotice from "../component/organization-main/dueDateNotice";
import { SignatoryStatusText } from "../component/organization-main/signatoryStatusText";
import {
  ActivityPlanIcon,
  AnnualReportIcon,
} from "../component/organization-main/organizationDocumentIcons";
import OrganizationDocumentWorkspace from "../component/organization-main/organizationDocumentWorkspace";
import OrganizationMembers from "../component/organization-main/organizationMembers";
import MeetingList from "../component/organization-main/meetingList";
import StudentVerificationReview from "../component/organization-main/studentVerificationReview";
import LogoutButton from "../component/logoutButton";
import NavCountBadge from "../component/navCountBadge";
import MobileTabBar from "../component/mobileTabBar";
import { formatAcademicPeriod } from "../util/academicPeriod";
import { useActiveAcademicPeriod } from "../util/useActiveAcademicPeriod";
import { useUnreadMeetings } from "../util/useUnreadMeetings";
import { useNotificationBadges } from "../util/useNotificationBadges";

const TAB_BADGE_KEYS = {
  resolutions: "resolutions",
  dues: "dues",
  "annual-report": "annualReport",
  "activity-plan": "activityPlan",
};

const formatDueDate = (dateString) => {
  if (!dateString) return "N/A";

  // Take only the YYYY-MM-DD part to prevent timezone offset shifts
  const cleanDateStr = String(dateString).split("T")[0];
  const [year, month, day] = cleanDateStr.split("-");

  if (!year || !month || !day) return String(dateString);

  const dateObj = new Date(Number(year), Number(month) - 1, Number(day));

  return dateObj.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
};

const DashboardIcon = ({ className = "w-4 h-4" }) => (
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
      d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zm10 0a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zm10 0a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z"
    />
  </svg>
);

const UserPlusIcon = ({ className = "w-4 h-4" }) => (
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
      d="M18 9v3m0 0v3m0-3h3m-3 0h-3m-2-5a4 4 0 11-8 0 4 4 0 018 0zM3 20a6 6 0 0112 0v1H3v-1z"
    />
  </svg>
);

const FileCheckIcon = ({ className = "w-4 h-4" }) => (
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
      d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
    />
  </svg>
);

const MeetingIcon = ({ className = "w-4 h-4" }) => (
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
      d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z"
    />
  </svg>
);

const ShieldIcon = ({ className = "w-5 h-5" }) => (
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
      d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622z"
    />
  </svg>
);

export default function AdviserDashboard({ portalRole = "adviser" }) {
  const navigate = useNavigate();
  const isDean = portalRole === "dean";
  const pendingStatus = isDean
    ? "Pending Dean Review"
    : "Pending Adviser Review";
  const portalTitle = isDean
    ? "Department Dean Portal"
    : "Faculty Adviser Portal";
  const reviewerLabel = isDean ? "Dean" : "Adviser";
  const [activeTab, setActiveTab] = useState("overview");
  // "Manage Organization" shows the officer roster by default; advisers can
  // switch to the full member directory to unlock a student's academic details.
  const [rosterView, setRosterView] = useState("officers");
  const [user, setUser] = useState(null);
  const [resolutions, setResolutions] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [resolutionActionId, setResolutionActionId] = useState("");
  const [notice, setNotice] = useState("");
  // Dues collections awaiting adviser approval (president initiates).
  const [feeDrives, setFeeDrives] = useState([]);
  const [isLoadingFees, setIsLoadingFees] = useState(false);
  const [feeActionId, setFeeActionId] = useState("");
  const [expandedFeeIds, setExpandedFeeIds] = useState({});
  // Sub-tabs inside Dues Approval: only pending items need a decision, while
  // All and Rejected let the adviser review what was already acted on.
  const [feeView, setFeeView] = useState("pending");
  // Expense disbursements awaiting adviser approval. Only non-dean advisers
  // can review expenses, so dean portals keep this list empty.
  const [expenses, setExpenses] = useState([]);
  const [isLoadingExpenses, setIsLoadingExpenses] = useState(false);
  const [expenseActionId, setExpenseActionId] = useState("");
  const [expenseView, setExpenseView] = useState("pending");

  const toggleFeeDetails = (feeId) =>
    setExpandedFeeIds((current) => ({
      ...current,
      [feeId]: !current[feeId],
    }));
  // New-meeting notification badge; clears when the meeting is opened.
  const { unreadCount: unreadMeetingCount, markAllViewed } =
    useUnreadMeetings();
  const { counts: notificationCounts, markSeen: markNotificationsSeen } =
    useNotificationBadges();

  const selectTab = (tab) => {
    setActiveTab(tab);
    if (tab === "meetings") markAllViewed();
    const badgeKey = TAB_BADGE_KEYS[tab];
    if (badgeKey) markNotificationsSeen(badgeKey);
  };

  useEffect(() => {
    let mounted = true;
    Promise.all([
      API.get("/auth/me"),
      API.get("/resolutions"),
      API.get("/fees", { params: { includeArchived: "true" } }).catch(() => ({
        data: [],
      })),
      !isDean
        ? API.get("/transactions").catch(() => ({ data: [] }))
        : Promise.resolve({ data: [] }),
    ])
      .then(
        ([
          currentUser,
          resolutionResponse,
          feesResponse,
          expensesResponse,
        ]) => {
          if (!mounted) return;
          if (currentUser?.role !== portalRole) {
            navigate("/", { replace: true });
            return;
          }
          setUser(currentUser);
          // The backend already scopes resolutions to this reviewer's stage.
          setResolutions(
            Array.isArray(resolutionResponse.data)
              ? resolutionResponse.data
              : [],
          );
          const feeData = feesResponse.data || feesResponse || [];
          setFeeDrives(Array.isArray(feeData) ? feeData : []);
          const expenseData =
            expensesResponse?.data || expensesResponse || [];
          setExpenses(Array.isArray(expenseData) ? expenseData : []);
        },
      )
      .catch((error) => {
        if (mounted)
          setNotice(error.message || "Unable to load the dashboard.");
      })
      .finally(() => {
        if (mounted) {
          setIsLoading(false);
          setIsLoadingFees(false);
        }
      });
    return () => {
      mounted = false;
    };
  }, [isDean, navigate, pendingStatus, portalRole]);

  // A decision made in another tab/session leaves a stale copy in state, so
  // quietly reload the fee list on focus and while the Dues tab is open.
  const refreshFeeDrives = useCallback(async () => {
    try {
      const response = await API.get("/fees", {
        params: { includeArchived: "true", _: Date.now() },
      });
      const feeData = response.data || response || [];
      setFeeDrives(Array.isArray(feeData) ? feeData : []);
    } catch {
      // Keep the current list if a background refresh fails.
    }
  }, []);

  const refreshExpenses = useCallback(async () => {
    if (isDean) return;
    setIsLoadingExpenses(true);
    try {
      const response = await API.get("/transactions", {
        params: { _: Date.now() },
      });
      const expenseData = response.data || response || [];
      setExpenses(Array.isArray(expenseData) ? expenseData : []);
    } catch {
      // Keep the current list if a background refresh fails.
    } finally {
      setIsLoadingExpenses(false);
    }
  }, [isDean]);

  const refreshResolutions = useCallback(async () => {
    try {
      const response = await API.get("/resolutions");
      setResolutions(Array.isArray(response.data) ? response.data : []);
    } catch {
      // Keep the current list if a background refresh fails.
    }
  }, []);

  useRealtimeRefresh(
    ["resolutions", "fees", "meetings", "transactions"],
    () => {
      refreshResolutions();
      refreshFeeDrives();
      refreshExpenses();
    },
    { organizationId: user?.organization?._id || user?.organization },
  );

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") {
        refreshFeeDrives();
        refreshExpenses();
      }
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [refreshFeeDrives, refreshExpenses]);

  useEffect(() => {
    if (activeTab !== "dues") return undefined;
    const interval = window.setInterval(refreshFeeDrives, 15_000);
    return () => window.clearInterval(interval);
  }, [activeTab, refreshFeeDrives]);

  useEffect(() => {
    if (activeTab !== "expenses") return undefined;
    const interval = window.setInterval(refreshExpenses, 15_000);
    return () => window.clearInterval(interval);
  }, [activeTab, refreshExpenses]);

  const handleFeeReview = async (fee, decision) => {
    const pendingChange =
      fee.approvalStatus === "approved" || !fee.pendingDueDateChange?.dueDate
        ? null
        : fee.pendingDueDateChange;
    const isDueDateChange = Boolean(pendingChange);
    const feeLabel = fee.title || "this dues collection";
    let remarks = "";
    if (decision === "Rejected") {
      const input = await confirmDialog({
        title: "Reject dues collection?",
        message: isDueDateChange
          ? `Provide a reason for rejecting the due date change for "${feeLabel}".`
          : `Provide a reason for rejecting "${feeLabel}".`,
        confirmLabel: "Reject",
        tone: "danger",
        prompt: {
          label: "Reason",
          placeholder: "Add details for the organization",
          presets: REJECTION_REASONS,
          required: true,
          requiredMessage: "A rejection reason is required.",
        },
      });
      if (input === null) return;
      remarks = input.trim();
      if (!remarks) {
        setNotice("A rejection reason is required.");
        return;
      }
    } else {
      const confirmed = await confirmDialog({
        title: isDueDateChange
          ? "Approve new due date?"
          : "Approve dues collection?",
        message: isDueDateChange
          ? `Approve the new due date (${formatDueDate(pendingChange.dueDate)}) for "${feeLabel}"? The current due date (${formatDueDate(fee.dueDate)}) stays until you approve.`
          : `Approve "${feeLabel}" for ₱${Number(fee.amount || 0).toFixed(2)}? Students will be able to pay once finalized.`,
        confirmLabel: "Approve",
        tone: "info",
      });
      if (!confirmed) return;
    }
    setFeeActionId(fee._id);
    setNotice("");
    try {
      const response = await API.patch(`/fees/${fee._id}/review`, {
        decision,
        remarks,
      });
      const updated = response.data || response;
      setFeeDrives((current) =>
        current.map((item) => (item._id === fee._id ? updated : item)),
      );
      setNotice(response.message || `Dues collection ${decision.toLowerCase()}.`);
    } catch (error) {
      setNotice(error.message || "Unable to save the dues decision.");
    } finally {
      setFeeActionId("");
    }
  };

  const handleExpenseReview = async (expense, decision) => {
    let remarks = "";
    if (decision === "reject") {
      const input = await confirmDialog({
        title: "Reject expense?",
        message: `Provide a reason for rejecting “${expense.title}”.`,
        confirmLabel: "Reject",
        tone: "danger",
        prompt: {
          label: "Reason",
          placeholder: "Add details for the organization",
          presets: REJECTION_REASONS,
          required: true,
          requiredMessage: "A rejection reason is required.",
        },
      });
      if (input === null) return;
      remarks = input.trim();
      if (!remarks) {
        setNotice("A rejection reason is required.");
        return;
      }
    } else {
      const confirmed = await confirmDialog({
        title: "Approve expense?",
        message: `Approve “${expense.title}” for ₱${Number(expense.amount || 0).toLocaleString("en-PH", { minimumFractionDigits: 2 })}? This deducts it from the treasury balance.`,
        confirmLabel: "Approve",
        tone: "warning",
      });
      if (!confirmed) return;
    }

    setExpenseActionId(expense._id);
    setNotice("");
    try {
      const response = await API.patch(
        `/transactions/${expense._id}/review`,
        { decision, remarks },
      );
      const updated = response.data || response;
      setExpenses((current) =>
        current.map((item) => (item._id === expense._id ? updated : item)),
      );
      setNotice(response.message || "Expense decision saved.");
    } catch (error) {
      setNotice(error.message || "Unable to save the expense decision.");
    } finally {
      setExpenseActionId("");
    }
  };

  const handleResolutionReview = async (resolution, review) => {
    setResolutionActionId(resolution._id);
    setNotice("");
    try {
      const response = await API.patch(
        `/resolutions/${resolution._id}/review`,
        review,
      );
      setResolutions((current) =>
        current.map((item) =>
          item._id === resolution._id ? response.data : item,
        ),
      );
      setNotice(response.message || "Resolution decision saved.");
      return true;
    } catch (error) {
      setNotice(error.message || "Unable to save the resolution decision.");
      return false;
    } finally {
      setResolutionActionId("");
    }
  };

  const organization =
    typeof user?.organization === "object" ? user.organization : null;
  const activePeriod = useActiveAcademicPeriod(organization);

  if (!user) return null;

  const orgName = organization?.name || "Student Organization";
  const pendingResolutionCount = resolutions.filter(
    (resolution) => resolution.status === pendingStatus,
  ).length;
  const forwardedResolutionStatuses = isDean
    ? ["Pending Director Review", "Pending OVPSAS Approval", "Adopted"]
    : ["Pending Dean Review", "Pending Director Review", "Pending OVPSAS Approval", "Adopted"];
  const forwardedResolutionCount = resolutions.filter((resolution) =>
    forwardedResolutionStatuses.includes(resolution.status),
  ).length;

  const pendingFeeCount = feeDrives.filter(
    (fee) => fee.approvalStatus === "pending_adviser" && !fee.treasurerArchived,
  ).length;
  const rejectedFeeCount = feeDrives.filter(
    (fee) => fee.approvalStatus === "rejected" && !fee.treasurerArchived,
  ).length;
  const archivedFeeCount = feeDrives.filter(
    (fee) => fee.treasurerArchived,
  ).length;
  const visibleFeeDrives = feeDrives.filter((fee) => {
    if (feeView === "pending") {
      return fee.approvalStatus === "pending_adviser" && !fee.treasurerArchived;
    }
    if (feeView === "rejected") {
      return fee.approvalStatus === "rejected" && !fee.treasurerArchived;
    }
    if (feeView === "archived") return fee.treasurerArchived;
    return true;
  });

  const pendingExpenseCount = expenses.filter(
    (expense) => expense.status === "Pending",
  ).length;
  const reviewedExpenseCount = expenses.filter(
    (expense) => expense.status && expense.status !== "Pending",
  ).length;
  const visibleExpenses = expenses.filter((expense) => {
    if (expenseView === "pending") return expense.status === "Pending";
    if (expenseView === "reviewed") return expense.status !== "Pending";
    return true;
  });

  const navItems = [
    { id: "overview", label: "Overview", icon: <DashboardIcon /> },
    {
      id: "resolutions",
      label: "Resolution Review",
      shortLabel: "Resolutions",
      icon: <FileCheckIcon />,
      count: notificationCounts.resolutions,
    },
    ...(!isDean
      ? [
          {
            id: "officers",
            label: "Manage Organization",
            shortLabel: "Organization",
            icon: <UserPlusIcon />,
          },
          {
            id: "verifications",
            label: "Student Verification",
            shortLabel: "Verify",
            icon: <FileCheckIcon />,
          },
          {
            id: "dues",
            label: "Dues Approval",
            shortLabel: "Dues",
            icon: <FileCheckIcon />,
            count: notificationCounts.dues,
          },
          {
            id: "expenses",
            label: "Expense Approval",
            shortLabel: "Expenses",
            icon: <FileCheckIcon />,
            count: pendingExpenseCount,
          },
          {
            id: "meetings",
            label: "Meetings",
            icon: <MeetingIcon />,
            count: unreadMeetingCount > 0 ? unreadMeetingCount : undefined,
          },
          {
            id: "annual-report",
            label: "Accomplishment Report",
            count: notificationCounts.annualReport,
            shortLabel: "Accomp. Report",
            icon: <AnnualReportIcon />,
          },
        ]
      : []),
    {
      id: "activity-plan",
      label: "Organization Plan",
      count: notificationCounts.activityPlan,
      shortLabel: "Org Plan",
      icon: <ActivityPlanIcon />,
    },
  ];

  return (
    <div className="min-h-screen bg-[#FAFAFC] text-slate-800 font-sans flex">
      <aside className="w-64 h-screen sticky top-0 self-start bg-[#4A0E17] border-r border-[#36080E] flex-col justify-between hidden md:flex shrink-0 p-6 text-white shadow-2xl overflow-y-auto">
        <div className="space-y-8">
          <div className="flex items-center gap-3 pb-5 border-b border-[#601520]">
            <div className="p-1.5 bg-[#D4AF37]/10 rounded-xl border border-[#D4AF37]/30 flex items-center justify-center">
              <img
                src="/logo.png"
                alt="MarSU Logo"
                className="h-8 w-8 object-contain"
              />
            </div>
            <div>
              <span className="text-xs font-black tracking-widest text-[#D4AF37] uppercase block">
                SOMIS
              </span>
              <span className="text-[10px] font-medium text-rose-200/70 tracking-wider block">
                {portalTitle}
              </span>
            </div>
          </div>
          <nav className="space-y-1.5 text-xs font-medium">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => selectTab(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-3 rounded-xl transition-all text-left cursor-pointer ${
                  activeTab === item.id
                    ? "bg-[#601520] text-[#D4AF37] font-semibold border-l-4 border-[#D4AF37] shadow-md"
                    : "text-rose-100/80 hover:bg-[#58111A] hover:text-white"
                }`}
              >
                <span
                  className={
                    activeTab === item.id
                      ? "text-[#D4AF37]"
                      : "text-rose-200/60"
                  }
                >
                  {item.icon}
                </span>
                <span className="flex flex-1 items-center gap-2">
                  {item.label}
                  {item.count !== undefined && (
                    <NavCountBadge count={item.count} />
                  )}
                </span>
              </button>
            ))}
          </nav>
        </div>
        <div className="pt-6 border-t border-[#601520] space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-[#D4AF37]/20 border border-[#D4AF37]/40 flex items-center justify-center text-[#D4AF37] font-bold text-xs shrink-0">
              {(user.name || "A").charAt(0)}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-rose-100 truncate">
                {user.name}
              </p>
              <p className="text-[10px] text-rose-300/70 truncate">
                {user.email}
              </p>
            </div>
          </div>
          <LogoutButton variant="button" showConfirmModal={true} />
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-white/90 backdrop-blur-md border-b border-slate-200/80 px-4 sm:px-8 py-3 sticky top-0 z-10 shadow-sm">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="hidden sm:flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#4A0E17] text-[#D4AF37] shadow-sm">
                <ShieldIcon />
              </div>
              <div className="min-w-0">
                <p className="text-[10px] font-black uppercase tracking-[0.18em] text-[#7A610D]">
                  {portalTitle}
                </p>
                <h1 className="truncate text-base sm:text-lg font-extrabold text-[#4A0E17]">
                  Welcome back, {user.name}
                </h1>
                <p className="hidden sm:block truncate text-[11px] text-slate-500">
                  {orgName} <span className="mx-1 text-slate-300">•</span>{" "}
                  Proposal validation workspace
                </p>
              </div>
            </div>
            <span className="hidden sm:inline-flex shrink-0 px-3 py-1.5 rounded-full bg-[#D4AF37]/15 border border-[#D4AF37]/40 text-[#7A610D] text-[11px] font-bold tracking-tight">
              {formatAcademicPeriod(activePeriod)}
            </span>
          </div>
        </header>

        <MobileTabBar
          activeItem={activeTab}
          onChange={selectTab}
          items={navItems}
          label={`${reviewerLabel} portal navigation`}
        />

        <main className="p-4 pb-24 sm:p-6 sm:pb-24 md:p-8 md:pb-8 max-w-6xl w-full mx-auto space-y-6">
          {notice && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-xs font-semibold text-amber-800">
              {notice}
            </div>
          )}

          {activeTab === "overview" && (
            <div className="space-y-6">
              <div>
                <h2 className="text-lg font-extrabold text-[#4A0E17]">
                  {reviewerLabel} Overview
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  Monitor resolutions forwarded for your validation and
                  approval.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="p-5 border border-slate-200/80 rounded-2xl bg-white shadow-xs space-y-1.5">
                  <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                    Awaiting Review
                  </p>
                  <p className="text-xl font-bold text-[#8B6E10]">
                    {pendingResolutionCount} Resolutions
                  </p>
                </div>
                <div className="p-5 border border-slate-200/80 rounded-2xl bg-white shadow-xs space-y-1.5">
                  <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                    {isDean ? "Forwarded to Director" : "Approved and Forwarded"}
                  </p>
                  <p className="text-xl font-bold text-emerald-700">
                    {forwardedResolutionCount} Resolutions
                  </p>
                </div>
                <div className="p-5 border border-slate-200/80 rounded-2xl bg-white shadow-xs space-y-1.5">
                  <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                    Signatory Status
                  </p>
                  <SignatoryStatusText
                    currentStage={isDean ? "dean" : "adviser"}
                  />
                </div>
              </div>
              <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
                <div className="flex items-start gap-4">
                  <div className="rounded-xl bg-[#4A0E17]/10 p-3 text-[#4A0E17]">
                    <ShieldIcon />
                  </div>
                  <div>
                    <h3 className="text-sm font-extrabold text-[#4A0E17]">
                      {reviewerLabel} Approval Responsibility
                    </h3>
                    <p className="mt-1 text-xs leading-5 text-slate-600">
                      Only resolutions that completed the required earlier
                      reviews appear in your queue. Your approval records an
                      e-signature and forwards the resolution to the next
                      reviewer.
                    </p>
                    <button
                      type="button"
                      onClick={() => setActiveTab("resolutions")}
                      className="mt-4 rounded-xl bg-[#4A0E17] px-4 py-2 text-xs font-bold text-white hover:bg-[#601520]"
                    >
                      Open Resolution Review
                    </button>
                  </div>
                </div>
              </section>
            </div>
          )}

          {activeTab === "resolutions" && (
            <ResolutionReview
              resolutions={resolutions}
              isLoading={isLoading}
              actionId={resolutionActionId}
              onReview={handleResolutionReview}
              reviewRole={portalRole}
            />
          )}

          {!isDean && activeTab === "verifications" && (
            <StudentVerificationReview />
          )}

          {!isDean && activeTab === "officers" && (
            <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
              <div
                className="mb-5 flex flex-wrap gap-2"
                role="tablist"
                aria-label="Organization roster views"
              >
                {[
                  { id: "officers", label: "Executive Officers" },
                  { id: "members", label: "Regular Members" },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={rosterView === tab.id}
                    onClick={() => setRosterView(tab.id)}
                    className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                      rosterView === tab.id
                        ? "bg-[#4A0E17] text-white shadow-sm"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <OrganizationMembers
                user={user}
                org={organization}
                view={rosterView}
              />
            </div>
          )}

          {!isDean && activeTab === "expenses" && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
                <div className="flex items-start justify-between gap-3">
                  <h3 className="text-sm font-extrabold text-[#4A0E17]">
                    Expense Approval
                  </h3>
                  <button
                    type="button"
                    onClick={refreshExpenses}
                    className="shrink-0 rounded-lg border border-slate-300 px-3 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
                  >
                    Refresh
                  </button>
                </div>
                <p className="mt-1 text-xs leading-5 text-slate-600">
                  The treasurer records organization disbursements. Your
                  approval posts the expense to the ledger and deducts it from
                  the treasury balance.
                </p>
              </div>

              <div
                className="flex flex-wrap gap-2"
                role="tablist"
                aria-label="Expense approval filters"
              >
                {[
                  {
                    id: "pending",
                    label: "For Approval",
                    count: pendingExpenseCount,
                  },
                  {
                    id: "reviewed",
                    label: "Reviewed",
                    count: reviewedExpenseCount,
                  },
                  { id: "all", label: "All", count: expenses.length },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={expenseView === tab.id}
                    onClick={() => setExpenseView(tab.id)}
                    className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-all cursor-pointer ${
                      expenseView === tab.id
                        ? "bg-[#4A0E17] text-white shadow-sm"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    {tab.label}{" "}
                    <span
                      className={`ml-0.5 ${
                        expenseView === tab.id ? "opacity-80" : "opacity-70"
                      }`}
                    >
                      ({tab.count})
                    </span>
                  </button>
                ))}
              </div>

              {isLoadingExpenses ? (
                <p className="text-xs text-slate-500">Loading expenses...</p>
              ) : visibleExpenses.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-12 text-center">
                  <p className="text-xs font-bold text-slate-700">
                    {expenseView === "pending"
                      ? "No expenses for approval"
                      : expenseView === "reviewed"
                        ? "No reviewed expenses yet"
                        : "No expenses recorded"}
                  </p>
                  <p className="mt-1 text-xs text-slate-400">
                    {expenseView === "pending"
                      ? "Expenses waiting for your decision will appear here."
                      : expenseView === "reviewed"
                        ? "Expenses you approved or rejected will appear here."
                        : "Disbursements recorded by the treasurer will appear here."}
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {visibleExpenses.map((expense) => {
                    const fundingLabel = expense.fundingFee?.title
                      ? `Dues collection: ${expense.fundingFee.title}`
                      : expense.fundingBorrowing?.sourceName
                        ? `Borrowed funds: ${expense.fundingBorrowing.sourceName}`
                        : "Funding source not available";
                    const statusClass =
                      expense.status === "Approved"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                        : expense.status === "Rejected"
                          ? "border-rose-200 bg-rose-50 text-rose-700"
                          : "border-amber-200 bg-amber-50 text-amber-800";
                    return (
                      <div
                        key={expense._id}
                        className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs"
                      >
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="truncate text-sm font-bold text-slate-800">
                                {expense.title}
                              </p>
                              <span
                                className={`rounded-md border px-2 py-0.5 text-[9px] font-black ${statusClass}`}
                              >
                                {expense.status}
                              </span>
                            </div>
                            <p className="mt-1 text-[11px] font-medium text-slate-500">
                              <span className="font-bold text-[#4A0E17]">
                                {expense.category}
                              </span>{" "}
                              • {formatDueDate(expense.date)}
                            </p>
                            <p className="mt-1 text-[11px] font-semibold text-amber-700">
                              {fundingLabel}
                            </p>
                            {expense.reference && (
                              <p className="mt-1 text-[10px] font-medium text-slate-500">
                                OR / Reference: {expense.reference}
                              </p>
                            )}
                            {expense.receiptImageUrl && (
                              <a
                                href={expense.receiptImageUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="mt-2 inline-flex rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[10px] font-bold text-amber-800 hover:bg-amber-100"
                              >
                                View receipt
                              </a>
                            )}
                            {expense.status !== "Pending" &&
                              expense.reviewedAt && (
                                <p className="mt-2 text-[10px] text-slate-500">
                                  Reviewed by{" "}
                                  {expense.reviewedBy?.name || reviewerLabel} •{" "}
                                  {formatDueDate(expense.reviewedAt)}
                                </p>
                              )}
                            {expense.reviewRemarks && (
                              <p className="mt-1 rounded-lg bg-slate-50 px-2.5 py-1.5 text-[10px] text-slate-500">
                                Remarks: {expense.reviewRemarks}
                              </p>
                            )}
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-2">
                            <span className="text-base font-black text-slate-800">
                              ₱
                              {Number(expense.amount || 0).toLocaleString(
                                "en-PH",
                                { minimumFractionDigits: 2 },
                              )}
                            </span>
                            {expense.status === "Pending" && (
                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleExpenseReview(expense, "reject")
                                  }
                                  disabled={expenseActionId === expense._id}
                                  className="rounded-lg border border-rose-300 bg-white px-3 py-2 text-[10px] font-black text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  Reject
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleExpenseReview(expense, "approve")
                                  }
                                  disabled={expenseActionId === expense._id}
                                  className="rounded-lg bg-emerald-700 px-3 py-2 text-[10px] font-black text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  {expenseActionId === expense._id
                                    ? "Saving..."
                                    : "Approve"}
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {!isDean && activeTab === "dues" && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
                <div className="flex items-start justify-between gap-3">
                  <h3 className="text-sm font-extrabold text-[#4A0E17]">
                    Dues Collection Approval
                  </h3>
                  <button
                    type="button"
                    onClick={refreshFeeDrives}
                    className="shrink-0 rounded-lg border border-slate-300 px-3 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
                  >
                    Refresh
                  </button>
                </div>
                <p className="mt-1 text-xs leading-5 text-slate-600">
                  The Organization President initiates dues collections. Your
                  approval finalizes a collection so students can pay. Only
                  collections linked to an adviser-approved adopted resolution
                  can be approved.
                </p>
              </div>
              <div
                className="flex flex-wrap gap-2"
                role="tablist"
                aria-label="Dues approval filters"
              >
                {[
                  {
                    id: "pending",
                    label: "For Approval",
                    count: pendingFeeCount,
                  },
                  { id: "all", label: "All", count: feeDrives.length },
                  {
                    id: "rejected",
                    label: "Rejected",
                    count: rejectedFeeCount,
                  },
                  {
                    id: "archived",
                    label: "Archived",
                    count: archivedFeeCount,
                  },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={feeView === tab.id}
                    onClick={() => setFeeView(tab.id)}
                    className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-all cursor-pointer ${
                      feeView === tab.id
                        ? "bg-[#4A0E17] text-white shadow-sm"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    {tab.label}{" "}
                    <span
                      className={`ml-0.5 ${
                        feeView === tab.id ? "opacity-80" : "opacity-70"
                      }`}
                    >
                      ({tab.count})
                    </span>
                  </button>
                ))}
              </div>
              {isLoadingFees ? (
                <p className="text-xs text-slate-500">
                  Loading dues collections...
                </p>
              ) : visibleFeeDrives.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-12 text-center">
                  <p className="text-xs font-bold text-slate-700">
                    {feeView === "pending"
                      ? "No dues collections for approval"
                      : feeView === "rejected"
                        ? "No rejected dues collections"
                        : feeView === "archived"
                          ? "No archived dues collections"
                          : "No dues collections submitted"}
                  </p>
                  <p className="mt-1 text-xs text-slate-400">
                    {feeView === "pending"
                      ? "Collections waiting for your decision will appear here."
                      : feeView === "rejected"
                        ? "Collections you rejected will appear here."
                        : feeView === "archived"
                          ? "Collections archived by the president will appear here."
                          : "Collections created by the president will appear here."}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 items-start">
                  {visibleFeeDrives.map((fee, idx) => {
                    // Unique per rendered card so one toggle can never open
                    // another card, even if an id is missing.
                    const cardFeeId = fee._id || `dues-${idx}`;
                    // Approved takes precedence over a stale pending request.
                    // Only a stored dueDate is a real pending request.
                    const pendingChange =
                      fee.approvalStatus === "approved" ||
                      !fee.pendingDueDateChange?.dueDate
                        ? null
                        : fee.pendingDueDateChange;
                    return (
                    <div
                      key={cardFeeId}
                      className={`rounded-2xl border p-5 shadow-xs space-y-3 ${
                        fee.treasurerArchived
                          ? "border-slate-200 bg-slate-100/70 opacity-80"
                          : "border-slate-200/80 bg-white"
                      }`}
                    >
                      <div className="flex flex-col gap-2">
                        <h4 className="text-sm font-bold leading-snug text-[#4A0E17]">
                          {fee.title}
                        </h4>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-lg border border-[#D4AF37]/40 bg-[#D4AF37]/20 px-2.5 py-1 text-xs font-black text-[#7A610D]">
                            ₱
                            {Number(fee.amount || 0).toLocaleString("en-PH", {
                              minimumFractionDigits: 2,
                            })}
                          </span>
                          <span
                            className={`rounded-lg border px-2 py-1 text-[10px] font-bold ${
                              fee.approvalStatus === "approved"
                                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                : fee.approvalStatus === "rejected"
                                  ? "border-rose-200 bg-rose-50 text-rose-700"
                                  : "border-amber-200 bg-amber-50 text-amber-800"
                            }`}
                          >
                            {fee.approvalStatus === "approved"
                              ? "Adviser Approved"
                              : pendingChange
                                ? "Due Date Change Pending"
                                : fee.approvalStatus === "rejected"
                                  ? "Adviser Rejected"
                                  : "Pending Adviser Approval"}
                          </span>
                          {fee.treasurerArchived && (
                            <span
                              className={`rounded-lg border px-2 py-1 text-[10px] font-bold ${
                                fee.status === "closed"
                                  ? "border-slate-300 bg-slate-200/70 text-slate-600"
                                  : "border-amber-200 bg-amber-50 text-amber-800"
                              }`}
                            >
                              {fee.status === "closed" ? "Closed" : "Archived"}
                            </span>
                          )}
                          {fee.requiresClearance && (
                            <span className="rounded-lg border border-sky-200 bg-sky-50 px-2 py-1 text-[10px] font-bold text-sky-700">
                              Clearance
                            </span>
                          )}
                        </div>
                        <DueDateNotice fee={fee} />
                      </div>
                      {fee.description && (
                        <p className="text-xs text-slate-600 line-clamp-2">
                          {fee.description}
                        </p>
                      )}
                      {pendingChange && (
                        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-800">
                          <p className="font-black">Requested due date change</p>
                          <p className="mt-1">
                            Current: {formatDueDate(fee.dueDate)} → Requested:{" "}
                            {formatDueDate(pendingChange.dueDate)}
                          </p>
                          <p className="mt-1 text-[10px]">
                            The new date takes effect once you approve it.
                            Rejecting keeps the current approved collection and
                            its original due date.
                          </p>
                        </div>
                      )}
                      <div className="pt-3 border-t border-slate-200/80 space-y-2 text-[11px] text-slate-500">
                        <div className="grid grid-cols-3 gap-2 text-center">
                          <div className="rounded-lg bg-white p-2 border border-slate-200">
                            <p className="text-[9px] font-bold uppercase text-slate-400">
                              Target
                            </p>
                            <p className="font-black text-slate-800">
                              ₱
                              {Number(
                                fee.expectedCollection || 0,
                              ).toLocaleString("en-PH")}
                            </p>
                          </div>
                          <div className="rounded-lg bg-emerald-50 p-2 border border-emerald-200">
                            <p className="text-[9px] font-bold uppercase text-emerald-600">
                              Received
                            </p>
                            <p className="font-black text-emerald-800">
                              ₱
                              {Number(
                                fee.collectedAmount || 0,
                              ).toLocaleString("en-PH")}
                            </p>
                          </div>
                          <div className="rounded-lg bg-amber-50 p-2 border border-amber-200">
                            <p className="text-[9px] font-bold uppercase text-amber-600">
                              Balance
                            </p>
                            <p className="font-black text-amber-900">
                              ₱
                              {Number(
                                fee.remainingAmount || 0,
                              ).toLocaleString("en-PH")}
                            </p>
                          </div>
                        </div>

                        <div>
                          <div className="mb-1 flex items-center justify-between font-bold">
                            <span>
                              {fee.paidMemberCount || 0} of{" "}
                              {fee.targetMemberCount || 0} paid
                            </span>
                            <span>{fee.collectionPercentage || 0}%</span>
                          </div>
                          <div className="h-2 overflow-hidden rounded-full bg-slate-200">
                            <div
                              className="h-full rounded-full bg-emerald-600 transition-all"
                              style={{
                                width: `${fee.collectionPercentage || 0}%`,
                              }}
                            />
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => toggleFeeDetails(cardFeeId)}
                          aria-expanded={Boolean(expandedFeeIds[cardFeeId])}
                          className="flex items-center justify-between w-full pt-1 font-bold text-slate-500 hover:text-slate-800 transition-colors cursor-pointer"
                        >
                          <span>
                            {expandedFeeIds[cardFeeId]
                              ? "Hide details"
                              : "Show details"}
                          </span>
                          <svg
                            className={`w-4 h-4 transition-transform duration-200 ${
                              expandedFeeIds[cardFeeId] ? "rotate-180" : ""
                            }`}
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                            strokeWidth={2}
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              d="M19 9l-7 7-7-7"
                            />
                          </svg>
                        </button>

                        {expandedFeeIds[cardFeeId] && (
                          <div className="space-y-2 pt-2 border-t border-slate-200/60">
                            <div className="flex items-center justify-between">
                              <span>Applies To:</span>
                              <span className="font-bold text-slate-700">
                                {fee.targetYearLevel === "All"
                                  ? "All Students"
                                  : fee.targetYearLevel}
                              </span>
                            </div>
                            <div className="flex items-center justify-between">
                              <span>Academic Term:</span>
                              <span className="font-bold text-slate-700">
                                {fee.academicYear}{" "}
                                {fee.semester ? `(${fee.semester})` : ""}
                              </span>
                            </div>
                            <div className="flex items-center justify-between">
                              <span>Clearance requirement:</span>
                              <span
                                className={`font-bold ${
                                  fee.requiresClearance
                                    ? "text-sky-700"
                                    : "text-slate-500"
                                }`}
                              >
                                {fee.requiresClearance
                                  ? "Required"
                                  : "Not required"}
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-amber-700 font-bold">
                              <span>Due Date:</span>
                              <span>{formatDueDate(fee.dueDate)}</span>
                            </div>
                          </div>
                        )}
                      </div>
                      {fee.approvalStatus === "pending_adviser" &&
                        !fee.treasurerArchived && (
                        <div className="flex gap-2 border-t border-slate-100 pt-3">
                          <button
                            type="button"
                            disabled={feeActionId === fee._id}
                            onClick={() => handleFeeReview(fee, "Approved")}
                            className="rounded-lg bg-emerald-700 px-3 py-2 text-[11px] font-black text-white hover:bg-emerald-800 disabled:opacity-50"
                          >
                            {feeActionId === fee._id
                              ? "Saving..."
                              : pendingChange
                                ? "Approve change"
                                : "Approve"}
                          </button>
                          <button
                            type="button"
                            disabled={feeActionId === fee._id}
                            onClick={() => handleFeeReview(fee, "Rejected")}
                            className="rounded-lg border border-rose-300 bg-white px-3 py-2 text-[11px] font-black text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                          >
                            {pendingChange ? "Reject change" : "Reject"}
                          </button>
                        </div>
                      )}
                    </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {!isDean && activeTab === "annual-report" && (
            <OrganizationDocumentWorkspace
              documentType="Annual Report"
              reviewRole="adviser"
              academicPeriodKey={`${activePeriod.academicYear}:${activePeriod.semester}`}
            />
          )}

          {activeTab === "activity-plan" && (
            <OrganizationDocumentWorkspace
              documentType="Activity Plan"
              reviewRole={isDean ? "dean" : "adviser"}
              academicPeriodKey={`${activePeriod.academicYear}:${activePeriod.semester}`}
            />
          )}

          {!isDean && activeTab === "meetings" && <MeetingList />}
        </main>
      </div>
    </div>
  );
}
