import { useState, useEffect } from "react";
import API from "../../api/axios";
import { useToast } from "../../util/toastContext";
import { useRealtimeRefresh } from "../../util/useRealtimeRefresh";
import { useAcademicPeriods } from "../../util/useAcademicPeriods";
import PeriodSelector, { ArchivedPeriodNote } from "./PeriodSelector";
import { capitalizeTitle } from "../../util/textFormat";
import { formatPeso } from "../../util/formatCurrency";
import { confirmDialog } from "../confirmModal";
import LogoutButton from "../logoutButton";
import NavCountBadge from "../navCountBadge";
import MobileTabBar from "../mobileTabBar";
import FeeModal from "./feesModal";
import DuesRejectionModal from "./duesRejectionModal";
import DuesMasterListModal from "./duesMasterListModal";
import DueDateNotice from "./dueDateNotice";
import { getDuesApprovalState } from "../../util/feeApproval";
import StatementUploadModal from "./StatementUploadModal";
import TreasurerPaymentAudit from "./TreasurerPaymentAudit";
import TreasurerReports from "./treasurerReports";
import {
  formatAcademicPeriod,
  getEffectiveAcademicPeriod,
} from "../../util/academicPeriod";
import CashPaymentModal from "./CashPaymentModal";
import { ActivityPlanIcon } from "./organizationDocumentIcons";
import OrganizationDocumentWorkspace from "./organizationDocumentWorkspace";
import MeetingList from "./meetingList";
import EWalletSettings from "./eWalletSettings";
import { useUnreadMeetings } from "../../util/useUnreadMeetings";
import { useNotificationBadges } from "../../util/useNotificationBadges";

const formatDate = (dateString) => {
  if (!dateString) return "N/A";

  // Take only the YYYY-MM-DD part to prevent timezone offset shifts
  const cleanDateStr = dateString.split("T")[0];
  const [year, month, day] = cleanDateStr.split("-");

  if (!year || !month || !day) return dateString;

  const dateObj = new Date(Number(year), Number(month) - 1, Number(day));

  return dateObj.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
};

const formatPostedDateTime = (dateString) => {
  if (!dateString) return "Posting time unavailable";

  const dateObj = new Date(dateString);
  if (Number.isNaN(dateObj.getTime())) return "Posting time unavailable";

  return dateObj.toLocaleString("en-PH", {
    timeZone: "Asia/Manila",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });
};

const formatDateTimeShort = (dateString) => {
  if (!dateString) return "Recorded time unavailable";

  const dateObj = new Date(dateString);
  if (Number.isNaN(dateObj.getTime())) return "Recorded time unavailable";

  return dateObj.toLocaleString("en-PH", {
    timeZone: "Asia/Manila",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
};

const formatAmountInput = (value) => {
  const raw = String(value ?? "").trim();
  if (!raw) return "";

  let cleaned = raw.replace(/,/g, "").replace(/[^\d.]/g, "");
  if (!cleaned) return "";

  const firstDot = cleaned.indexOf(".");
  if (firstDot !== -1) {
    cleaned =
      cleaned.slice(0, firstDot + 1) +
      cleaned.slice(firstDot + 1).replace(/\./g, "");
  }
  if (cleaned.startsWith(".")) cleaned = `0${cleaned}`;

  const [integerRaw, decimalRaw] = cleaned.split(".");
  const integerPart =
    (integerRaw || "0").replace(/^0+(?=\d)/, "") || "0";
  const formattedInteger = integerPart.replace(
    /\B(?=(\d{3})+(?!\d))/g,
    ",",
  );

  return decimalRaw === undefined
    ? formattedInteger
    : `${formattedInteger}.${decimalRaw.slice(0, 2)}`;
};

const parseAmountInput = (value) =>
  Number(String(value ?? "").replace(/,/g, "")) || 0;

// Older plans may only hold the itemized breakdown, so fall back to its sum
// when the stored project total is still zero.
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

const getRepaymentMaxAmount = (borrowing, editing) => {
  if (!borrowing) return 0;
  const principal = Number(borrowing.principal || 0);
  const repaid = Number(borrowing.amountRepaid || 0);
  const oldAmount = Number(editing?.amount || 0);
  const max = editing
    ? principal - (repaid - oldAmount)
    : principal - repaid;
  return Math.max(0, Math.round(max * 100) / 100);
};

// Use the local calendar date so an early-morning entry in the Philippines is
// not recorded against the previous (UTC) day.
const getTodayISODate = () => {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  return local.toISOString().split("T")[0];
};

const createEmptyExpenseForm = () => ({
  title: "",
  type: "expense",
  category: "Events & Logistics",
  amount: "",
  fundingFeeId: "",
  fundingBorrowingId: "",
  date: getTodayISODate(),
  reference: "",
  receipt: null,
});

const getBorrowingPurpose = (borrowing) =>
  borrowing?.resolution?.activityProposal?.duesCollectionTitle ||
  borrowing?.resolution?.activityProposal?.proposalTitle ||
  borrowing?.resolution?.title ||
  "Organization funds";

const getBorrowingActivity = (borrowing) => {
  const activity =
    borrowing?.resolution?.activityProposal?.proposalTitle || "";
  if (!activity) return "";
  return activity === getBorrowingPurpose(borrowing) ? "" : activity;
};

// --- INLINE SVG ICON COMPONENTS ---
const LayoutDashboardIcon = ({ className = "w-4 h-4" }) => (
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
      d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z"
    />
  </svg>
);

const WalletIcon = ({ className = "w-4 h-4" }) => (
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

const PieChartIcon = ({ className = "w-4 h-4" }) => (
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
      d="M11 3.055A9.001 9.001 0 1020.945 13H11V3.055z"
    />
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      d="M20.488 9H15V3.512A9.025 9.025 0 0120.488 9z"
    />
  </svg>
);

const PlusIcon = ({ className = "w-4 h-4" }) => (
  <svg
    className={className}
    fill="none"
    stroke="currentColor"
    viewBox="0 0 24 24"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2.5"
      d="M12 4v16m8-8H4"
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

const ShieldCheckIcon = ({ className = "w-5 h-5" }) => (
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
      d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"
    />
  </svg>
);

const SearchIcon = ({ className = "" }) => (
  <svg
    className={`w-4 h-4 ${className}`}
    fill="none"
    stroke="currentColor"
    viewBox="0 0 24 24"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
    />
  </svg>
);
const FileTextIcon = ({ className = "w-4 h-4" }) => (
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
      d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
    />
  </svg>
);

// Expense pagination for the ledger table.
const EXPENSE_PAGE_SIZE = 10;
function FeeCard({
  fee,
  idx,
  feeId,
  isSelected,
  isExpanded,
  toggleFeeDetails,
  toggleArchivedFeeSelection,
  setSelectedFee,
  openEditFeeModal,
  handleArchiveFee,
  handleRestoreFee,
  handleDeleteFee,
  readOnly = false,
  onViewRejection,
}) {
  const approval = getDuesApprovalState(fee);
  // Unique per rendered card: falls back to the list position when an id is
  // missing, so toggles never leak across cards.
  const cardFeeId =
    feeId || String(fee._id || fee.id || `fee-${idx ?? "unknown"}`);

  return (
    <div
      key={cardFeeId}
      onClick={() => {
        if (fee.treasurerArchived) toggleArchivedFeeSelection(cardFeeId);
      }}
      className={`p-5 rounded-2xl border transition-all space-y-3 flex flex-col justify-between ${
        fee.treasurerArchived
          ? `cursor-pointer select-none ${
              isSelected
                ? "border-[#4A0E17] bg-white ring-2 ring-[#4A0E17]/20 shadow-xs"
                : "border-slate-200 bg-slate-100/70 hover:border-slate-300"
            }`
          : "bg-slate-50/60 border-slate-200/80 hover:border-[#D4AF37]"
      }`}
    >
      <div className="space-y-2">
        <div className="flex flex-col gap-2">
          <div className="flex min-w-0 items-start gap-2">
            {fee.treasurerArchived && (
              <input
                type="checkbox"
                checked={isSelected}
                onChange={() => {}}
                className="mt-0.5 h-4 w-4 shrink-0 accent-[#4A0E17] cursor-pointer"
                aria-label={`Select ${fee.title || "archived collection"}`}
              />
            )}
            <h4 className="font-bold text-[#4A0E17] text-sm leading-snug capitalize">
              {fee.title}
            </h4>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-black text-[#7A610D] bg-[#D4AF37]/20 border border-[#D4AF37]/40 px-2.5 py-1 rounded-lg">
              ₱
              {Number(fee.amount || 0).toLocaleString("en-PH", {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </span>
            <span
              className={`text-[10px] font-bold px-2 py-1 rounded-lg border ${
                fee.treasurerArchived
                  ? "bg-slate-200 text-slate-600 border-slate-300"
                  : fee.status === "active"
                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                    : "bg-rose-50 text-rose-700 border-rose-200"
              }`}
            >
              {fee.treasurerArchived
                ? "Archived"
                : fee.status === "active"
                  ? "Active"
                  : "Expired"}
            </span>
            <span
              className={`text-[10px] font-bold px-2 py-1 rounded-lg border ${approval.className}`}
            >
              {approval.label}
            </span>
            {fee.requiresClearance && (
              <span className="text-[10px] font-bold px-2 py-1 rounded-lg border border-sky-200 bg-sky-50 text-sky-700">
                Clearance
              </span>
            )}
            {approval.isRejected && approval.hasComment && (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onViewRejection?.(fee);
                }}
                className="rounded-lg border border-rose-200 bg-white px-2 py-1 text-[10px] font-bold text-rose-700 hover:bg-rose-50"
              >
                View comment
              </button>
            )}
          </div>
          <DueDateNotice fee={fee} />
        </div>

        {fee.description && (
          <p className="text-xs text-slate-600 line-clamp-2">
            {fee.description}
          </p>
        )}
      </div>

      <div className="pt-3 border-t border-slate-200/80 space-y-2 text-[11px] text-slate-500">
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-lg bg-white p-2 border border-slate-200">
            <p className="text-[9px] font-bold uppercase text-slate-400">
              Target
            </p>
            <p className="font-black text-slate-800">
              ₱{Number(fee.expectedCollection || 0).toLocaleString("en-PH")}
            </p>
          </div>
          <div className="rounded-lg bg-emerald-50 p-2 border border-emerald-200">
            <p className="text-[9px] font-bold uppercase text-emerald-600">
              Received
            </p>
            <p className="font-black text-emerald-800">
              ₱{Number(fee.collectedAmount || 0).toLocaleString("en-PH")}
            </p>
          </div>
          <div className="rounded-lg bg-amber-50 p-2 border border-amber-200">
            <p className="text-[9px] font-bold uppercase text-amber-600">
              Balance
            </p>
            <p className="font-black text-amber-900">
              ₱{Number(fee.remainingAmount || 0).toLocaleString("en-PH")}
            </p>
          </div>
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between font-bold">
            <span>
              {fee.paidMemberCount || 0} of {fee.targetMemberCount || 0} paid
            </span>
            <span>{fee.collectionPercentage || 0}%</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-slate-200">
            <div
              className="h-full rounded-full bg-emerald-600 transition-all"
              style={{ width: `${fee.collectionPercentage || 0}%` }}
            />
          </div>
        </div>

        <button
          type="button"
            onClick={(e) => {
              e.stopPropagation();
              toggleFeeDetails(cardFeeId);
            }}
          aria-expanded={isExpanded}
          className="flex items-center justify-between w-full pt-1 font-bold text-slate-500 hover:text-slate-800 transition-colors cursor-pointer"
        >
          <span>{isExpanded ? "Hide details" : "Show details"}</span>
          <svg
            className={`w-4 h-4 transition-transform duration-200 ${
              isExpanded ? "rotate-180" : ""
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

        {isExpanded && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="space-y-2 pt-2 border-t border-slate-200/60"
          >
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
                {fee.academicYear} {fee.semester ? `(${fee.semester})` : ""}
              </span>
            </div>
            {fee.dueDate && (
              <div className="flex items-center justify-between text-amber-700 font-bold">
                <span>Due Date:</span>
                <span>{formatDate(fee.dueDate)}</span>
              </div>
            )}
            <div className="pt-2 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setSelectedFee(fee)}
                className="px-2.5 py-1.5 rounded-lg bg-[#4A0E17] text-white hover:bg-[#601520] font-bold text-xs"
              >
                View students
              </button>
              {!readOnly && (
                <div className="flex items-center gap-2">
                  {!fee.treasurerArchived ? (
                    <>
                      {Number(fee.paidMemberCount || 0) === 0 && (
                        <button
                          type="button"
                          onClick={() => openEditFeeModal(fee)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-slate-700 hover:bg-white font-bold text-xs"
                        >
                          Edit
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleArchiveFee(fee)}
                        className="px-2.5 py-1.5 rounded-lg border border-amber-300 text-amber-800 hover:bg-amber-50 font-bold text-xs"
                      >
                        Archive
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => handleRestoreFee(fee)}
                        className="px-2.5 py-1.5 rounded-lg border border-emerald-300 text-emerald-800 hover:bg-emerald-50 font-bold text-xs"
                      >
                        Restore
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteFee(fee)}
                        className="px-2.5 py-1.5 rounded-lg border border-rose-300 text-rose-800 hover:bg-rose-50 font-bold text-xs"
                      >
                        Delete
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function OrgTreasurerPage({ user: propsUser, org: propsOrg }) {
  const { showToast } = useToast();
  const currentUser =
    propsUser || JSON.parse(localStorage.getItem("user") || "null");

  // 2. Resolve Org from props, nested user.organization, OR localStorage
  const currentOrg =
    propsOrg ||
    currentUser?.organization ||
    JSON.parse(localStorage.getItem("org") || "null");

  const orgId = currentOrg?._id || currentOrg?.id || currentOrg;

  // Display Identity
  const userName = currentUser?.name || "User";
  const upperName = userName.toUpperCase();
  const userEmail = currentUser?.email || "No email provided";
  const orgName = currentOrg?.name || "Student Organization";

  const [activePeriod, setActivePeriod] = useState(() =>
    getEffectiveAcademicPeriod(currentOrg),
  );

  // Navigation State
  const [activeTab, setActiveTab] = useState("overview");

  // New-meeting notification badge; clears when the meeting is opened.
  const { unreadCount: unreadMeetingCount, markAllViewed } =
    useUnreadMeetings();
  const { counts: notificationCounts, markSeen: markNotificationsSeen } =
    useNotificationBadges();

  const selectTab = (tab) => {
    setActiveTab(tab);
    if (tab === "meetings") markAllViewed();
    if (tab === "fees") markNotificationsSeen("dues");
    if (tab === "activity-plan") markNotificationsSeen("activityPlan");
    if (tab === "budgets") refreshPlanStatus();
  };

  // Modals & Form State
  const [isTransactionModalOpen, setIsTransactionModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState(null);
  const [isFeeModalOpen, setIsFeeModalOpen] = useState(false);
  const [editingFee, setEditingFee] = useState(null);
  const [rejectionFee, setRejectionFee] = useState(null);
  const [isMasterListOpen, setIsMasterListOpen] = useState(false);
  const [selectedFee, setSelectedFee] = useState(null);
  const [selectedFeeMemberFilter, setSelectedFeeMemberFilter] = useState("all");
  const [selectedFeeMemberSearch, setSelectedFeeMemberSearch] = useState("");
  const [isStatementModalOpen, setIsStatementModalOpen] = useState(false);
  const [isCashPaymentModalOpen, setIsCashPaymentModalOpen] = useState(false);
  const [statementModalKey, setStatementModalKey] = useState(0);
  const [paymentAuditKey, setPaymentAuditKey] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isEWalletModalOpen, setIsEWalletModalOpen] = useState(false);
  const [repaymentBorrowing, setRepaymentBorrowing] = useState(null);
  const [repaymentEditing, setRepaymentEditing] = useState(null);
  const [repaymentForm, setRepaymentForm] = useState({
    amount: "",
    notes: "",
  });
  const [isRecordingRepayment, setIsRecordingRepayment] = useState(false);
  // Stable clock captured once per mount so due-date badges stay pure in render.
  const [dashboardNow] = useState(() => Date.now());

  // Dynamic Data States
  const [transactions, setTransactions] = useState([]);
  const [ledgerPeriod, setLedgerPeriod] = useState(() => ({
    academicYear: activePeriod.academicYear,
    semester: activePeriod.semester,
  }));
  const [ledgerTransactions, setLedgerTransactions] = useState(null);
  const { periods: academicPeriods } = useAcademicPeriods();
  const isLedgerArchived = Boolean(
    ledgerPeriod?.academicYear &&
      (ledgerPeriod.academicYear !== activePeriod.academicYear ||
        ledgerPeriod.semester !== activePeriod.semester),
  );
  const ledgerSourceTransactions = ledgerTransactions ?? transactions;
  const [borrowings, setBorrowings] = useState([]);
  const [feeDrives, setFeeDrives] = useState([]);
  // The approved Organization Plan supplies the budget lines for the Budget
  // Allocations tab; the tracker never invents its own limits.
  const [planStatus, setPlanStatus] = useState({
    approved: false,
    plan: null,
    academicYear: "",
  });
  const [selectedArchivedFeeIds, setSelectedArchivedFeeIds] = useState([]);
  const [expandedFeeIds, setExpandedFeeIds] = useState(() => new Set());
  const [feeView, setFeeView] = useState("active");
  const [organizationRoster, setOrganizationRoster] = useState([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [expenseStatusFilter, setExpenseStatusFilter] = useState("ALL");
  const [expenseSourceFilter, setExpenseSourceFilter] = useState("ALL");
  const [expenseDateFrom, setExpenseDateFrom] = useState("");
  const [expenseDateTo, setExpenseDateTo] = useState("");
  const [expensePage, setExpensePage] = useState(1);
  const [ledgerView, setLedgerView] = useState("expenses");

  const [transactionForm, setTransactionForm] = useState(
    createEmptyExpenseForm,
  );

  // Load the server-resolved academic period first so the portal does not use
  // stale organization props after OVPSAS changes the global period.
  useEffect(() => {
    let isActive = true;
    API.get("/organizations/academic-period")
      .then((response) => {
        if (isActive) setActivePeriod(response);
      })
      .catch((error) =>
        console.error("Failed to load academic period:", error),
      );
    return () => {
      isActive = false;
    };
  }, [orgId]);

  // Fetch all treasury data on mount or organization/period switch.
  useEffect(() => {
    let isActive = true;

    const fetchTreasuryData = async () => {
      setTransactions([]);
      setFeeDrives([]);
      const [
        transactionsResult,
        feesResult,
        rosterResult,
        borrowingsResult,
        planStatusResult,
      ] = await Promise.allSettled([
        API.get(orgId ? `/transactions?org=${orgId}` : "/transactions"),
        API.get("/fees", { params: { includeArchived: "true" } }),
        API.get("/orgmembers"),
        API.get("/borrowings"),
        API.get("/organization-documents/plan-status"),
      ]);

      if (!isActive) return;

      if (transactionsResult.status === "fulfilled") {
        const data = transactionsResult.value.data || [];
        setTransactions(Array.isArray(data) ? data : []);
      } else {
        console.error(
          "Failed to fetch treasury transactions:",
          transactionsResult.reason,
        );
        setTransactions([]);
      }

      if (feesResult.status === "fulfilled") {
        const data = feesResult.value.data || [];
        setFeeDrives(Array.isArray(data) ? data : []);
      } else {
        console.error("Failed to fetch dues collections:", feesResult.reason);
        setFeeDrives([]);
      }

      if (rosterResult.status === "fulfilled") {
        const data = rosterResult.value || [];
        setOrganizationRoster(Array.isArray(data) ? data : []);
      } else {
        console.error(
          "Failed to fetch organization roster:",
          rosterResult.reason,
        );
        setOrganizationRoster([]);
      }

      if (borrowingsResult.status === "fulfilled") {
        const data = borrowingsResult.value.data || [];
        setBorrowings(Array.isArray(data) ? data : []);
      } else {
        console.error(
          "Failed to fetch fund borrowings:",
          borrowingsResult.reason,
        );
        setBorrowings([]);
      }

      if (planStatusResult.status === "fulfilled") {
        const data = planStatusResult.value?.data || {};
        setPlanStatus({
          approved: Boolean(data.approved),
          plan: data.plan || null,
          academicYear: String(data.academicYear || ""),
        });
      } else {
        console.error(
          "Failed to fetch the organization plan budget:",
          planStatusResult.reason,
        );
        setPlanStatus({ approved: false, plan: null, academicYear: "" });
      }
    };

    fetchTreasuryData();
    return () => {
      isActive = false;
    };
  }, [orgId, activePeriod.academicYear, activePeriod.semester]);

  const handleFeeCreated = (newFeeData) => {
    setFeeDrives((previous) => [newFeeData, ...previous]);
    setIsFeeModalOpen(false);
    setEditingFee(null);
    setActiveTab("fees");
  };

  // Refetch the plan when the Budget Allocations tab opens so a freshly
  // approved plan shows without a full reload.
  const refreshPlanStatus = async () => {
    try {
      const response = await API.get("/organization-documents/plan-status");
      const data = response?.data || {};
      setPlanStatus({
        approved: Boolean(data.approved),
        plan: data.plan || null,
        academicYear: String(data.academicYear || ""),
      });
    } catch (error) {
      console.error("Failed to refresh the organization plan budget:", error);
    }
  };

  const openFeeLedger = (fee) => {
    setSelectedFee(fee);
    setSelectedFeeMemberFilter("all");
    setSelectedFeeMemberSearch("");
  };

  const openEditFeeModal = (fee) => {
    if (fee.status !== "active" || Number(fee.paidMemberCount || 0) > 0) {
      if (Number(fee.paidMemberCount || 0) > 0) {
        showToast(
          "This collection cannot be edited because at least one student or member has paid.",
          "error",
        );
      }
      return;
    }
    setEditingFee(fee);
    setIsFeeModalOpen(true);
  };

  const handleArchiveFee = async (fee) => {
    if (fee.treasurerArchived) return;
    try {
      const response = await API.patch(`/fees/${fee._id}/archive`);
      const archivedFee = response.data?.data || response.data;
      setFeeDrives((previous) =>
        previous.map((current) =>
          current._id === fee._id ? archivedFee : current,
        ),
      );
      setFeeView("archived");
      showToast("Dues Collection moved to Archive.", "success");
      refreshFeeDrives();
    } catch (error) {
      showToast(error.message || "Failed to archive Dues Collection.", "error");
    }
  };
  const handleRestoreFee = async (fee) => {
    try {
      const response = await API.patch(`/fees/${fee._id}/restore`);
      const restoredFee = response.data?.data || response.data;
      setFeeDrives((previous) =>
        previous.map((current) =>
          current._id === fee._id ? restoredFee : current,
        ),
      );
      setSelectedArchivedFeeIds((current) =>
        current.filter((id) => id !== String(fee._id)),
      );
      setFeeView("active");
      showToast("Dues Collection restored.", "success");
      refreshFeeDrives();
    } catch (error) {
      showToast(error.message || "Failed to restore Dues Collection.", "error");
    }
  };

  const handleDeleteFee = async (
    fee,
    { confirm = true, notify = true } = {},
  ) => {
    if (confirm) {
      const confirmed = await confirmDialog({
        title: "Delete archived collection?",
        message:
          "Permanently delete this archived collection and its linked payment records?",
        confirmLabel: "Delete",
        tone: "danger",
      });
      if (!confirmed) return false;
    }
    try {
      await API.delete(`/fees/${fee._id}`);
      setFeeDrives((previous) =>
        previous.filter((current) => current._id !== fee._id),
      );
      setSelectedArchivedFeeIds((current) =>
        current.filter((id) => id !== String(fee._id)),
      );
      setSelectedFee((current) => (current?._id === fee._id ? null : current));
      if (notify)
        showToast("Archived collection permanently deleted.", "success");
      return true;
    } catch (error) {
      if (notify) {
        showToast(
          error.message || "Failed to delete archived collection.",
          "error",
        );
      }
      return false;
    }
  };

  const activeFeeDrives = feeDrives.filter((fee) => !fee.treasurerArchived);
  const archivedFeeDrives = feeDrives.filter((fee) => fee.treasurerArchived);

  const toggleArchivedFeeSelection = (feeId) => {
    setSelectedArchivedFeeIds((current) =>
      current.includes(feeId)
        ? current.filter((id) => id !== feeId)
        : [...current, feeId],
    );
  };

  const toggleFeeDetails = (feeId) => {
    setExpandedFeeIds((current) => {
      const next = new Set(current);
      if (next.has(feeId)) next.delete(feeId);
      else next.add(feeId);
      return next;
    });
  };

  const visibleFeeDrives =
    feeView === "archived" ? archivedFeeDrives : activeFeeDrives;
  const selectedFeeMembers = selectedFee?.targetMembers || [];
  const selectedFeeMemberQuery = selectedFeeMemberSearch.trim().toLowerCase();
  const selectedFeePaidCount = selectedFeeMembers.filter(
    (member) => member.paymentStatus === "VERIFIED",
  ).length;
  const selectedFeeUnpaidCount =
    selectedFeeMembers.length - selectedFeePaidCount;
  const filteredSelectedFeeMembers = selectedFeeMembers.filter((member) => {
    if (
      selectedFeeMemberFilter === "paid" &&
      member.paymentStatus !== "VERIFIED"
    ) {
      return false;
    }
    if (
      selectedFeeMemberFilter === "unpaid" &&
      member.paymentStatus === "VERIFIED"
    ) {
      return false;
    }
    if (!selectedFeeMemberQuery) return true;
    return [
      member.name,
      member.studentIdNumber,
      member.email,
      member.program,
      member.section,
      member.yearLevel,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase()
      .includes(selectedFeeMemberQuery);
  });
  const refreshFeeDrives = async ({ notify = false } = {}) => {
    try {
      const [feesResponse, transactionsResponse] = await Promise.all([
        API.get("/fees", { params: { includeArchived: "true" } }),
        API.get(orgId ? `/transactions?org=${orgId}` : "/transactions"),
      ]);
      const feeData = feesResponse.data || [];
      const latestFees = Array.isArray(feeData) ? feeData : [];
      setFeeDrives(latestFees);
      setSelectedFee((current) =>
        current
          ? latestFees.find((fee) => fee._id === current._id) || current
          : null,
      );
      const transactionData = transactionsResponse?.data || [];
      setTransactions(
        Array.isArray(transactionData) ? transactionData : [],
      );

      if (notify) {
        showToast("Ledger figures are up to date.", "success");
      }
    } catch (error) {
      console.error("Failed to refresh ledger data:", error);
      if (notify) {
        showToast("Unable to refresh ledger data.", "error");
      }
    }
  };

  useRealtimeRefresh(
    ["fees", "payments", "transactions", "orgmembers"],
    () => {
      refreshFeeDrives();
    },
    { organizationId: orgId },
  );

  // OVPSAS controls the global academic period; refetch it when it changes.
  useRealtimeRefresh(["organizations"], () => {
    API.get("/organizations/academic-period")
      .then((response) => {
        if (response?.academicYear) setActivePeriod(response);
      })
      .catch(() => {});
  });

  // Dynamic Calculations
  const totalCollected = feeDrives.reduce(
    (sum, fee) => sum + Number(fee.collectedAmount || 0),
    0,
  );
  const totalAvailable = feeDrives.reduce(
    (sum, fee) => sum + Number(fee.availableAmount || 0),
    0,
  );
  // Expected is the target for each collection, not cash on hand, so it stays
  // out of the available balance.
  const totalExpected = feeDrives.reduce(
    (sum, fee) => sum + Number(fee.expectedCollection || 0),
    0,
  );
  const totalUncollected = feeDrives.reduce(
    (sum, fee) => sum + Number(fee.remainingAmount || 0),
    0,
  );

  const totalExpense = transactions
    .filter(
      (t) => t.type === "expense" && (t.status === "Approved" || !t.status),
    )
    .reduce((sum, t) => sum + Number(t.amount || 0), 0);

  const pendingCount = transactions.filter(
    (t) => t.status === "Pending",
  ).length;

  // Borrowings are financing entries, so they stay outside collections and
  // expenses.
  const activeBorrowings = borrowings.filter((item) =>
    ["Active", "Partially repaid", "Overdue"].includes(item.status),
  );
  const pendingReceiptBorrowings = borrowings.filter(
    (item) => item.status === "Pending receipt",
  );
  const outstandingBorrowingsTotal = activeBorrowings.reduce(
    (sum, item) => sum + Number(item.balance || 0),
    0,
  );
  const overdueBorrowings = activeBorrowings.filter(
    (item) => item.status === "Overdue",
  );
  const dueSoonCutoff = dashboardNow + 30 * 24 * 60 * 60 * 1000;
  const dueSoonBorrowings = activeBorrowings.filter((item) => {
    if (!item.dueDate) return false;
    const due = new Date(item.dueDate).getTime();
    return due >= dashboardNow && due <= dueSoonCutoff;
  });
  const expenseFundableBorrowings = activeBorrowings.filter(
    (item) => Number(item.balance || 0) > 0,
  );
  const selectedFundingBorrowing = expenseFundableBorrowings.find(
    (item) => item._id === transactionForm.fundingBorrowingId,
  );
  const selectedFundingFee = activeFeeDrives.find(
    (fee) => fee._id === transactionForm.fundingFeeId,
  );
  const editingSelectedFeeAmount =
    editingExpense &&
    String(editingExpense.fundingFee?._id || editingExpense.fundingFee || "") ===
      transactionForm.fundingFeeId
      ? Number(editingExpense.amount || 0)
      : 0;
  const selectedFundingFeeAvailable = Math.max(
    0,
    Number(selectedFundingFee?.availableAmount || 0) +
      editingSelectedFeeAmount,
  );
  const selectedBorrowingCharged = transactions
    .filter(
      (entry) =>
        entry.type === "expense" &&
        entry.status !== "Rejected" &&
        String(entry.fundingBorrowing?._id || entry.fundingBorrowing || "") ===
          transactionForm.fundingBorrowingId,
    )
    .reduce((total, entry) => total + Number(entry.amount || 0), 0);
  const editingSelectedBorrowingAmount =
    editingExpense &&
    String(
      editingExpense.fundingBorrowing?._id ||
        editingExpense.fundingBorrowing ||
        "",
    ) === transactionForm.fundingBorrowingId
      ? Number(editingExpense.amount || 0)
      : 0;
  const selectedBorrowingAvailable = Math.max(
    0,
    Number(selectedFundingBorrowing?.balance || 0) -
      selectedBorrowingCharged +
      editingSelectedBorrowingAmount,
  );
  const borrowedFundsAvailable = expenseFundableBorrowings.reduce(
    (sum, item) => {
      const charged = transactions
        .filter(
          (entry) =>
            entry.type === "expense" &&
            entry.status !== "Rejected" &&
            String(
              entry.fundingBorrowing?._id || entry.fundingBorrowing || "",
            ) === String(item._id),
        )
        .reduce((total, entry) => total + Number(entry.amount || 0), 0);
      return sum + Math.max(0, Number(item.balance || 0) - charged);
    },
    0,
  );
  const repaymentMaxAmount = getRepaymentMaxAmount(
    repaymentBorrowing,
    repaymentEditing,
  );

  // Budget figures come from the approved Organization Plan. Disbursements are
  // compared against the plan total until expenses are tagged per project.
  const planDocument = planStatus.plan || null;
  const planProjects = Array.isArray(planDocument?.plan?.projects)
    ? planDocument.plan.projects
    : [];
  const planTotalBudget =
    Number(planDocument?.totalBudget || 0) ||
    planProjects.reduce(
      (sum, project) => sum + getPlanProjectBudget(project),
      0,
    );
  const planSpent = totalExpense;
  const planRemaining = Math.max(0, planTotalBudget - planSpent);
  const planUtilization =
    planTotalBudget > 0
      ? Math.min(100, Math.round((planSpent / planTotalBudget) * 100))
      : 0;

  // Filtered Ledger List
  const normalizedExpenseSearch = searchQuery.trim().toLowerCase();
  const filteredTransactions = ledgerSourceTransactions.filter((t) => {
    if (
      expenseStatusFilter !== "ALL" &&
      t.status !== expenseStatusFilter
    ) {
      return false;
    }
    if (expenseSourceFilter === "dues" && !t.fundingFee) return false;
    if (expenseSourceFilter === "borrowed" && !t.fundingBorrowing) {
      return false;
    }

    const transactionDate = t.date ? String(t.date).split("T")[0] : "";
    if (
      expenseDateFrom &&
      (!transactionDate || transactionDate < expenseDateFrom)
    ) {
      return false;
    }
    if (
      expenseDateTo &&
      (!transactionDate || transactionDate > expenseDateTo)
    ) {
      return false;
    }

    if (!normalizedExpenseSearch) return true;
    return (
      (t.title || "").toLowerCase().includes(normalizedExpenseSearch) ||
      (t.reference || "").toLowerCase().includes(normalizedExpenseSearch) ||
      (t.category || "").toLowerCase().includes(normalizedExpenseSearch)
    );
  });

  const totalExpensePages = Math.max(
    1,
    Math.ceil(filteredTransactions.length / EXPENSE_PAGE_SIZE),
  );
  const currentExpensePage = Math.min(expensePage, totalExpensePages);
  const visibleTransactions = filteredTransactions.slice(
    (currentExpensePage - 1) * EXPENSE_PAGE_SIZE,
    currentExpensePage * EXPENSE_PAGE_SIZE,
  );
  const expenseRangeStart =
    filteredTransactions.length === 0
      ? 0
      : (currentExpensePage - 1) * EXPENSE_PAGE_SIZE + 1;
  const expenseRangeEnd = Math.min(
    currentExpensePage * EXPENSE_PAGE_SIZE,
    filteredTransactions.length,
  );
  const hasExpenseFilters =
    Boolean(searchQuery.trim()) ||
    expenseStatusFilter !== "ALL" ||
    expenseSourceFilter !== "ALL" ||
    Boolean(expenseDateFrom) ||
    Boolean(expenseDateTo);

  const clearExpenseFilters = () => {
    setSearchQuery("");
    setExpenseStatusFilter("ALL");
    setExpenseSourceFilter("ALL");
    setExpenseDateFrom("");
    setExpenseDateTo("");
    setExpensePage(1);
  };

  const openRecordExpenseModal = () => {
    setEditingExpense(null);
    setTransactionForm(createEmptyExpenseForm());
    setIsTransactionModalOpen(true);
    refreshFeeDrives();
  };

  const openBorrowingExpenseModal = (borrowing) => {
    setEditingExpense(null);
    setTransactionForm({
      ...createEmptyExpenseForm(),
      fundingBorrowingId: String(borrowing._id),
    });
    setIsTransactionModalOpen(true);
    refreshFeeDrives();
  };

  const openEditExpenseModal = (transaction) => {
    setEditingExpense(transaction);
    setTransactionForm({
      ...createEmptyExpenseForm(),
      title: transaction.title || "",
      category: transaction.category || "Events & Logistics",
      amount:
        transaction.amount !== undefined && transaction.amount !== null
          ? formatAmountInput(Number(transaction.amount).toFixed(2))
          : "",
      fundingFeeId: String(
        transaction.fundingFee?._id || transaction.fundingFee || "",
      ),
      fundingBorrowingId: String(
        transaction.fundingBorrowing?._id ||
          transaction.fundingBorrowing ||
          "",
      ),
      date: transaction.date
        ? String(transaction.date).split("T")[0]
        : getTodayISODate(),
      reference: transaction.reference || "",
    });
    setIsTransactionModalOpen(true);
    refreshFeeDrives();
  };

  const closeTransactionModal = () => {
    setIsTransactionModalOpen(false);
    setEditingExpense(null);
    setTransactionForm(createEmptyExpenseForm());
  };

  const handleTransactionSubmit = async (e) => {
    e.preventDefault();
    const amount = parseAmountInput(transactionForm.amount);
    const hasReceipt = Boolean(
      transactionForm.receipt || editingExpense?.receiptImageUrl,
    );
    if (
      !transactionForm.title ||
      !transactionForm.reference.trim() ||
      !hasReceipt ||
      !Number.isFinite(amount) ||
      amount <= 0 ||
      !(transactionForm.fundingFeeId || transactionForm.fundingBorrowingId)
    ) {
      showToast(
        hasReceipt
          ? "Complete the required fields."
          : "Attach the official receipt image.",
        "error",
      );
      return;
    }
    const maxAmount = transactionForm.fundingBorrowingId
      ? selectedBorrowingAvailable
      : selectedFundingFeeAvailable;
    if (maxAmount > 0 && amount > maxAmount) {
      showToast(
        `Amount cannot exceed ₱${formatPeso(maxAmount)}.`,
        "error",
      );
      return;
    }

    setIsSubmitting(true);
    const payload = {
      ...transactionForm,
      amount,
      org: orgId,
      organization: orgId,
      status: "Pending",
    };
    delete payload.receipt;

    try {
      const formData = new FormData();
      Object.entries(payload).forEach(([key, value]) => {
        if (value !== undefined && value !== null)
          formData.append(key, value);
      });
      if (transactionForm.receipt) {
        formData.append("receipt", transactionForm.receipt);
      }
      const res = editingExpense
        ? await API.patch(`/transactions/${editingExpense._id}`, formData)
        : await API.post("/transactions", formData);
      const savedEntry =
        res.data || res || { ...payload, _id: Date.now().toString() };
      setTransactions((prev) =>
        editingExpense
          ? prev.map((entry) =>
              entry._id === savedEntry._id ? savedEntry : entry,
            )
          : [savedEntry, ...prev],
      );
      showToast(
        editingExpense
          ? "Expense updated. It is waiting for adviser approval."
          : "Expense recorded. It is waiting for adviser approval.",
        "success",
      );
      if (!editingExpense) setExpensePage(1);
      closeTransactionModal();
      refreshFeeDrives();
    } catch (err) {
      console.error("Failed to save transaction entry:", err);
      showToast(
        err.message ||
          (editingExpense
            ? "Unable to update the expense."
            : "Unable to record the expense."),
        "error",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAttachReceipt = async (transaction, file) => {
    if (!file) return;
    const formData = new FormData();
    formData.append("receipt", file);
    try {
      const response = await API.patch(
        `/transactions/${transaction._id}/receipt`,
        formData,
      );
      const updated = response.data || response;
      if (updated?._id) {
        setTransactions((current) =>
          current.map((entry) => (entry._id === updated._id ? updated : entry)),
        );
      }
      showToast("Receipt attached.", "success");
    } catch (error) {
      showToast(error.message || "Unable to attach the receipt.", "error");
    }
  };

  const openRepaymentModal = (borrowing) => {
    setRepaymentBorrowing(borrowing);
    setRepaymentEditing(null);
    setRepaymentForm({
      amount: "",
      notes: "",
    });
  };

  const openEditRepaymentModal = (borrowing, repayment) => {
    setRepaymentBorrowing(borrowing);
    setRepaymentEditing(repayment);
    setRepaymentForm({
      amount: formatAmountInput(Number(repayment.amount || 0).toFixed(2)),
      notes: repayment.notes || "",
    });
  };

  const closeRepaymentModal = () => {
    setRepaymentBorrowing(null);
    setRepaymentEditing(null);
    setIsRecordingRepayment(false);
  };

  const handleConfirmBorrowingReceipt = async (borrowing) => {
    try {
      const response = await API.patch(`/borrowings/${borrowing._id}/receive`);
      const updated = response.data || {};
      setBorrowings((current) =>
        current.map((item) =>
          item._id === borrowing._id ? { ...item, ...updated } : item,
        ),
      );
      showToast(
        response.message || "Borrowing marked as received.",
        "success",
      );
      refreshFeeDrives();
    } catch (error) {
      showToast(
        error.message || "Unable to confirm the borrowing receipt.",
        "error",
      );
    }
  };

  const handleRepaymentSubmit = async (event) => {
    event.preventDefault();
    if (!repaymentBorrowing) return;
    const amount = parseAmountInput(repaymentForm.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      showToast("Enter a repayment amount greater than zero.", "error");
      return;
    }
    const maxAmount = getRepaymentMaxAmount(
      repaymentBorrowing,
      repaymentEditing,
    );
    if (amount > maxAmount) {
      showToast(
        `Repayment cannot exceed ₱${formatPeso(maxAmount)}.`,
        "error",
      );
      return;
    }
    setIsRecordingRepayment(true);
    try {
      const endpoint = repaymentEditing
        ? `/borrowings/${repaymentBorrowing._id}/repayments/${repaymentEditing._id}`
        : `/borrowings/${repaymentBorrowing._id}/repayments`;
      const payload = { amount, notes: repaymentForm.notes };
      const response = repaymentEditing
        ? await API.patch(endpoint, payload)
        : await API.post(endpoint, payload);
      const updated = response.data?.borrowing || response.data;
      const savedRepayment = response.data?.repayment;
      if (updated) {
        setBorrowings((current) =>
          current.map((item) => {
            if (item._id !== updated._id) return item;
            const repayments = repaymentEditing
              ? (item.repayments || []).map((entry) =>
                  entry._id === savedRepayment?._id ? savedRepayment : entry,
                )
              : [
                  ...(item.repayments || []),
                  ...(savedRepayment ? [savedRepayment] : []),
                ];
            return { ...item, ...updated, repayments };
          }),
        );
      }
      showToast(
        response.message ||
          (repaymentEditing
            ? "Repayment updated."
            : "Repayment recorded."),
        "success",
      );
      closeRepaymentModal();
      refreshFeeDrives();
    } catch (error) {
      showToast(
        error.message ||
          (repaymentEditing
            ? "Unable to update the borrowing repayment."
            : "Unable to record the borrowing repayment."),
        "error",
      );
      setIsRecordingRepayment(false);
    }
  };

  const handleLedgerPeriodChange = async (period) => {
    setLedgerPeriod(period);
    if (
      period.academicYear === activePeriod.academicYear &&
      period.semester === activePeriod.semester
    ) {
      setLedgerTransactions(null);
      return;
    }
    try {
      const response = await API.get("/transactions", { params: period });
      setLedgerTransactions(Array.isArray(response.data) ? response.data : []);
    } catch {
      setLedgerTransactions([]);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAFAFC] text-slate-800 font-sans flex">
      {/* SIDEBAR NAVIGATION */}
      <aside className="w-64 h-screen sticky top-0 self-start bg-[#4A0E17] border-r border-[#36080E] flex flex-col justify-between hidden md:flex shrink-0 p-6 text-white shadow-2xl overflow-y-auto">
        <div className="space-y-8">
          {/* Logo & Header */}
          <div className="flex items-center gap-3 pb-5 border-b border-[#601520]">
            <div className="p-1.5 bg-[#D4AF37]/10 rounded-xl border border-[#D4AF37]/30 flex items-center justify-center">
              <img
                src="/logo.png"
                alt="Logo"
                className="h-8 w-8 object-contain"
              />
            </div>
            <div>
              <span className="text-xs font-black tracking-widest text-[#D4AF37] uppercase block">
                SOMIS
              </span>
              <span className="text-[10px] font-medium text-rose-200/70 tracking-wider block">
                Treasurer Portal
              </span>
            </div>
          </div>

          {/* Navigation Links */}
          <nav className="space-y-1.5 text-xs font-medium">
            <button
              onClick={() => setActiveTab("overview")}
              className={`w-full flex items-center gap-3 px-3.5 py-3 rounded-xl transition-all text-left cursor-pointer ${
                activeTab === "overview"
                  ? "bg-[#601520] text-[#D4AF37] font-semibold border-l-4 border-[#D4AF37] shadow-md"
                  : "text-rose-100/80 hover:bg-[#58111A] hover:text-white"
              }`}
            >
              <LayoutDashboardIcon
                className={`w-4 h-4 ${activeTab === "overview" ? "text-[#D4AF37]" : "text-rose-200/60"}`}
              />
              <span>Overview & Summary</span>
            </button>

            <button
              onClick={() => setActiveTab("treasury")}
              className={`w-full flex items-center gap-3 px-3.5 py-3 rounded-xl transition-all text-left cursor-pointer ${
                activeTab === "treasury"
                  ? "bg-[#601520] text-[#D4AF37] font-semibold border-l-4 border-[#D4AF37] shadow-md"
                  : "text-rose-100/80 hover:bg-[#58111A] hover:text-white"
              }`}
            >
              <WalletIcon
                className={`w-4 h-4 ${activeTab === "treasury" ? "text-[#D4AF37]" : "text-rose-200/60"}`}
              />
              <span>Financial Ledger</span>
              <NavCountBadge count={pendingCount} />
            </button>

            <button
              onClick={() => selectTab("fees")}
              className={`w-full flex items-center gap-3 px-3.5 py-3 rounded-xl transition-all text-left cursor-pointer ${
                activeTab === "fees"
                  ? "bg-[#601520] text-[#D4AF37] font-semibold border-l-4 border-[#D4AF37] shadow-md"
                  : "text-rose-100/80 hover:bg-[#58111A] hover:text-white"
              }`}
            >
              <WalletIcon
                className={`w-4 h-4 ${activeTab === "fees" ? "text-[#D4AF37]" : "text-rose-200/60"}`}
              />
              <span>Dues Collection</span>
              <NavCountBadge count={notificationCounts.dues} />
            </button>

            <button
              onClick={() => setActiveTab("payments")}
              className={`w-full flex items-center gap-3 px-3.5 py-3 rounded-xl transition-all text-left cursor-pointer ${
                activeTab === "payments"
                  ? "bg-[#601520] text-[#D4AF37] font-semibold border-l-4 border-[#D4AF37] shadow-md"
                  : "text-rose-100/80 hover:bg-[#58111A] hover:text-white"
              }`}
            >
              <ShieldCheckIcon
                className={`w-4 h-4 ${activeTab === "payments" ? "text-[#D4AF37]" : "text-rose-200/60"}`}
              />
              <span>Payment Verification</span>
            </button>

            <button
              onClick={() => setActiveTab("reports")}
              className={`w-full flex items-center gap-3 px-3.5 py-3 rounded-xl transition-all text-left cursor-pointer ${
                activeTab === "reports"
                  ? "bg-[#601520] text-[#D4AF37] font-semibold border-l-4 border-[#D4AF37] shadow-md"
                  : "text-rose-100/80 hover:bg-[#58111A] hover:text-white"
              }`}
            >
              <FileTextIcon
                className={`w-4 h-4 ${activeTab === "reports" ? "text-[#D4AF37]" : "text-rose-200/60"}`}
              />
              <span>Reports</span>
            </button>

            <button
              onClick={() => setActiveTab("budgets")}
              className={`w-full flex items-center gap-3 px-3.5 py-3 rounded-xl transition-all text-left cursor-pointer ${
                activeTab === "budgets"
                  ? "bg-[#601520] text-[#D4AF37] font-semibold border-l-4 border-[#D4AF37] shadow-md"
                  : "text-rose-100/80 hover:bg-[#58111A] hover:text-white"
              }`}
            >
              <PieChartIcon
                className={`w-4 h-4 ${activeTab === "budgets" ? "text-[#D4AF37]" : "text-rose-200/60"}`}
              />
              <span>Budget Allocations</span>
            </button>

            <button
              onClick={() => selectTab("meetings")}
              className={`w-full flex items-center gap-3 px-3.5 py-3 rounded-xl transition-all text-left cursor-pointer ${
                activeTab === "meetings"
                  ? "bg-[#601520] text-[#D4AF37] font-semibold border-l-4 border-[#D4AF37] shadow-md"
                  : "text-rose-100/80 hover:bg-[#58111A] hover:text-white"
              }`}
            >
              <MeetingIcon
                className={`w-4 h-4 ${activeTab === "meetings" ? "text-[#D4AF37]" : "text-rose-200/60"}`}
              />
              <span>Meetings</span>
              <NavCountBadge count={unreadMeetingCount} />
            </button>

            <button
              onClick={() => selectTab("activity-plan")}
              className={`w-full flex items-center gap-3 px-3.5 py-3 rounded-xl transition-all text-left cursor-pointer ${
                activeTab === "activity-plan"
                  ? "bg-[#601520] text-[#D4AF37] font-semibold border-l-4 border-[#D4AF37] shadow-md"
                  : "text-rose-100/80 hover:bg-[#58111A] hover:text-white"
              }`}
            >
              <ActivityPlanIcon
                className={`w-4 h-4 ${activeTab === "activity-plan" ? "text-[#D4AF37]" : "text-rose-200/60"}`}
              />
              <span>Organization Plan</span>
              <NavCountBadge count={notificationCounts.activityPlan} />
            </button>
          </nav>
        </div>

        {/* User Profile & Logout */}

        <div className="pt-6 border-t border-[#601520] space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-[#D4AF37]/20 border border-[#D4AF37]/40 flex items-center justify-center text-[#D4AF37] font-bold text-xs shrink-0">
              {userName.charAt(0)}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-rose-100 truncate">
                {userName}
              </p>
              {/* User Email */}
              <p className="text-[10px] text-rose-300/70 truncate">
                {userEmail}
              </p>
            </div>
          </div>
          <LogoutButton variant="button" showConfirmModal={true} />
        </div>
      </aside>

      {/* MAIN CONTENT AREA */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header Bar */}
        <header className="bg-white/90 backdrop-blur-md border-b border-slate-200/80 px-4 sm:px-8 py-3 sticky top-0 z-10 shadow-sm">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="hidden sm:flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#4A0E17] text-[#D4AF37] shadow-sm">
                <ShieldCheckIcon className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-[10px] font-black uppercase tracking-[0.18em] text-[#7A610D]">
                  Treasurer Workspace
                </p>
                <h1 className="truncate text-base sm:text-lg font-extrabold text-[#4A0E17]">
                  Welcome back, {upperName}
                </h1>
                <p className="hidden sm:block truncate text-[11px] text-slate-500">
                  {orgName} <span className="mx-1 text-slate-300">•</span>{" "}
                  Manage your organization finances
                </p>
              </div>
            </div>
            <span className="shrink-0 px-3 py-1.5 rounded-full bg-[#D4AF37]/15 border border-[#D4AF37]/40 text-[#7A610D] text-[11px] font-bold tracking-tight">
              {formatAcademicPeriod(activePeriod)}
            </span>
          </div>
        </header>

        <MobileTabBar
          activeItem={activeTab}
          onChange={selectTab}
          items={[
            {
              id: "overview",
              label: "Overview",
              icon: <LayoutDashboardIcon />,
            },
            {
              id: "treasury",
              label: "Ledger",
              shortLabel: "Ledger",
              icon: <WalletIcon />,
              count: pendingCount,
            },
            {
              id: "fees",
              label: "Dues",
              icon: <WalletIcon />,
              count: notificationCounts.dues,
            },
            {
              id: "payments",
              label: "Payments",
              shortLabel: "Verify",
              icon: <ShieldCheckIcon className="w-4 h-4" />,
            },
            {
              id: "reports",
              label: "Reports",
              icon: <FileTextIcon />,
            },
            { id: "budgets", label: "Budgets", icon: <PieChartIcon /> },
            {
              id: "meetings",
              label: "Meetings",
              icon: <MeetingIcon />,
              count: unreadMeetingCount > 0 ? unreadMeetingCount : undefined,
            },
            {
              id: "activity-plan",
              label: "Organization Plan",
              shortLabel: "Org Plan",
              icon: <ActivityPlanIcon />,
              count: notificationCounts.activityPlan,
            },
          ]}
        />

        <main
          className={`p-4 pb-24 sm:p-6 sm:pb-24 md:p-8 md:pb-8 w-full mx-auto space-y-8 ${
            activeTab === "payments" ? "max-w-[88rem]" : "max-w-6xl"
          }`}
        >
          {/* DYNAMIC METRIC CARDS OVERVIEW */}
          {activeTab === "overview" && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-1.5">
                <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                  Available Funds
                </p>
                <div className="flex flex-col items-start gap-2">
                  <h2 className="text-2xl font-extrabold text-[#4A0E17]">
                    ₱{formatPeso(totalAvailable)}
                  </h2>
                  <span className="shrink-0 whitespace-nowrap rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold leading-none tracking-wide text-emerald-800">
                    Available
                  </span>
                </div>
              </div>

              <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-1.5">
                <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                  Total Collected
                </p>
                <div className="flex flex-col items-start gap-2">
                  <h2 className="text-2xl font-extrabold text-[#4A0E17]">
                    ₱{formatPeso(totalCollected)}
                  </h2>
                  <span className="shrink-0 whitespace-nowrap rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold leading-none tracking-wide text-emerald-800">
                    Collections
                  </span>
                </div>
              </div>

              <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-1.5">
                <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                  Disbursements
                </p>
                <div className="flex flex-col items-start gap-2">
                  <h2 className="text-2xl font-extrabold text-[#4A0E17]">
                    ₱{formatPeso(totalExpense)}
                  </h2>
                  <span className="shrink-0 whitespace-nowrap rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-bold leading-none tracking-wide text-rose-800">
                    Expenses
                  </span>
                </div>
              </div>

              <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-1.5">
                <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                  Awaiting Adviser
                </p>
                <div className="flex flex-col items-start gap-2">
                  <h2 className="text-2xl font-extrabold text-[#4A0E17]">
                    {pendingCount}
                  </h2>
                  <span className="shrink-0 whitespace-nowrap rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-bold leading-none tracking-wide text-amber-800">
                    Pending
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* TAB CONTENT 1: OVERVIEW */}
          {activeTab === "overview" && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs space-y-4">
                <h3 className="text-sm font-bold text-[#4A0E17]">
                  Treasury Activity Summary
                </h3>
                <div className="space-y-3 text-xs">
                  <div className="flex items-start gap-3.5 p-4 bg-slate-50/80 rounded-xl border border-slate-200/60">
                    <span className="p-2 bg-[#D4AF37]/15 text-[#7A610D] rounded-lg text-sm border border-[#D4AF37]/30">
                      💳
                    </span>
                    <div className="space-y-0.5">
                      <p className="font-bold text-slate-800">
                        Disbursements Recorded
                      </p>
                      <p className="text-slate-500">
                        Currently tracking {transactions.length} disbursement
                        {transactions.length === 1 ? "" : "s"} in the
                        organizational ledger.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-3.5 p-4 bg-slate-50/80 rounded-xl border border-slate-200/60">
                    <span className="p-2 bg-emerald-100/80 text-emerald-800 rounded-lg text-sm border border-emerald-200">
                      📊
                    </span>
                    <div className="space-y-0.5">
                      <p className="font-bold text-slate-800">
                        Budget Utilization Status
                      </p>
                      <p className="text-slate-500">
                        {planStatus.approved && planTotalBudget > 0
                          ? `The approved AY ${planStatus.academicYear || activePeriod.academicYear} plan is at ${planUtilization}% (₱${formatPeso(planSpent)} of ₱${formatPeso(planTotalBudget)}).`
                          : `No approved Organization Plan budget for AY ${planStatus.academicYear || activePeriod.academicYear} yet.`}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-3.5 p-4 bg-violet-50/70 rounded-xl border border-violet-200">
                    <span className="p-2 bg-violet-100 text-violet-800 rounded-lg text-sm border border-violet-200">
                      🤝
                    </span>
                    <div className="space-y-0.5">
                      <p className="font-bold text-slate-800">
                        Outstanding borrowings
                      </p>
                      <p className="text-slate-500">
                        ₱{formatPeso(outstandingBorrowingsTotal)} across{" "}
                        {activeBorrowings.length} active borrowing
                        {activeBorrowings.length === 1 ? "" : "s"}.
                        {overdueBorrowings.length > 0
                          ? ` ${overdueBorrowings.length} overdue.`
                          : ""}
                        {dueSoonBorrowings.length > 0
                          ? ` ${dueSoonBorrowings.length} due within 30 days.`
                          : ""}
                        {pendingReceiptBorrowings.length > 0
                          ? ` ${pendingReceiptBorrowings.length} awaiting receipt confirmation.`
                          : ""}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs space-y-4">
                <h3 className="text-sm font-bold text-[#4A0E17]">
                  Treasurer Primary Tasks
                </h3>
                <ul className="text-xs space-y-2.5 text-slate-600 font-medium">
                  <li className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-[#D4AF37]"></span>
                    Reconcile cash collections with Secretary
                  </li>
                  <li className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-[#4A0E17]"></span>
                    Verify Official Receipts (OR) for disbursements
                  </li>
                  <li className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                    Prepare semester liquidation reports
                  </li>
                </ul>
              </div>
            </div>
          )}

          {/* TAB CONTENT 2: FINANCIAL LEDGER */}
          {activeTab === "treasury" && (
            <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-6">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 pb-4">
                <div>
                  <h3 className="text-base font-bold text-[#4A0E17]">
                    Financial Transaction Ledger
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Collections come from verified payments. Only disbursements
                    are recorded here.
                  </p>
                </div>

                {ledgerView === "expenses" && (
                  <div className="flex flex-wrap items-end gap-2">
                    <PeriodSelector
                      periods={academicPeriods}
                      value={ledgerPeriod}
                      onChange={handleLedgerPeriodChange}
                      className="w-full sm:w-80"
                    />
                    <button
                      onClick={openRecordExpenseModal}
                      disabled={isLedgerArchived}
                      className="px-4 py-2.5 border border-transparent bg-[#4A0E17] hover:bg-[#601520] text-white font-bold text-xs rounded-xl transition-all shadow-md cursor-pointer flex items-center gap-1.5 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <PlusIcon className="w-4 h-4 text-white" />
                      <span>Record Expense</span>
                    </button>
                  </div>
                )}
              </div>

              <ArchivedPeriodNote visible={isLedgerArchived} />

              <div className="flex flex-wrap items-center gap-2">
                <div
                  className="inline-flex rounded-lg bg-slate-200/70 p-1"
                  role="tablist"
                  aria-label="Ledger view"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={ledgerView === "balances"}
                    onClick={() => setLedgerView("balances")}
                    className={`rounded-md px-3 py-1.5 text-[10px] font-black uppercase tracking-wide transition-all ${
                      ledgerView === "balances"
                        ? "bg-white text-[#4A0E17] shadow-sm"
                        : "text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    Balances ({feeDrives.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={ledgerView === "expenses"}
                    onClick={() => setLedgerView("expenses")}
                    className={`rounded-md px-3 py-1.5 text-[10px] font-black uppercase tracking-wide transition-all ${
                      ledgerView === "expenses"
                        ? "bg-white text-[#4A0E17] shadow-sm"
                        : "text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    Expenses ({ledgerSourceTransactions.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={ledgerView === "borrowings"}
                    onClick={() => setLedgerView("borrowings")}
                    className={`rounded-md px-3 py-1.5 text-[10px] font-black uppercase tracking-wide transition-all ${
                      ledgerView === "borrowings"
                        ? "bg-white text-[#4A0E17] shadow-sm"
                        : "text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    Fund Borrowings ({borrowings.length})
                  </button>
                </div>
              </div>

              {ledgerView === "expenses" && (
                <>
                  {/* SEARCH & FILTER CONTROLS */}
                  <div className="rounded-xl border border-slate-200/60 bg-slate-50/80 p-3 space-y-2">
                    <div className="flex flex-col gap-2 md:flex-row md:items-center">
                      <div className="relative flex-1">
                        <SearchIcon className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                          type="text"
                          placeholder="Search title, OR number, category..."
                          value={searchQuery}
                          onChange={(e) => {
                            setSearchQuery(e.target.value);
                            setExpensePage(1);
                          }}
                          className="w-full pl-9 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#4A0E17] font-medium"
                        />
                      </div>
                      <select
                        value={expenseStatusFilter}
                        onChange={(e) => {
                          setExpenseStatusFilter(e.target.value);
                          setExpensePage(1);
                        }}
                        aria-label="Filter expenses by status"
                        className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 focus:border-[#4A0E17] focus:outline-none"
                      >
                        <option value="ALL">All statuses</option>
                        <option value="Pending">Pending</option>
                        <option value="Approved">Approved</option>
                        <option value="Rejected">Rejected</option>
                      </select>
                      <select
                        value={expenseSourceFilter}
                        onChange={(e) => {
                          setExpenseSourceFilter(e.target.value);
                          setExpensePage(1);
                        }}
                        aria-label="Filter expenses by funding source"
                        className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 focus:border-[#4A0E17] focus:outline-none"
                      >
                        <option value="ALL">All sources</option>
                        <option value="dues">Dues collection</option>
                        <option value="borrowed">Borrowed funds</option>
                      </select>
                    </div>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      <label className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                        From
                        <input
                          type="date"
                          value={expenseDateFrom}
                          onChange={(e) => {
                            setExpenseDateFrom(e.target.value);
                            setExpensePage(1);
                          }}
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 focus:border-[#4A0E17] focus:outline-none"
                        />
                      </label>
                      <label className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                        To
                        <input
                          type="date"
                          value={expenseDateTo}
                          onChange={(e) => {
                            setExpenseDateTo(e.target.value);
                            setExpensePage(1);
                          }}
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 focus:border-[#4A0E17] focus:outline-none"
                        />
                      </label>
                      {hasExpenseFilters && (
                        <button
                          type="button"
                          onClick={clearExpenseFilters}
                          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[10px] font-black uppercase tracking-wide text-slate-600 transition hover:bg-slate-50"
                        >
                          Clear filters
                        </button>
                      )}
                    </div>
                  </div>

              {/* TRANSACTIONS LIST */}
              {filteredTransactions.length === 0 ? (
                <div className="border border-dashed border-slate-200 rounded-2xl p-12 text-center space-y-2">
                  <p className="text-xs font-bold text-slate-700">
                    {hasExpenseFilters
                      ? "No disbursements match the selected filters"
                      : "No disbursements found"}
                  </p>
                  <p className="text-xs text-slate-400">
                    {hasExpenseFilters
                      ? "Try a different search, status, source, or date range."
                      : 'Click "Record Expense" above to log an organization disbursement.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-3 text-xs">
                  {visibleTransactions.map((tx, idx) => {
                    return (
                      <div
                        key={tx._id || tx.id || idx}
                        className="rounded-2xl border border-slate-200 bg-white p-4 transition-colors hover:bg-slate-50/80"
                      >
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                          <div className="flex min-w-0 items-center gap-3">
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-sm font-black text-rose-700">
                              −
                            </div>
                            <div className="min-w-0">
                              <p className="truncate font-black text-slate-800">
                                {tx.title}
                              </p>
                              <p className="mt-0.5 text-[10px] font-medium text-slate-500">
                                <span className="font-bold text-[#4A0E17]">
                                  {tx.category}
                                </span>{" "}
                                • Transaction date: {formatDate(tx.date)}
                              </p>
                              <p
                                className="mt-1 text-[10px] font-bold text-slate-600"
                                title={
                                  tx.createdAt
                                    ? new Date(tx.createdAt).toISOString()
                                    : undefined
                                }
                              >
                                Posted: {formatPostedDateTime(tx.createdAt)} PHT
                              </p>
                              {tx.type === "expense" && tx.fundingFee && (
                                <p className="mt-1 text-[10px] font-bold text-amber-700">
                                  Funded from: {tx.fundingFee.title}
                                </p>
                              )}
                              {tx.type === "expense" && tx.fundingBorrowing && (
                                <p className="mt-1 text-[10px] font-bold text-violet-700">
                                  Funded from borrowed funds:{" "}
                                  {tx.fundingBorrowing.sourceName}
                                </p>
                              )}
                              {tx.type === "expense" && tx.reference && (
                                <p className="mt-1 text-[10px] font-medium text-slate-500">
                                  OR / Reference: {tx.reference}
                                </p>
                              )}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center justify-between gap-3 sm:justify-end">
                            <span className="text-sm font-black text-slate-800">
                              −₱{formatPeso(tx.amount)}
                            </span>
                            <span
                              className={`rounded-md border px-2.5 py-1 text-[9px] font-black ${
                                tx.status === "Approved" || !tx.status
                                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                                  : tx.status === "Pending"
                                    ? "border-amber-200 bg-amber-50 text-amber-800"
                                    : "border-rose-200 bg-rose-50 text-rose-800"
                              }`}
                            >
                              {tx.status || "Approved"}
                            </span>
                          </div>
                        </div>

                        {tx.type === "expense" && (
                          <div className="mt-3 flex flex-col gap-3 border-t border-slate-100 pt-3 sm:flex-row sm:items-end sm:justify-between">
                            <div className="space-y-2">
                              {tx.receiptImageUrl ? (
                                <a
                                  href={tx.receiptImageUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-[10px] font-black text-amber-800 hover:bg-amber-100"
                                >
                                  View receipt image
                                </a>
                              ) : tx.status !== "Rejected" ? (
                                <label className="inline-flex cursor-pointer rounded-lg border border-dashed border-amber-300 bg-amber-50/60 px-3 py-1.5 text-[10px] font-black text-amber-800 hover:bg-amber-100">
                                  Attach receipt
                                  <input
                                    type="file"
                                    accept="image/jpeg,image/png,image/webp"
                                    className="hidden"
                                    onChange={(event) => {
                                      handleAttachReceipt(
                                        tx,
                                        event.target.files?.[0],
                                      );
                                      event.target.value = "";
                                    }}
                                  />
                                </label>
                              ) : null}
                              {tx.reviewedAt && (
                                <div className="text-[10px] text-slate-500">
                                  <p className="font-bold">
                                    Reviewed by{" "}
                                    {tx.reviewedBy?.name || "Treasurer"} •{" "}
                                    {formatPostedDateTime(tx.reviewedAt)} PHT
                                  </p>
                                  {tx.reviewRemarks && (
                                    <p className="mt-1 rounded-lg bg-slate-50 px-2.5 py-2">
                                      Remarks: {tx.reviewRemarks}
                                    </p>
                                  )}
                                </div>
                              )}
                            </div>
                            {tx.status === "Pending" && (
                              <div className="flex shrink-0 items-center gap-2">
                                <span className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[9px] font-bold text-amber-800">
                                  Awaiting adviser approval
                                </span>
                                <button
                                  type="button"
                                  onClick={() => openEditExpenseModal(tx)}
                                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[10px] font-black text-slate-700 transition hover:bg-slate-50"
                                >
                                  Edit
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
                  {filteredTransactions.length > 0 && (
                    <div className="flex flex-col gap-2 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between">
                      <p>
                        Showing{" "}
                        <span className="font-bold text-slate-700">
                          {expenseRangeStart}
                        </span>{" "}
                        to{" "}
                        <span className="font-bold text-slate-700">
                          {expenseRangeEnd}
                        </span>{" "}
                        of{" "}
                        <span className="font-bold text-slate-700">
                          {filteredTransactions.length}
                        </span>{" "}
                        disbursement
                        {filteredTransactions.length === 1 ? "" : "s"}
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setExpensePage(
                              Math.max(1, currentExpensePage - 1),
                            )
                          }
                          disabled={currentExpensePage <= 1}
                          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          Previous
                        </button>
                        <span className="font-bold text-slate-700">
                          Page {currentExpensePage} of {totalExpensePages}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setExpensePage(
                              Math.min(
                                totalExpensePages,
                                currentExpensePage + 1,
                              ),
                            )
                          }
                          disabled={currentExpensePage >= totalExpensePages}
                          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          Next
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}

              {ledgerView === "balances" && (
                <>
              {/* DUES COLLECTION BALANCES */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-bold text-[#4A0E17]">
                      Dues Collection Balances
                    </h4>
                    <p className="mt-0.5 text-[10px] font-medium text-slate-500">
                      Available is collected minus expenses charged to the
                      collection and amounts lent out.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <span className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[10px] font-black text-slate-600">
                      Expected collections: ₱{formatPeso(totalExpected)}
                    </span>
                    <span className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[10px] font-black text-amber-800">
                      Still to collect: ₱{formatPeso(totalUncollected)}
                    </span>
                    <span className="rounded-lg border border-violet-200 bg-violet-50 px-2.5 py-1 text-[10px] font-black text-violet-700">
                      Borrowed funds available: ₱
                      {formatPeso(borrowedFundsAvailable)}
                    </span>
                  </div>
                </div>

                {feeDrives.length === 0 ? (
                  <p className="mt-3 rounded-xl border border-dashed border-slate-200 bg-white p-6 text-center text-[11px] font-semibold text-slate-400">
                    No dues collections yet.
                  </p>
                ) : (
                  <div className="mt-3 overflow-hidden rounded-xl border border-slate-200 bg-white">
                    <div className="divide-y divide-slate-100">
                      {feeDrives.map((fee) => {
                        const available = Number(fee.availableAmount || 0);
                        const borrowedAmount = Number(fee.borrowedAmount || 0);
                        const borrowedSpent = Number(fee.borrowedSpent || 0);
                        const borrowedAvailable = Number(
                          fee.borrowedAvailable || 0,
                        );
                        return (
                          <div key={fee._id} className="p-4">
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <p className="truncate text-xs font-bold text-slate-800">
                                  {fee.title}
                                </p>
                                <p className="mt-0.5 text-[9px] font-semibold text-slate-400">
                                  ₱{formatPeso(fee.amount)} per student
                                  {fee.treasurerArchived ? " · Archived" : ""}
                                </p>
                              </div>
                              <div className="shrink-0 text-right">
                                <p className="text-[8px] font-black uppercase tracking-wide text-slate-400">
                                  Available
                                </p>
                                <p
                                  className={`text-sm font-black ${
                                    available < 0
                                      ? "text-rose-700"
                                      : "text-emerald-700"
                                  }`}
                                >
                                  ₱{formatPeso(available)}
                                </p>
                              </div>
                            </div>
                            <div className="mt-2 grid grid-cols-2 gap-2 text-[10px] sm:grid-cols-4">
                              <div>
                                <p className="font-bold uppercase text-slate-400">
                                  Expected
                                </p>
                                <p className="mt-0.5 font-bold text-slate-700">
                                  ₱{formatPeso(fee.expectedCollection)}
                                </p>
                              </div>
                              <div>
                                <p className="font-bold uppercase text-slate-400">
                                  Collected
                                </p>
                                <p className="mt-0.5 font-bold text-emerald-700">
                                  ₱{formatPeso(fee.collectedAmount)}
                                </p>
                              </div>
                              <div>
                                <p className="font-bold uppercase text-slate-400">
                                  Spent
                                </p>
                                <p className="mt-0.5 font-bold text-slate-700">
                                  ₱{formatPeso(fee.postedExpenses)}
                                </p>
                              </div>
                              <div>
                                <p className="font-bold uppercase text-slate-400">
                                  Lent out
                                </p>
                                <p className="mt-0.5 font-bold text-slate-700">
                                  ₱{formatPeso(fee.outstandingBorrowings)}
                                </p>
                              </div>
                            </div>
                            {(borrowedAmount > 0 || borrowedSpent > 0) && (
                              <div className="mt-2 rounded-xl border border-violet-100 bg-violet-50/50 p-2.5">
                                <p className="text-[8px] font-black uppercase tracking-wide text-violet-500">
                                  Borrowed for this collection
                                </p>
                                <div className="mt-1 grid grid-cols-3 gap-2 text-[10px]">
                                  <div>
                                    <p className="font-bold uppercase text-violet-400">
                                      Borrowed
                                    </p>
                                    <p className="mt-0.5 font-bold text-slate-700">
                                      ₱{formatPeso(borrowedAmount)}
                                    </p>
                                  </div>
                                  <div>
                                    <p className="font-bold uppercase text-violet-400">
                                      Spent
                                    </p>
                                    <p className="mt-0.5 font-bold text-slate-700">
                                      ₱{formatPeso(borrowedSpent)}
                                    </p>
                                  </div>
                                  <div>
                                    <p className="font-bold uppercase text-violet-400">
                                      Available
                                    </p>
                                    <p
                                      className={`mt-0.5 font-bold ${
                                        borrowedAvailable > 0
                                          ? "text-violet-700"
                                          : "text-slate-700"
                                      }`}
                                    >
                                      ₱{formatPeso(borrowedAvailable)}
                                    </p>
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
                </>
              )}

              {ledgerView === "borrowings" && (
              <div className="space-y-4">
                <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
                  <div>
                    <h4 className="text-sm font-bold text-[#4A0E17]">
                      Fund Borrowings
                    </h4>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Borrowed funds are tracked as liabilities, separate from
                      collections and expenses.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2 text-[10px] font-bold">
                    <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-slate-600">
                      Outstanding: ₱{formatPeso(outstandingBorrowingsTotal)}
                    </span>
                    <span className="rounded-lg border border-violet-200 bg-violet-50 px-2.5 py-1 text-violet-700">
                      Available: ₱{formatPeso(borrowedFundsAvailable)}
                    </span>
                    <span className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-amber-800">
                      Due soon: {dueSoonBorrowings.length}
                    </span>
                    <span className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-rose-700">
                      Overdue: {overdueBorrowings.length}
                    </span>
                  </div>
                </div>

                {borrowings.length === 0 ? (
                  <div className="mt-3 rounded-2xl border border-dashed border-slate-200 p-8 text-center">
                    <p className="text-xs font-bold text-slate-700">
                      No fund borrowings yet
                    </p>
                    <p className="mt-1 text-[11px] text-slate-400">
                      An adopted resolution with a borrowed fund source will
                      appear here.
                    </p>
                  </div>
                ) : (
                  <div className="mt-3 space-y-3">
                    {borrowings.map((borrowing) => {
                      const balance = Number(borrowing.balance || 0);
                      const isPendingReceipt =
                        borrowing.status === "Pending receipt";
                      const isRepaid = borrowing.status === "Repaid";
                      const borrowingCharged = ledgerSourceTransactions
                        .filter(
                          (entry) =>
                            entry.type === "expense" &&
                            entry.status !== "Rejected" &&
                            String(
                              entry.fundingBorrowing?._id ||
                                entry.fundingBorrowing ||
                                "",
                            ) === String(borrowing._id),
                        )
                        .reduce(
                          (total, entry) =>
                            total + Number(entry.amount || 0),
                          0,
                        );
                      const borrowingAvailable = Math.max(
                        0,
                        balance - borrowingCharged,
                      );
                      const activityTitle = getBorrowingActivity(borrowing);
                      const borrowingPurpose = getBorrowingPurpose(borrowing);
                      const showActivity = Boolean(activityTitle);
                      const statusClass =
                        borrowing.status === "Repaid"
                          ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                          : borrowing.status === "Overdue"
                            ? "border-rose-200 bg-rose-50 text-rose-800"
                            : borrowing.status === "Partially repaid"
                              ? "border-blue-200 bg-blue-50 text-blue-800"
                              : borrowing.status === "Pending receipt"
                                ? "border-amber-200 bg-amber-50 text-amber-800"
                                : "border-emerald-200 bg-emerald-50 text-emerald-800";
                      return (
                        <div
                          key={borrowing._id}
                          className="rounded-2xl border border-violet-200 bg-violet-50/30 p-4"
                        >
                          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="truncate font-black text-slate-800">
                                  {borrowing.sourceName}
                                </p>
                                <span className="rounded-md border border-violet-200 bg-white px-1.5 py-0.5 text-[9px] font-bold text-violet-700">
                                  {borrowing.sourceType === "External"
                                    ? "Lender: External"
                                    : "Lender: Dues collection"}
                                </span>
                                <span
                                  className={`rounded-md border px-2 py-0.5 text-[9px] font-black ${statusClass}`}
                                >
                                  {borrowing.status}
                                </span>
                              </div>
                              <p className="mt-1 text-[10px] font-bold text-slate-700">
                                Borrowed for: {borrowingPurpose}
                              </p>
                              {showActivity && (
                                <p className="mt-0.5 text-[10px] font-medium text-slate-500">
                                  Activity: {activityTitle}
                                </p>
                              )}
                              <p className="mt-1 text-[10px] font-medium text-slate-500">
                                {borrowing.resolution?.title ||
                                  borrowing.resolution?.resolutionNumber ||
                                  "Resolution funding"}{" "}
                                • Due {formatDate(borrowing.dueDate)}
                              </p>
                              {borrowing.sourceReference && (
                                <p className="mt-1 text-[10px] font-medium text-slate-500">
                                  Reference: {borrowing.sourceReference}
                                </p>
                              )}
                            </div>
                            <div className="flex shrink-0 gap-2">
                              {isPendingReceipt && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleConfirmBorrowingReceipt(borrowing)
                                  }
                                  className="rounded-lg bg-amber-600 px-3 py-2 text-[10px] font-black text-white hover:bg-amber-700"
                                >
                                  Confirm receipt
                                </button>
                              )}
                              {!isPendingReceipt &&
                                !isRepaid &&
                                borrowingAvailable > 0 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openBorrowingExpenseModal(borrowing)
                                    }
                                    className="rounded-lg border border-violet-300 bg-white px-3 py-2 text-[10px] font-black text-violet-700 hover:bg-violet-50"
                                  >
                                    Record expense
                                  </button>
                                )}
                              {!isPendingReceipt && !isRepaid && balance > 0 && (
                                <button
                                  type="button"
                                  onClick={() => openRepaymentModal(borrowing)}
                                  className="rounded-lg bg-[#4A0E17] px-3 py-2 text-[10px] font-black text-white hover:bg-[#601520]"
                                >
                                  Record repayment
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                            <div className="rounded-xl border border-violet-100 bg-white px-3 py-2">
                              <p className="text-[8px] font-black uppercase tracking-wide text-slate-400">
                                Principal
                              </p>
                              <p className="mt-0.5 font-black text-slate-800">
                                ₱{formatPeso(borrowing.principal)}
                              </p>
                            </div>
                            <div className="rounded-xl border border-violet-100 bg-white px-3 py-2">
                              <p className="text-[8px] font-black uppercase tracking-wide text-slate-400">
                                Repaid
                              </p>
                              <p className="mt-0.5 font-black text-emerald-700">
                                ₱{formatPeso(borrowing.amountRepaid)}
                              </p>
                            </div>
                            <div className="rounded-xl border border-violet-100 bg-white px-3 py-2">
                              <p className="text-[8px] font-black uppercase tracking-wide text-slate-400">
                                Balance
                              </p>
                              <p className="mt-0.5 font-black text-[#4A0E17]">
                                ₱{formatPeso(balance)}
                              </p>
                            </div>
                            <div className="rounded-xl border border-violet-100 bg-white px-3 py-2">
                              <p className="text-[8px] font-black uppercase tracking-wide text-slate-400">
                                Received
                              </p>
                              <p className="mt-0.5 font-black text-slate-800">
                                {borrowing.receivedAt
                                  ? formatDate(borrowing.receivedAt)
                                  : "Not yet"}
                              </p>
                            </div>
                          </div>

                          {Array.isArray(borrowing.repayments) &&
                            borrowing.repayments.length > 0 && (
                              <div className="mt-3 rounded-xl border border-violet-100 bg-white px-3 py-2">
                                <p className="text-[8px] font-black uppercase tracking-wide text-slate-400">
                                  Repayment history
                                </p>
                                <ul className="mt-1 space-y-1">
                                  {borrowing.repayments.map((repayment) => (
                                    <li
                                      key={repayment._id}
                                      className="flex items-center justify-between gap-2 text-[10px] font-semibold text-slate-600"
                                    >
                                      <span className="min-w-0 truncate">
                                        {formatDateTimeShort(repayment.date)}
                                      </span>
                                      <span className="flex shrink-0 items-center gap-2">
                                        <span className="text-emerald-700">
                                          ₱{formatPeso(repayment.amount)}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            openEditRepaymentModal(
                                              borrowing,
                                              repayment,
                                            )
                                          }
                                          className="rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[9px] font-bold text-slate-500 transition hover:bg-slate-50 hover:text-slate-700"
                                        >
                                          Edit
                                        </button>
                                      </span>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
              )}
            </div>
          )}

          {/* TAB CONTENT 3: DUES COLLECTION */}
          {activeTab === "fees" && (
            <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-6">
              {/* Header */}
              <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <h3 className="text-base font-bold text-[#4A0E17]">
                    Organization Dues Collection
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Dues are initiated by the Organization President and
                    finalized after Faculty Adviser approval. This workspace is
                    read-only for the treasurer.
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsMasterListOpen(true)}
                    className="rounded-xl bg-[#4A0E17] px-4 py-2.5 text-xs font-bold text-white transition-colors hover:bg-[#601520] cursor-pointer"
                  >
                    Master List
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsEWalletModalOpen(true)}
                    className="rounded-xl border border-[#4A0E17]/30 bg-white px-4 py-2.5 text-xs font-bold text-[#4A0E17] transition-colors hover:bg-[#4A0E17]/5 cursor-pointer"
                  >
                    Set E-Wallet Number
                  </button>
                </div>
              </div>

              {/* View Tabs */}
              <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50/80 p-2 sm:flex-row sm:items-center sm:justify-between">
                <div
                  className="inline-flex rounded-lg bg-slate-200/70 p-1"
                  role="tablist"
                  aria-label="Dues collection status"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={feeView === "active"}
                    onClick={() => setFeeView("active")}
                    className={`rounded-md px-4 py-2 text-xs font-black transition-all ${
                      feeView === "active"
                        ? "bg-white text-[#4A0E17] shadow-sm"
                        : "text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    Active{" "}
                    <span className="ml-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] text-emerald-700">
                      {activeFeeDrives.length}
                    </span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={feeView === "archived"}
                    onClick={() => setFeeView("archived")}
                    className={`rounded-md px-4 py-2 text-xs font-black transition-all ${
                      feeView === "archived"
                        ? "bg-white text-[#4A0E17] shadow-sm"
                        : "text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    Archive{" "}
                    <span className="ml-1 rounded-full bg-slate-200 px-2 py-0.5 text-[10px] text-slate-600">
                      {archivedFeeDrives.length}
                    </span>
                  </button>
                </div>
                <p className="px-2 text-[11px] font-medium text-slate-500">
                  {feeView === "active"
                    ? "Current collections accepting payments"
                    : "Completed and past collections kept for records"}
                </p>
              </div>

              {/* Empty State */}
              {visibleFeeDrives.length === 0 ? (
                <div className="border border-dashed border-slate-200 rounded-2xl p-12 text-center space-y-2">
                  <p className="text-xs font-bold text-slate-700">
                    {feeView === "archived"
                      ? "Archive is empty"
                      : "No active dues collections"}
                  </p>
                  <p className="text-xs text-slate-400">
                    {feeView === "archived"
                      ? "Archived collections will appear here once the president archives them."
                      : "The Organization President has not published a finalized dues collection yet."}
                  </p>
                </div>
              ) : (
                /* Collection Cards Grid */
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 items-start">
                  {visibleFeeDrives.map((fee, idx) => {
                    const feeId = String(
                      fee._id ?? fee.id ?? `${feeView}-${idx}`,
                    );
                    const isSelected = selectedArchivedFeeIds.includes(feeId);
                    return (
                      <FeeCard
                        key={feeId}
                        fee={fee}
                        feeId={feeId}
                        isSelected={isSelected}
                        isExpanded={expandedFeeIds.has(feeId)}
                        toggleFeeDetails={toggleFeeDetails}
                        toggleArchivedFeeSelection={toggleArchivedFeeSelection}
                        setSelectedFee={openFeeLedger}
                        openEditFeeModal={openEditFeeModal}
                        handleArchiveFee={handleArchiveFee}
                        handleRestoreFee={handleRestoreFee}
                        handleDeleteFee={handleDeleteFee}
                        onViewRejection={setRejectionFee}
                        readOnly
                      />
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* MODAL: SET E-WALLET NUMBER */}
          {isEWalletModalOpen && (
            <div className="modal-backdrop">
              <div className="modal-panel max-w-md p-5 sm:p-6 space-y-5">
                <div className="border-b border-slate-100 pb-3 flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-bold text-[#4A0E17]">
                      Set E-Wallet Number
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Members send e-money dues payments to these channels.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsEWalletModalOpen(false)}
                    className="text-slate-400 hover:text-[#4A0E17] text-sm font-bold cursor-pointer"
                  >
                    ✕
                  </button>
                </div>
                <EWalletSettings
                  org={
                    currentOrg && typeof currentOrg === "object"
                      ? currentOrg
                      : null
                  }
                />
                <div className="pt-1 flex items-center justify-end border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setIsEWalletModalOpen(false)}
                    className="px-4 py-2.5 border border-[#4A0E17]/30 bg-white rounded-xl text-[#4A0E17] hover:bg-[#4A0E17]/5 transition-colors cursor-pointer font-semibold text-xs"
                  >
                    Done
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB CONTENT 4: PAYMENT VERIFICATION */}
          {activeTab === "payments" && (
            <div className="space-y-4 bg-white p-6 border border-slate-200/80 shadow-xs">
              <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-base font-extrabold text-[#4A0E17]">
                    Payment verification
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    Verify GCash statements or record cash received in person.
                  </p>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <button
                    type="button"
                    onClick={() => setIsCashPaymentModalOpen(true)}
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#4A0E17] bg-white px-4 py-2.5 text-xs font-bold text-[#4A0E17] hover:bg-rose-50"
                  >
                    <PlusIcon className="h-4 w-4" />
                    Record cash payment
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setStatementModalKey((current) => current + 1);
                      setIsStatementModalOpen(true);
                    }}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#4A0E17] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#601520]"
                  >
                    <FileTextIcon className="h-4 w-4" />
                    Verify statement
                  </button>
                </div>
              </div>
              <TreasurerPaymentAudit
                key={paymentAuditKey}
                academicPeriodKey={`${activePeriod.academicYear}:${activePeriod.semester}`}
              />
            </div>
          )}

          {/* TAB CONTENT 5: BUDGET ALLOCATIONS */}
          {activeTab === "reports" && (
            <TreasurerReports
              orgName={orgName}
              organization={currentOrg}
              activePeriod={activePeriod}
              transactions={transactions}
              fees={feeDrives}
              borrowings={borrowings}
              currentUser={currentUser}
              roster={organizationRoster}
              planStatus={planStatus}
            />
          )}

          {activeTab === "budgets" && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs space-y-6">
                <div className="border-b border-slate-100 pb-3">
                  <h3 className="text-base font-bold text-[#4A0E17]">
                    Organization Plan Budget
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Budget lines come from the approved Organization Plan
                    projects for the current academic year.
                  </p>
                </div>

                {!planStatus.approved || !planDocument ? (
                  <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-6 text-center">
                    <p className="text-xs font-bold text-slate-600">
                      No approved Organization Plan for AY{" "}
                      {planStatus.academicYear || activePeriod.academicYear} yet.
                    </p>
                    <p className="mt-1 text-[11px] text-slate-400">
                      The budget tracker activates once the plan is fully
                      approved.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
                      <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                        <p className="text-[9px] font-bold uppercase text-slate-400">
                          Total budget
                        </p>
                        <p className="mt-1 text-sm font-black text-[#4A0E17]">
                          ₱{formatPeso(planTotalBudget)}
                        </p>
                      </div>
                      <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                        <p className="text-[9px] font-bold uppercase text-slate-400">
                          Disbursements
                        </p>
                        <p className="mt-1 text-sm font-black text-slate-800">
                          ₱{formatPeso(planSpent)}
                        </p>
                      </div>
                      <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                        <p className="text-[9px] font-bold uppercase text-slate-400">
                          Remaining
                        </p>
                        <p
                          className={`mt-1 text-sm font-black ${
                            planRemaining > 0
                              ? "text-emerald-700"
                              : "text-rose-700"
                          }`}
                        >
                          ₱{formatPeso(planRemaining)}
                        </p>
                      </div>
                      <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                        <p className="text-[9px] font-bold uppercase text-slate-400">
                          Utilization
                        </p>
                        <p className="mt-1 text-sm font-black text-[#7A610D]">
                          {planUtilization}%
                        </p>
                      </div>
                    </div>

                    <div className="space-y-2 bg-slate-50/60 p-4 rounded-xl border border-slate-200/60">
                      <div className="flex justify-between font-bold">
                        <span className="text-slate-800">
                          Budget utilization
                        </span>
                        <span className="text-[#4A0E17]">
                          ₱{formatPeso(planSpent)} / ₱
                          {formatPeso(planTotalBudget)}
                        </span>
                      </div>
                      <div className="w-full h-2.5 bg-slate-200/80 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${
                            planUtilization >= 100
                              ? "bg-rose-600"
                              : "bg-[#4A0E17]"
                          }`}
                          style={{ width: `${planUtilization}%` }}
                        ></div>
                      </div>
                      <p className="text-[10px] text-slate-400 text-right">
                        {planUtilization}% utilized
                      </p>
                    </div>

                    <div className="space-y-2">
                      <p className="text-[10px] font-black uppercase tracking-wide text-slate-400">
                        Plan projects ({planProjects.length})
                      </p>
                      {planProjects.length === 0 ? (
                        <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-4 text-center text-[11px] font-semibold text-slate-400">
                          The approved plan has no projects.
                        </p>
                      ) : (
                        <div className="overflow-hidden rounded-xl border border-slate-200">
                          <div className="divide-y divide-slate-100">
                            {planProjects.map((project, index) => {
                              const titleLine = String(
                                project.title || "",
                              ).split("\n")[0];
                              return (
                                <div
                                  key={project._id || index}
                                  className="flex items-start justify-between gap-3 px-3 py-2.5"
                                >
                                  <div className="min-w-0">
                                    <p className="truncate text-xs font-bold text-slate-800">
                                      {project.programService || titleLine}
                                    </p>
                                    {project.programService && titleLine && (
                                      <p className="mt-0.5 truncate text-[10px] text-slate-400">
                                        {titleLine}
                                      </p>
                                    )}
                                  </div>
                                  <p className="shrink-0 text-xs font-black text-[#4A0E17]">
                                    ₱{formatPeso(getPlanProjectBudget(project))}
                                  </p>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                      <p className="text-[10px] text-slate-400">
                        Per-project utilization follows once expenses are
                        tagged to plan projects.
                      </p>
                    </div>
                  </>
                )}
              </div>

              <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs space-y-4">
                <div className="flex items-center gap-2 text-[#4A0E17] font-bold text-sm">
                  <FileTextIcon />
                  <span>Liquidation Guidelines</span>
                </div>
                <p className="text-slate-600 text-xs leading-relaxed">
                  All expense claims require official receipts (OR) and must be
                  vetted by the Treasurer before submiting to the Org Adviser &
                  OVPSAS.
                </p>
              </div>
            </div>
          )}

          {activeTab === "meetings" && <MeetingList />}

          {activeTab === "activity-plan" && (
            <OrganizationDocumentWorkspace
              documentType="Activity Plan"
              canSubmit={false}
              academicPeriodKey={`${activePeriod.academicYear}:${activePeriod.semester}`}
            />
          )}
        </main>
      </div>

      {isCashPaymentModalOpen && (
        <CashPaymentModal
          fees={feeDrives}
          roster={organizationRoster}
          onClose={() => setIsCashPaymentModalOpen(false)}
          onRecorded={(result) => {
            setIsCashPaymentModalOpen(false);
            setPaymentAuditKey((current) => current + 1);
            refreshFeeDrives();
            const count = Number(result?.count) || 1;
            showToast(
              count > 1
                ? `${count} cash payments recorded and verified.`
                : "Cash payment recorded and verified.",
              "success",
            );
          }}
        />
      )}

      {/* DYNAMIC FEE MODAL */}
      <StatementUploadModal
        key={statementModalKey}
        isOpen={isStatementModalOpen}
        onClose={() => setIsStatementModalOpen(false)}
        onComplete={() => {
          setPaymentAuditKey((current) => current + 1);
          refreshFeeDrives();
        }}
      />

      <FeeModal
        isOpen={isFeeModalOpen}
        onClose={() => {
          setIsFeeModalOpen(false);
          setEditingFee(null);
        }}
        onSubmitSuccess={(savedFee) => {
          if (editingFee) {
            setFeeDrives((previous) =>
              previous.map((fee) =>
                fee._id === savedFee._id ? savedFee : fee,
              ),
            );
            setIsFeeModalOpen(false);
            setEditingFee(null);
            setActiveTab("fees");
          } else {
            handleFeeCreated(savedFee);
          }
          refreshFeeDrives();
        }}
        fee={editingFee}
        org={
          currentOrg && typeof currentOrg === "object"
            ? { ...currentOrg, academicPeriod: activePeriod }
            : { _id: orgId, academicPeriod: activePeriod }
        }
        user={currentUser}
        roster={organizationRoster}
      />

      {rejectionFee && (
        <DuesRejectionModal
          fee={rejectionFee}
          onClose={() => setRejectionFee(null)}
        />
      )}

      {isMasterListOpen && (
        <DuesMasterListModal
          isOpen={isMasterListOpen}
          fees={feeDrives}
          activePeriod={activePeriod}
          onClose={() => setIsMasterListOpen(false)}
        />
      )}

      {selectedFee && (
        <div className="modal-backdrop">
          <div className="modal-panel max-w-3xl p-0 overflow-hidden">
            <div className="bg-[#4A0E17] p-5 text-white sm:p-6">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-[10px] font-black uppercase tracking-[0.18em] text-[#D4AF37]">
                    Collection member ledger
                  </p>
                  <h3 className="mt-1 text-xl font-black">
                    {selectedFee.title}
                  </h3>
                  <p className="mt-1 text-xs text-rose-100/70">
                    {selectedFee.targetYearLevel === "All"
                      ? "All Students"
                      : selectedFee.targetYearLevel}{" "}
                    • ₱{formatPeso(selectedFee.amount)} per student
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedFee(null)}
                  className="rounded-lg bg-white/10 px-3 py-2 text-xs font-black hover:bg-white/20"
                >
                  ✕
                </button>
              </div>
              <div className="mt-5 grid grid-cols-3 gap-3">
                <div className="rounded-xl bg-white/10 p-3">
                  <p className="text-[9px] font-bold uppercase text-rose-100/60">
                    Expected
                  </p>
                  <p className="mt-1 font-black">
                    ₱
                    {Number(selectedFee.expectedCollection || 0).toLocaleString(
                      "en-PH",
                    )}
                  </p>
                </div>
                <div className="rounded-xl bg-emerald-500/20 p-3">
                  <p className="text-[9px] font-bold uppercase text-emerald-100/70">
                    Collected
                  </p>
                  <p className="mt-1 font-black">
                    ₱
                    {Number(selectedFee.collectedAmount || 0).toLocaleString(
                      "en-PH",
                    )}
                  </p>
                </div>
                <div className="rounded-xl bg-amber-400/20 p-3">
                  <p className="text-[9px] font-bold uppercase text-amber-100/70">
                    Remaining
                  </p>
                  <p className="mt-1 font-black">
                    ₱
                    {Number(selectedFee.remainingAmount || 0).toLocaleString(
                      "en-PH",
                    )}
                  </p>
                </div>
              </div>
            </div>
            <div className="border-b border-slate-100 bg-white px-4 py-3 sm:px-6">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div
                  className="inline-flex rounded-lg bg-slate-100 p-1"
                  role="tablist"
                  aria-label="Student payment status filter"
                >
                  {[
                    { id: "all", label: "All", count: selectedFeeMembers.length },
                    { id: "paid", label: "Paid", count: selectedFeePaidCount },
                    {
                      id: "unpaid",
                      label: "Unpaid",
                      count: selectedFeeUnpaidCount,
                    },
                  ].map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      role="tab"
                      aria-selected={selectedFeeMemberFilter === option.id}
                      onClick={() => setSelectedFeeMemberFilter(option.id)}
                      className={`rounded-md px-2.5 py-1.5 text-[10px] font-black transition-all ${
                        selectedFeeMemberFilter === option.id
                          ? "bg-white text-[#4A0E17] shadow-sm"
                          : "text-slate-500 hover:text-slate-800"
                      }`}
                    >
                      {option.label} ({option.count})
                    </button>
                  ))}
                </div>
                <input
                  type="search"
                  value={selectedFeeMemberSearch}
                  onChange={(event) =>
                    setSelectedFeeMemberSearch(event.target.value)
                  }
                  placeholder="Search student name or ID..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-800 outline-none transition-all focus:border-[#4A0E17] focus:ring-1 focus:ring-[#4A0E17] sm:w-64"
                />
              </div>
            </div>
            <div className="max-h-[55vh] overflow-y-auto p-4 sm:p-6">
              {filteredSelectedFeeMembers.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-400">
                  {selectedFeeMembers.length === 0
                    ? "No target members for this collection."
                    : selectedFeeMemberQuery
                      ? "No students match your search."
                      : selectedFeeMemberFilter === "paid"
                        ? "No paid students yet."
                        : selectedFeeMemberFilter === "unpaid"
                          ? "All targeted students have paid."
                          : "No students to show."}
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredSelectedFeeMembers.map((member) => (
                  <div
                    key={member.member || member.student || member.email}
                    className="flex flex-col gap-2 rounded-xl border border-slate-200 p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-black text-slate-800">
                        {member.name}
                      </p>
                      <p className="truncate text-[11px] text-slate-500">
                        {member.studentIdNumber || "No student ID"} •{" "}
                        {member.program} {member.section} • {member.yearLevel}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full border px-3 py-1 text-[10px] font-black ${member.paymentStatus === "VERIFIED" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : member.paymentStatus === "PENDING_MANUAL_REVIEW" ? "border-amber-200 bg-amber-50 text-amber-700" : "border-slate-200 bg-slate-100 text-slate-600"}`}
                    >
                      {member.paymentStatus === "VERIFIED"
                        ? `Paid • ${member.paymentMethod}`
                        : member.paymentStatus === "PENDING_MANUAL_REVIEW"
                          ? "Pending"
                          : "Unpaid"}
                    </span>
                  </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* BORROWING REPAYMENT MODAL */}
      {repaymentBorrowing && (
        <div className="modal-backdrop">
          <div className="modal-panel max-h-[92vh] max-w-lg overflow-hidden p-0">
            <div className="bg-[#4A0E17] px-5 py-5 text-white sm:px-7">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-[9px] font-black uppercase tracking-[0.2em] text-[#D4AF37]">
                    Fund Borrowing
                  </p>
                  <h3 className="mt-1 text-lg font-black">
                    {repaymentEditing ? "Edit repayment" : "Record repayment"}
                  </h3>
                  <p className="mt-1 text-[11px] text-rose-100/80">
                    {repaymentBorrowing.sourceName}
                  </p>
                  <p className="mt-1 text-[11px] font-bold text-white">
                    Borrowed for: {getBorrowingPurpose(repaymentBorrowing)}
                  </p>
                  {getBorrowingActivity(repaymentBorrowing) && (
                    <p className="mt-0.5 text-[10px] text-rose-100/70">
                      Activity: {getBorrowingActivity(repaymentBorrowing)}
                    </p>
                  )}
                  {repaymentEditing && (
                    <p className="mt-1 text-[10px] text-rose-100/70">
                      Recorded: {formatDateTimeShort(repaymentEditing.date)}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={closeRepaymentModal}
                  className="rounded-lg bg-white/10 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-white/20"
                >
                  ✕
                </button>
              </div>
            </div>
            <form
              onSubmit={handleRepaymentSubmit}
              className="space-y-4 px-5 py-5 sm:px-7"
            >
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                  <p className="text-[8px] font-black uppercase tracking-wide text-slate-400">
                    Principal
                  </p>
                  <p className="mt-0.5 font-black text-slate-800">
                    ₱{formatPeso(repaymentBorrowing.principal)}
                  </p>
                </div>
                <div className="rounded-xl border border-violet-200 bg-violet-50 px-3 py-2">
                  <p className="text-[8px] font-black uppercase tracking-wide text-violet-500">
                    {repaymentEditing
                      ? "Current remaining balance"
                      : "Remaining balance"}
                  </p>
                  <p className="mt-0.5 font-black text-[#4A0E17]">
                    ₱{formatPeso(repaymentBorrowing.balance)}
                  </p>
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[11px] font-bold text-slate-700">
                    Repayment amount <span className="text-rose-600">*</span>
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setRepaymentForm((current) => ({
                        ...current,
                        amount: formatAmountInput(
                          repaymentMaxAmount.toFixed(2),
                        ),
                      }))
                    }
                    disabled={repaymentMaxAmount <= 0}
                    className="rounded-md border border-[#4A0E17]/20 bg-white px-2 py-0.5 text-[9px] font-black uppercase tracking-wide text-[#4A0E17] transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    All
                  </button>
                </div>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  value={repaymentForm.amount}
                  onChange={(event) =>
                    setRepaymentForm((current) => ({
                      ...current,
                      amount: formatAmountInput(event.target.value),
                    }))
                  }
                  placeholder="0.00"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 font-bold outline-none transition focus:border-[#4A0E17] focus:ring-2 focus:ring-[#4A0E17]/10"
                />
                <p className="mt-1 text-[9px] font-medium text-slate-400">
                  Maximum for this repayment: ₱
                  {formatPeso(repaymentMaxAmount)}
                </p>
              </div>
              <label className="block text-[11px] font-bold text-slate-700">
                Notes{" "}
                <span className="font-normal text-slate-400">(optional)</span>
                <input
                  type="text"
                  value={repaymentForm.notes}
                  maxLength={500}
                  onChange={(event) =>
                    setRepaymentForm((current) => ({
                      ...current,
                      notes: event.target.value,
                    }))
                  }
                  placeholder="Reference or remarks"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 outline-none transition focus:border-[#4A0E17] focus:ring-2 focus:ring-[#4A0E17]/10"
                />
              </label>
              <p className="rounded-xl border border-violet-100 bg-violet-50/60 px-3 py-2 text-[10px] font-semibold text-violet-700">
                {repaymentEditing
                  ? "The original recorded date and time stay unchanged."
                  : "The current date and time will be recorded automatically."}{" "}
                Repayments reduce the borrowing balance and restore the lender
                dues collection when applicable.
              </p>
              <div className="flex flex-col-reverse gap-2 border-t border-slate-200 pt-4 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={closeRepaymentModal}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 font-bold text-slate-600 transition hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isRecordingRepayment}
                  className="rounded-xl bg-[#4A0E17] px-5 py-2.5 font-black text-white shadow-sm transition hover:bg-[#601520] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isRecordingRepayment
                    ? repaymentEditing
                      ? "Saving..."
                      : "Recording..."
                    : repaymentEditing
                      ? "Save changes"
                      : "Record repayment"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DYNAMIC RECORD TRANSACTION MODAL */}
      {isTransactionModalOpen && (
        <div className="modal-backdrop">
          <div className="modal-panel max-h-[92vh] max-w-2xl overflow-hidden p-0">
            <div className="bg-[#4A0E17] px-5 py-5 text-white sm:px-7">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/10 text-[#D4AF37] ring-1 ring-white/15">
                    <WalletIcon className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-[9px] font-black uppercase tracking-[0.2em] text-[#D4AF37]">
                      Treasury Ledger
                    </p>
                    <h3 className="mt-0.5 text-lg font-black">
                      {editingExpense ? "Edit Expense" : "Record Expense"}
                    </h3>
                    <p className="mt-0.5 text-[11px] text-rose-100/70">
                      {editingExpense
                        ? "Update the expense details. Saving sends it back to adviser review."
                        : "Log an organization disbursement with its OR number and official receipt."}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={closeTransactionModal}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/10 text-xs font-black text-white transition hover:bg-white/20"
                  aria-label="Close expense modal"
                >
                  ✕
                </button>
              </div>
            </div>

            <form
              onSubmit={handleTransactionSubmit}
              className="max-h-[calc(92vh-108px)] overflow-y-auto text-xs"
            >
              <div className="space-y-5 p-5 sm:p-7">
                <section>
                    <div className="space-y-3">
                      <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4">
                        <p className="font-black text-amber-950">
                          Funding source
                        </p>
                        <p className="mt-0.5 text-[10px] text-amber-800/80">
                          Choose the fund that will cover this disbursement.
                        </p>
                        {transactionForm.fundingBorrowingId ? (
                          <div className="mt-3 rounded-xl border border-amber-200 bg-white p-3">
                            <p className="text-[8px] font-black uppercase tracking-wide text-amber-700">
                              Borrowed funds
                            </p>
                            <p className="mt-1 text-sm font-black text-slate-800">
                              {selectedFundingBorrowing?.sourceName ||
                                "Borrowing"}
                            </p>
                            <p className="mt-0.5 text-[10px] font-semibold text-slate-500">
                              Borrowed for:{" "}
                              {selectedFundingBorrowing
                                ? getBorrowingPurpose(selectedFundingBorrowing)
                                : "Organization funds"}
                            </p>
                            <p className="mt-1 text-[10px] font-bold text-amber-800">
                              Maximum available: ₱
                              {formatPeso(selectedBorrowingAvailable)}
                            </p>
                          </div>
                        ) : (
                          <>
                            <label className="mt-3 mb-1.5 block font-bold text-slate-700">
                              Collected dues source{" "}
                              <span className="text-rose-600">*</span>
                            </label>
                            <select
                              required
                              value={transactionForm.fundingFeeId}
                              onChange={(e) =>
                                setTransactionForm((current) => ({
                                  ...current,
                                  fundingFeeId: e.target.value,
                                }))
                              }
                              className="w-full rounded-xl border border-amber-200 bg-white px-3 py-3 font-bold text-slate-800 outline-none transition focus:border-amber-500 focus:ring-2 focus:ring-amber-500/10"
                            >
                              <option value="">Select collected dues</option>
                              {activeFeeDrives
                                .filter(
                                  (fee) =>
                                    Number(fee.availableAmount || 0) > 0 ||
                                    String(fee._id) ===
                                      String(transactionForm.fundingFeeId),
                                )
                                .map((fee) => (
                                  <option key={fee._id} value={fee._id}>
                                    {fee.title} · ₱
                                    {formatPeso(fee.availableAmount)} available
                                  </option>
                                ))}
                            </select>
                            {selectedFundingFee && (
                              <p className="mt-1 text-[9px] font-medium text-amber-800/80">
                                Maximum available from this collection: ₱
                                {formatPeso(selectedFundingFeeAvailable)}
                              </p>
                            )}
                          </>
                        )}
                      </div>
                      <div>
                        <label className="mb-1.5 block font-bold text-slate-700">
                          Title / Particulars{" "}
                          <span className="text-rose-600">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          placeholder="General Assembly Refreshments"
                          value={transactionForm.title}
                          onChange={(e) =>
                            setTransactionForm({
                              ...transactionForm,
                              title: capitalizeTitle(e.target.value),
                            })
                          }
                          className="w-full rounded-xl border border-slate-200 px-3 py-2.5 outline-none transition focus:border-[#4A0E17] focus:ring-2 focus:ring-[#4A0E17]/10 read-only:bg-slate-50 read-only:text-slate-500"
                        />
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label className="mb-1.5 block font-bold text-slate-700">
                            Category
                          </label>
                          <select
                            value={transactionForm.category}
                            onChange={(e) =>
                              setTransactionForm({
                                ...transactionForm,
                                category: e.target.value,
                              })
                            }
                            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 font-medium outline-none transition focus:border-[#4A0E17] disabled:bg-slate-50 disabled:text-slate-500"
                          >
                            <option value="Events & Logistics">
                              Events & Logistics
                            </option>
                            <option value="Operational Supplies">
                              Operational Supplies
                            </option>
                            <option value="Membership Dues">
                              Membership Dues
                            </option>
                            <option value="Sponsorship">Sponsorship</option>
                          </select>
                        </div>
                        <div>
                          <label className="mb-1.5 block font-bold text-slate-700">
                            Amount to Post (₱){" "}
                            <span className="text-rose-600">*</span>
                          </label>
                          <input
                            type="text"
                            inputMode="decimal"
                            required
                            placeholder="0.00"
                            value={transactionForm.amount}
                            onChange={(e) =>
                              setTransactionForm({
                                ...transactionForm,
                                amount: formatAmountInput(e.target.value),
                              })
                            }
                            className="w-full rounded-xl border border-slate-200 px-3 py-2.5 font-bold outline-none transition focus:border-[#4A0E17] focus:ring-2 focus:ring-[#4A0E17]/10"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label className="mb-1.5 block font-bold text-slate-700">
                            Reference / OR No.{" "}
                            <span className="text-rose-600">*</span>
                          </label>
                          <input
                            type="text"
                            required
                            placeholder="OR-9901"
                            value={transactionForm.reference}
                            onChange={(e) =>
                              setTransactionForm({
                                ...transactionForm,
                                reference: e.target.value,
                              })
                            }
                            className="w-full rounded-xl border border-slate-200 px-3 py-2.5 outline-none transition focus:border-[#4A0E17] focus:ring-2 focus:ring-[#4A0E17]/10"
                          />
                          <p className="mt-1 text-[9px] text-slate-400">
                            {editingExpense
                              ? "Enter the OR number tied to this expense."
                              : "Enter the OR number issued for this disbursement."}
                          </p>
                        </div>
                        <div>
                          <label className="mb-1.5 block font-bold text-slate-700">
                            Receipt image{" "}
                            {!editingExpense?.receiptImageUrl && (
                              <span className="text-rose-600">*</span>
                            )}
                          </label>
                          <input
                            type="file"
                            required={!editingExpense?.receiptImageUrl}
                            accept="image/jpeg,image/png,image/webp"
                            onChange={(e) =>
                              setTransactionForm({
                                ...transactionForm,
                                receipt: e.target.files?.[0] || null,
                              })
                            }
                            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-[10px] outline-none file:mr-2 file:rounded-lg file:border-0 file:bg-rose-50 file:px-2 file:py-1 file:font-bold file:text-[#4A0E17]"
                          />
                          <p className="mt-1 text-[9px] text-slate-400">
                            {editingExpense?.receiptImageUrl
                              ? "The current receipt is kept unless you upload a new image."
                              : "Attach the official receipt image for this disbursement."}
                          </p>
                        </div>
                      </div>

                      <p className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-[10px] font-semibold text-slate-500">
                        {editingExpense
                          ? "The original recorded date and time stay unchanged."
                          : "The current date and time will be recorded automatically."}
                      </p>
                    </div>
                  </section>
              </div>

              <div className="sticky bottom-0 flex flex-col-reverse gap-2 border-t border-slate-200 bg-white/95 px-5 py-4 backdrop-blur sm:flex-row sm:items-center sm:justify-between sm:px-7">
                <p className="text-center text-[9px] text-slate-400 sm:text-left">
                  Expenses are saved to the official organization ledger.
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={closeTransactionModal}
                    className="flex-1 rounded-xl border border-slate-200 bg-white px-4 py-2.5 font-bold text-slate-600 transition hover:bg-slate-50 sm:flex-none"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={
                      isSubmitting ||
                      !(
                        transactionForm.fundingFeeId ||
                        transactionForm.fundingBorrowingId
                      )
                    }
                    className="flex-1 rounded-xl bg-[#4A0E17] px-5 py-2.5 font-black text-white shadow-sm transition hover:bg-[#601520] disabled:cursor-not-allowed disabled:opacity-50 sm:flex-none"
                  >
                    {isSubmitting
                      ? editingExpense
                        ? "Saving Changes..."
                        : "Saving Expense..."
                      : editingExpense
                        ? "Save Changes"
                        : "Save Expense"}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
