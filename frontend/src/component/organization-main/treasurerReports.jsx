import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, FileText, LoaderCircle, Printer } from "lucide-react";
import API from "../../api/axios";
import { useToast } from "../../util/toastContext";
import { useRealtimeRefresh } from "../../util/useRealtimeRefresh";
import { useAcademicPeriods } from "../../util/useAcademicPeriods";
import { useActivePeriodSync } from "../../util/useActivePeriodSync";
import { formatPeso } from "../../util/formatCurrency";
import { buildMasterListPdf } from "../../util/treasurerReportPdf";
import {
  ACADEMIC_PERIOD_SEMESTERS,
  ACADEMIC_SEMESTER_RANK,
  getPeriodState,
  isPeriodReadOnly,
} from "../../util/academicPeriod";
import {
  getPaymentAllocationAmount,
} from "../../util/paymentAllocations";

const REPORT_TYPES = [
  { id: "summary", label: "Financial Summary" },
  { id: "master", label: "Dues Master List" },
  { id: "liquidation", label: "Liquidation Report" },
  { id: "budget", label: "Budget Allocation Report" },
  { id: "ledger", label: "Financial Ledger" },
];

const REPORT_SLUGS = {
  summary: "Financial-Summary",
  master: "Dues-Master-List",
  liquidation: "Liquidation-Report",
  budget: "Budget-Allocation",
  ledger: "Financial-Ledger",
};

const MASTER_STATUS_ORDER = { unpaid: 0, pending: 1, paid: 2 };

const getMemberState = (member) => {
  if (member?.paymentStatus === "VERIFIED") return "paid";
  if (member?.paymentStatus === "PENDING_MANUAL_REVIEW") return "pending";
  return "unpaid";
};

const formatDate = (value) => {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleDateString("en-PH", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
};

const formatDateTime = (value) => {
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString("en-PH", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
};

const toCsvCell = (value) => {
  const text = String(value ?? "");
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

const downloadCsv = (filename, rows) => {
  const csv = rows.map((row) => row.map(toCsvCell).join(",")).join("\r\n");
  const blob = new Blob([`\uFEFF${csv}`], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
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

const getFundingLabel = (transaction) =>
  transaction?.fundingFee?.title ||
  transaction?.fundingBorrowing?.sourceName ||
  "Unassigned";

const COLLEGE_ADDRESS = "Panfilo M. Manguerra Sr. Rd., Tanza, Boac, Marinduque";

const normalizeLetterheadText = (value) =>
  String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

// Mirrors the clearance letterhead so non-CICS organizations only print the
// MarSU seal on the left instead of borrowing the CICS seal.
const isCicsOrganization = (organization) => {
  const acronym = normalizeLetterheadText(organization?.acronym);
  const college = normalizeLetterheadText(organization?.college);
  const name = normalizeLetterheadText(organization?.name);

  return (
    acronym === "cicsso" ||
    college.includes("information and computing") ||
    name.includes("information and computing") ||
    college === "cics" ||
    name.includes("cicsso")
  );
};

const PaperHeader = ({
  organization,
  orgName,
  activePeriod,
  title,
  generatedAt,
}) => {
  const college = String(organization?.college || "").trim();
  const acronym = String(organization?.acronym || "").trim().toUpperCase();
  const displayName = String(
    organization?.name || orgName || "Student Organization",
  ).trim();
  const orgLine =
    acronym && !displayName.toUpperCase().includes(acronym)
      ? `${displayName} (${acronym})`
      : displayName;

  const leftLogos = isCicsOrganization(organization)
    ? [
        { src: "/marsu.png", alt: "Marinduque State University seal" },
        {
          src: "/cics.png",
          alt: "College of Information and Computing Sciences seal",
        },
      ]
    : [{ src: "/marsu.png", alt: "Marinduque State University seal" }];

  return (
    <div className="border-b-2 border-[#4A0E17] pb-3">
      <div className="grid grid-cols-[auto_1fr_auto] items-center gap-3">
        <div className="flex shrink-0 items-center gap-1.5">
          {leftLogos.map((logo) => (
            <img
              key={logo.src}
              src={logo.src}
              alt={logo.alt}
              className="h-[14mm] w-[14mm] object-contain"
            />
          ))}
        </div>

        <div className="min-w-0 text-center font-serif leading-tight text-slate-950">
          <p className="text-[11px] font-black uppercase tracking-tight">
            Marinduque State University
          </p>
          {college && (
            <p className="mt-0.5 text-[9px] font-bold uppercase tracking-tight text-slate-800">
              {college}
            </p>
          )}
          <p className="mt-0.5 text-[7px] font-semibold text-slate-600">
            {COLLEGE_ADDRESS}
          </p>
          <p className="mt-0.5 text-[8px] font-black uppercase tracking-wide text-[#4A0E17]">
            {orgLine}
          </p>
        </div>

        <div className="flex shrink-0 items-center justify-end">
          <img
            src="/logo.png"
            alt="SOMIS logo"
            className="h-[14mm] w-[14mm] object-contain"
          />
        </div>
      </div>

      <div className="mt-3 border-y border-[#4A0E17]/40 py-1.5 text-center">
        <h2 className="text-[13px] font-black uppercase tracking-[0.12em] text-[#4A0E17]">
          {title}
        </h2>
        <p className="mt-0.5 text-[9px] font-semibold text-slate-600">
          AY {activePeriod?.academicYear || "-"} -{" "}
          {activePeriod?.semester || "-"}
          <span className="mx-1 text-slate-400">|</span>
          Generated on {generatedAt}
        </p>
      </div>
    </div>
  );
};

const PaperSectionTitle = ({ children }) => (
  <h3 className="mt-4 border-b border-slate-200 pb-1 text-[11px] font-black uppercase tracking-wide text-[#4A0E17]">
    {children}
  </h3>
);

const PaperTable = ({ headers, rows, emptyLabel, align = [] }) => (
  <table className="mt-2 w-full table-fixed border-collapse text-[9px]">
    <thead>
      <tr className="bg-slate-100 text-slate-500">
        {headers.map((header, index) => (
          <th
            key={header}
            className={`border border-slate-200 px-1.5 py-1 font-black uppercase tracking-wide ${
              align[index] === "right" ? "text-right" : "text-left"
            }`}
          >
            {header}
          </th>
        ))}
      </tr>
    </thead>
    <tbody>
      {rows.length === 0 ? (
        <tr>
          <td
            colSpan={headers.length}
            className="border border-slate-200 px-1.5 py-3 text-center font-semibold text-slate-400"
          >
            {emptyLabel || "No records."}
          </td>
        </tr>
      ) : (
        rows.map((row, rowIndex) => (
          <tr key={row.key || rowIndex}>
            {row.cells.map((cell, cellIndex) => (
              <td
                key={`${rowIndex}-${cellIndex}`}
                className={`border border-slate-200 px-1.5 py-1 align-top ${
                  align[cellIndex] === "right" ? "text-right" : "text-left"
                }`}
              >
                {cell}
              </td>
            ))}
          </tr>
        ))
      )}
    </tbody>
  </table>
);

const PaperTotalRow = ({ label, value, tone = "default" }) => (
  <div
    className={`flex items-center justify-between border px-2 py-1.5 text-[10px] font-black ${
      tone === "accent"
        ? "border-[#4A0E17]/20 bg-[#4A0E17] text-white"
        : "border-slate-200 bg-slate-50 text-slate-700"
    }`}
  >
    <span className="uppercase tracking-wide">{label}</span>
    <span>₱{formatPeso(value)}</span>
  </div>
);

const Signatories = ({ treasurerName, presidentName, adviserName }) => (
  <div className="mt-8 grid grid-cols-3 gap-6 text-center text-[9px]">
    <div>
      <p className="font-black uppercase tracking-wide text-slate-500">
        Prepared by
      </p>
      <p className="mt-6 border-t border-slate-400 pt-1 font-bold text-slate-800">
        {treasurerName || "______________________"}
      </p>
      <p className="text-[8px] text-slate-500">Organization Treasurer</p>
    </div>
    <div>
      <p className="font-black uppercase tracking-wide text-slate-500">
        Noted by
      </p>
      <p className="mt-6 border-t border-slate-400 pt-1 font-bold text-slate-800">
        {presidentName || "______________________"}
      </p>
      <p className="text-[8px] text-slate-500">Organization President</p>
    </div>
    <div>
      <p className="font-black uppercase tracking-wide text-slate-500">
        Reviewed by
      </p>
      <p className="mt-6 border-t border-slate-400 pt-1 font-bold text-slate-800">
        {adviserName || "______________________"}
      </p>
      <p className="text-[8px] text-slate-500">Faculty Adviser</p>
    </div>
  </div>
);

export default function TreasurerReports({
  orgName = "Student Organization",
  organization = null,
  activePeriod = null,
  transactions = [],
  fees = [],
  borrowings = [],
  currentUser = null,
  roster = [],
  planStatus = { approved: false, plan: null, academicYear: "" },
}) {
  const { showToast } = useToast();
  const previewRef = useRef(null);

  const [reportType, setReportType] = useState("summary");
  const [academicYear, setAcademicYear] = useState(
    activePeriod?.academicYear || "",
  );
  const [semester, setSemester] = useState(activePeriod?.semester || "");
  const [masterCollectionId, setMasterCollectionId] = useState("all");
  const [masterStatus, setMasterStatus] = useState("all");
  const [liquidationCollectionId, setLiquidationCollectionId] = useState("all");
  const [ledgerStatus, setLedgerStatus] = useState("ALL");
  const [ledgerSource, setLedgerSource] = useState("ALL");
  const [ledgerFrom, setLedgerFrom] = useState("");
  const [ledgerTo, setLedgerTo] = useState("");
  const [allFees, setAllFees] = useState(null);
  const [payments, setPayments] = useState([]);
  const [periodTransactions, setPeriodTransactions] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isGenerating, setIsGenerating] = useState(false);
  const { periods: academicPeriods, active: catalogActivePeriod } =
    useAcademicPeriods();

  useActivePeriodSync(activePeriod, (period) => {
    setAcademicYear(period.academicYear);
    setSemester(period.semester || "");
    setMasterCollectionId("all");
    setLiquidationCollectionId("all");
  });

  const loadReportData = useCallback(async () => {
    const activeYearValue = activePeriod?.academicYear || "";
    const activeSemesterValue = activePeriod?.semester || "";
    const viewingActive =
      (!activeYearValue || academicYear === activeYearValue) &&
      (!activeSemesterValue || semester === activeSemesterValue) &&
      Boolean(academicYear);

    const [feesResult, paymentsResult, transactionsResult] =
      await Promise.allSettled([
        API.get("/fees", {
          params: { includeArchived: "true", allPeriods: "true" },
        }),
        API.get("/payments/audit", {
          params: { academicYear, semester },
        }),
        viewingActive
          ? Promise.resolve(null)
          : API.get("/transactions", {
              params: { academicYear, semester },
            }),
      ]);

    if (feesResult.status === "fulfilled") {
      const data = feesResult.value.data || [];
      setAllFees(Array.isArray(data) ? data : []);
    } else {
      setAllFees([]);
    }

    if (paymentsResult.status === "fulfilled") {
      const data = paymentsResult.value.data || [];
      setPayments(Array.isArray(data) ? data : []);
    } else {
      setPayments([]);
    }

    if (transactionsResult.status === "fulfilled") {
      setPeriodTransactions(
        transactionsResult.value
          ? transactionsResult.value.data || []
          : null,
      );
    } else {
      setPeriodTransactions([]);
    }

    setIsLoading(false);
  }, [
    academicYear,
    semester,
    activePeriod?.academicYear,
    activePeriod?.semester,
  ]);

  useEffect(() => {
    // Defer the initial fetch so the effect only schedules work; the rule
    // against synchronous state updates in effects stays satisfied.
    const timer = window.setTimeout(() => {
      loadReportData();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadReportData]);

  useRealtimeRefresh(["payments", "fees"], loadReportData);

  const activeYear = activePeriod?.academicYear || "";
  const activeSemester = activePeriod?.semester || "";
  const academicYearOptions = useMemo(() => {
    const values = new Set();
    academicPeriods.forEach((period) => {
      if (period.academicYear) values.add(period.academicYear);
    });
    (allFees || fees).forEach((fee) => {
      if (fee?.academicYear) values.add(fee.academicYear);
    });
    if (activeYear) values.add(activeYear);
    return [...values]
      .filter((year) => Number(String(year).slice(0, 4)) >= 2026)
      .sort((left, right) => right.localeCompare(left));
  }, [academicPeriods, allFees, fees, activeYear]);
  const activeYearForLabels =
    catalogActivePeriod?.academicYear || activeYear;
  const activeSemesterForLabels =
    catalogActivePeriod?.semester || activeSemester;
  const activeSemesterRank =
    ACADEMIC_SEMESTER_RANK[activeSemesterForLabels] || 0;
  const isSemesterUpcoming = (term) =>
    Boolean(
      academicYear === activeYearForLabels &&
        activeSemesterRank &&
        (ACADEMIC_SEMESTER_RANK[term] || 0) > activeSemesterRank,
    );
  const isSemesterClosed = (term) =>
    Boolean(
      academicYear === activeYearForLabels &&
        activeSemesterRank &&
        (ACADEMIC_SEMESTER_RANK[term] || 0) < activeSemesterRank,
    );
  const selectedPeriodState = getPeriodState(
    { academicYear, semester },
    {
      academicYear: activeYearForLabels,
      semester: activeSemesterForLabels,
    },
  );
  const viewingReadOnlyPeriod = isPeriodReadOnly(
    { academicYear, semester },
    {
      academicYear: activeYearForLabels,
      semester: activeSemesterForLabels,
    },
  );
  const periodSupported = Boolean(academicYear) && Boolean(semester);

  const reportTitle =
    REPORT_TYPES.find((type) => type.id === reportType)?.label || "Report";

  const handleSemesterChange = (value) => {
    setSemester(value);
    setMasterCollectionId("all");
    setLiquidationCollectionId("all");
  };

  const generatedAt = formatDateTime(new Date());

  const effectiveTransactions = periodTransactions ?? transactions;

  const approvedExpenses = useMemo(
    () =>
      effectiveTransactions.filter(
        (transaction) =>
          transaction.type === "expense" &&
          (transaction.status === "Approved" || !transaction.status),
      ),
    [effectiveTransactions],
  );

  // ---------------------------------------------------------------- summary
  const collectionRows = useMemo(
    () =>
      fees.map((fee) => ({
        key: String(fee._id),
        title: fee.title || "Untitled collection",
        expected: Number(fee.expectedCollection || 0),
        collected: Number(fee.collectedAmount || 0),
        uncollected: Number(
          fee.remainingAmount ??
            Math.max(
              0,
              Number(fee.expectedCollection || 0) -
                Number(fee.collectedAmount || 0),
            ),
        ),
      })),
    [fees],
  );

  const summaryCollectionTotals = useMemo(
    () =>
      collectionRows.reduce(
        (totals, row) => ({
          expected: totals.expected + row.expected,
          collected: totals.collected + row.collected,
          uncollected: totals.uncollected + row.uncollected,
        }),
        { expected: 0, collected: 0, uncollected: 0 },
      ),
    [collectionRows],
  );

  const disbursementRows = useMemo(
    () =>
      approvedExpenses.map((transaction) => ({
        key: String(transaction._id),
        date: formatDate(transaction.date),
        title: transaction.title || "Untitled disbursement",
        category: transaction.category || "-",
        reference: transaction.reference || "-",
        funding: getFundingLabel(transaction),
        amount: Number(transaction.amount || 0),
      })),
    [approvedExpenses],
  );

  const summaryDisbursedTotal = useMemo(
    () =>
      disbursementRows.reduce((sum, row) => sum + Number(row.amount || 0), 0),
    [disbursementRows],
  );

  const outstandingBorrowingsTotal = useMemo(
    () =>
      borrowings
        .filter((item) =>
          ["Active", "Partially repaid", "Overdue"].includes(item.status),
        )
        .reduce((sum, item) => sum + Number(item.balance || 0), 0),
    [borrowings],
  );

  const totalAvailable = useMemo(
    () =>
      fees.reduce((sum, fee) => sum + Number(fee.availableAmount || 0), 0),
    [fees],
  );

  // ------------------------------------------------------------ master list
  const masterSourceFees = allFees ?? fees;

  const masterEligibleFees = useMemo(
    () =>
      masterSourceFees.filter((fee) => {
        if (!(fee.approvalStatus === "approved" || !fee.approvalStatus)) {
          return false;
        }
        if (academicYear && fee.academicYear !== academicYear) return false;
        if (semester && fee.semester !== semester) return false;
        return true;
      }),
    [masterSourceFees, academicYear, semester],
  );

  const masterCollectionOptions = useMemo(() => {
    const seen = new Set();
    return masterEligibleFees
      .filter((fee) => {
        const id = String(fee._id);
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      })
      .map((fee) => ({
        id: String(fee._id),
        title: fee.title || "Untitled collection",
      }));
  }, [masterEligibleFees]);

  const masterRows = useMemo(() => {
    const rows = [];
    masterEligibleFees.forEach((fee) => {
      (fee.targetMembers || []).forEach((member, index) => {
        const status = getMemberState(member);
        const amountDue = Number(fee.amount || 0);
        const amountPaid = Number(
          member.paidAmount ?? (status === "paid" ? amountDue : 0),
        );
        rows.push({
          key: `${fee._id}:${
            member.student || member.member || member.email || "row"
          }:${index}`,
          feeId: String(fee._id),
          collection: fee.title || "Untitled collection",
          name: member.name || member.email || "Unnamed member",
          studentId: member.studentIdNumber || "-",
          program: member.program || "-",
          yearLevel: member.yearLevel || "-",
          section: member.section || "-",
          due: amountDue,
          paid: amountPaid,
          balance: Math.max(0, amountDue - amountPaid),
          status,
          paidAt: status === "paid" ? formatDate(member.paidAt) : "-",
        });
      });
    });
    return rows;
  }, [masterEligibleFees]);

  const masterFilteredRows = useMemo(() => {
    return masterRows
      .filter((row) => {
        if (
          masterCollectionId !== "all" &&
          row.feeId !== masterCollectionId
        ) {
          return false;
        }
        if (masterStatus !== "all" && row.status !== masterStatus) {
          return false;
        }
        return true;
      })
      .sort((left, right) => {
        const byStatus =
          MASTER_STATUS_ORDER[left.status] - MASTER_STATUS_ORDER[right.status];
        if (byStatus !== 0) return byStatus;
        return left.name.localeCompare(right.name);
      });
  }, [masterRows, masterCollectionId, masterStatus]);

  const masterTotals = useMemo(
    () =>
      masterFilteredRows.reduce(
        (totals, row) => ({
          records: totals.records + 1,
          paid: totals.paid + (row.status === "paid" ? 1 : 0),
          pending: totals.pending + (row.status === "pending" ? 1 : 0),
          unpaid: totals.unpaid + (row.status === "unpaid" ? 1 : 0),
          due: totals.due + row.due,
          collected: totals.collected + row.paid,
          balance: totals.balance + row.balance,
        }),
        {
          records: 0,
          paid: 0,
          pending: 0,
          unpaid: 0,
          due: 0,
          collected: 0,
          balance: 0,
        },
      ),
    [masterFilteredRows],
  );

  // ------------------------------------------------------------- liquidation
  const liquidationFee = useMemo(
    () =>
      fees.find(
        (fee) => String(fee._id) === String(liquidationCollectionId),
      ) || null,
    [fees, liquidationCollectionId],
  );

  const verifiedPayments = useMemo(
    () => payments.filter((payment) => payment.status === "VERIFIED"),
    [payments],
  );

  const liquidationPaymentRows = useMemo(() => {
    if (!liquidationFee) return [];
    return verifiedPayments
      .map((payment) => {
        const amount = getPaymentAllocationAmount(payment, liquidationFee._id);
        if (amount <= 0) return null;
        return {
          key: String(payment._id),
          name:
            payment.student?.name ||
            payment.member?.name ||
            payment.student?.email ||
            "Member",
          reference: payment.referenceNumber || "-",
          method: payment.paymentMethod || "-",
          date: formatDate(payment.verifiedAt || payment.paidAt),
          amount,
        };
      })
      .filter(Boolean);
  }, [verifiedPayments, liquidationFee]);

  const liquidationExpenseRows = useMemo(() => {
    if (!liquidationFee) return [];
    return approvedExpenses
      .filter(
        (transaction) =>
          String(transaction.fundingFee?._id || transaction.fundingFee || "") ===
          String(liquidationFee._id),
      )
      .map((transaction) => ({
        key: String(transaction._id),
        date: formatDate(transaction.date),
        title: transaction.title || "Untitled disbursement",
        reference: transaction.reference || "-",
        receipt: transaction.receiptImageUrl ? "Attached" : "Missing",
        amount: Number(transaction.amount || 0),
      }));
  }, [approvedExpenses, liquidationFee]);

  const liquidationAllRows = useMemo(
    () =>
      fees.map((fee) => {
        const collected = Number(fee.collectedAmount || 0);
        const disbursed = approvedExpenses
          .filter(
            (transaction) =>
              String(
                transaction.fundingFee?._id || transaction.fundingFee || "",
              ) === String(fee._id),
          )
          .reduce((sum, transaction) => sum + Number(transaction.amount || 0), 0);
        return {
          key: String(fee._id),
          title: fee.title || "Untitled collection",
          expected: Number(fee.expectedCollection || 0),
          collected,
          disbursed,
          remaining: collected - disbursed,
          lentOut: Number(fee.outstandingBorrowings || 0),
          available: Number(fee.availableAmount || 0),
        };
      }),
    [fees, approvedExpenses],
  );

  const liquidationCollectionTotal = liquidationPaymentRows.reduce(
    (sum, row) => sum + row.amount,
    0,
  );
  const liquidationExpenseTotal = liquidationExpenseRows.reduce(
    (sum, row) => sum + row.amount,
    0,
  );

  // ------------------------------------------------------------------ budget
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
  const planDisbursed = summaryDisbursedTotal;
  const planRemaining = Math.max(0, planTotalBudget - planDisbursed);
  const planUtilization =
    planTotalBudget > 0
      ? Math.min(100, Math.round((planDisbursed / planTotalBudget) * 100))
      : 0;

  // ------------------------------------------------------------------ ledger
  const ledgerRows = useMemo(
    () =>
      effectiveTransactions
        .filter((transaction) => {
          if (transaction.type !== "expense") return false;
          if (ledgerStatus !== "ALL" && transaction.status !== ledgerStatus) {
            return false;
          }
          if (ledgerSource === "dues" && !transaction.fundingFee) return false;
          if (ledgerSource === "borrowed" && !transaction.fundingBorrowing) {
            return false;
          }
          const dateKey = transaction.date
            ? String(transaction.date).split("T")[0]
            : "";
          if (ledgerFrom && (!dateKey || dateKey < ledgerFrom)) return false;
          if (ledgerTo && (!dateKey || dateKey > ledgerTo)) return false;
          return true;
        })
        .map((transaction) => ({
          key: String(transaction._id),
          date: formatDate(transaction.date),
          title: transaction.title || "Untitled disbursement",
          category: transaction.category || "-",
          reference: transaction.reference || "-",
          funding: getFundingLabel(transaction),
          status: transaction.status || "Approved",
          receipt: transaction.receiptImageUrl ? "Attached" : "Missing",
          amount: Number(transaction.amount || 0),
        })),
    [effectiveTransactions, ledgerStatus, ledgerSource, ledgerFrom, ledgerTo],
  );

  const ledgerApprovedTotal = ledgerRows
    .filter((row) => row.status === "Approved")
    .reduce((sum, row) => sum + row.amount, 0);

  // ------------------------------------------------------------- csv builder
  const buildCsvRows = () => {
    const header = [
      ["Organization", orgName],
      ["Report", reportTitle],
      [
        "Academic Period",
        `AY ${academicYear || "-"} - ${semester || "-"}`,
      ],
      ["Generated", generatedAt],
      [],
    ];

    if (reportType === "summary") {
      return [
        ...header,
        ["COLLECTIONS"],
        ["Collection", "Expected", "Collected", "Uncollected"],
        ...collectionRows.map((row) => [
          row.title,
          row.expected.toFixed(2),
          row.collected.toFixed(2),
          row.uncollected.toFixed(2),
        ]),
        [
          "TOTAL",
          summaryCollectionTotals.expected.toFixed(2),
          summaryCollectionTotals.collected.toFixed(2),
          summaryCollectionTotals.uncollected.toFixed(2),
        ],
        [],
        ["DISBURSEMENTS"],
        ["Date", "Particulars", "Category", "OR No.", "Funding", "Amount"],
        ...disbursementRows.map((row) => [
          row.date,
          row.title,
          row.category,
          row.reference,
          row.funding,
          row.amount.toFixed(2),
        ]),
        ["TOTAL", "", "", "", "", summaryDisbursedTotal.toFixed(2)],
        [],
        ["Available Balance", totalAvailable.toFixed(2)],
      ];
    }

    if (reportType === "master") {
      return [
        ...header,
        ["Member", "Student ID", "Program", "Year", "Section", "Collection", "Due", "Paid", "Balance", "Status", "Paid On"],
        ...masterFilteredRows.map((row) => [
          row.name,
          row.studentId,
          row.program,
          row.yearLevel,
          row.section,
          row.collection,
          row.due.toFixed(2),
          row.paid.toFixed(2),
          row.balance.toFixed(2),
          row.status,
          row.paidAt,
        ]),
        [],
        ["TOTAL RECORDS", masterTotals.records],
        ["PAID", masterTotals.paid],
        ["PENDING", masterTotals.pending],
        ["UNPAID", masterTotals.unpaid],
        ["TOTAL DUE", masterTotals.due.toFixed(2)],
        ["TOTAL COLLECTED", masterTotals.collected.toFixed(2)],
        ["TOTAL BALANCE", masterTotals.balance.toFixed(2)],
      ];
    }

    if (reportType === "liquidation") {
      if (!liquidationFee) {
        return [
          ...header,
          ["COLLECTIONS"],
          ["Collection", "Expected", "Collected", "Disbursed", "Remaining", "Lent Out", "Available"],
          ...liquidationAllRows.map((row) => [
            row.title,
            row.expected.toFixed(2),
            row.collected.toFixed(2),
            row.disbursed.toFixed(2),
            row.remaining.toFixed(2),
            row.lentOut.toFixed(2),
            row.available.toFixed(2),
          ]),
        ];
      }
      return [
        ...header,
        ["Collection", liquidationFee.title || "Untitled collection"],
        [],
        ["COLLECTIONS RECEIVED"],
        ["Member", "Reference", "Method", "Date", "Amount"],
        ...liquidationPaymentRows.map((row) => [
          row.name,
          row.reference,
          row.method,
          row.date,
          row.amount.toFixed(2),
        ]),
        ["TOTAL", "", "", "", liquidationCollectionTotal.toFixed(2)],
        [],
        ["DISBURSEMENTS"],
        ["Date", "Particulars", "OR No.", "Receipt", "Amount"],
        ...liquidationExpenseRows.map((row) => [
          row.date,
          row.title,
          row.reference,
          row.receipt,
          row.amount.toFixed(2),
        ]),
        ["TOTAL", "", "", "", liquidationExpenseTotal.toFixed(2)],
        [],
        [
          "NET BALANCE",
          (liquidationCollectionTotal - liquidationExpenseTotal).toFixed(2),
        ],
      ];
    }

    if (reportType === "budget") {
      return [
        ...header,
        ["Plan", planDocument?.title || "No approved plan"],
        ["Total Budget", planTotalBudget.toFixed(2)],
        ["Disbursements", planDisbursed.toFixed(2)],
        ["Remaining", planRemaining.toFixed(2)],
        ["Utilization %", `${planUtilization}%`],
        [],
        ["PLAN PROJECTS"],
        ["Program / Service", "Project", "Budget"],
        ...planProjects.map((project) => [
          project.programService || "",
          String(project.title || "").split("\n")[0],
          getPlanProjectBudget(project).toFixed(2),
        ]),
        [
          "TOTAL",
          "",
          planProjects
            .reduce(
              (sum, project) => sum + getPlanProjectBudget(project),
              0,
            )
            .toFixed(2),
        ],
      ];
    }

    return [
      ...header,
      ["FINANCIAL LEDGER"],
      ["Date", "Particulars", "Category", "OR No.", "Funding", "Receipt", "Status", "Amount"],
      ...ledgerRows.map((row) => [
        row.date,
        row.title,
        row.category,
        row.reference,
        row.funding,
        row.receipt,
        row.status,
        row.amount.toFixed(2),
      ]),
      [],
      ["TOTAL APPROVED", "", "", "", "", "", "", ledgerApprovedTotal.toFixed(2)],
    ];
  };

  const reportFileBase = `SOMIS-${REPORT_SLUGS[reportType]}-AY${(
    academicYear || "-"
  ).replace(/\s+/g, "")}-${(semester || "-").replace(/\s+/g, "")}`;

  const handleExportCsv = () => {
    if (!periodSupported) {
      showToast("Switch to the current academic period to export.", "error");
      return;
    }
    downloadCsv(`${reportFileBase}.csv`, buildCsvRows());
    showToast("Report exported as CSV.", "success");
  };

  const handleDownloadPdf = async () => {
    if (!periodSupported) {
      showToast("Switch to the current academic period to export.", "error");
      return;
    }
    const paper = previewRef.current;
    if (!paper || isGenerating) return;

    setIsGenerating(true);
    try {
      if (reportType === "master") {
        const collectionLabel =
          masterCollectionId === "all"
            ? "All collections"
            : masterCollectionOptions.find(
                (option) => option.id === masterCollectionId,
              )?.title || "Selected collection";
        const statusLabel =
          masterStatus === "all"
            ? "All statuses"
            : masterStatus.charAt(0).toUpperCase() + masterStatus.slice(1);

        const result = await buildMasterListPdf({
          rows: masterFilteredRows,
          totals: masterTotals,
          filters: { collectionLabel, statusLabel },
          organization,
          orgName,
          activePeriod: { academicYear, semester },
          generatedAt,
          treasurerName: currentUser?.name || "",
          presidentName,
          adviserName,
          filename: `${reportFileBase}.pdf`,
        });

        const sizeKb = Math.max(1, Math.round(result.bytes / 1024));
        showToast(
          `Dues Master List PDF downloaded (${result.pages} page${
            result.pages === 1 ? "" : "s"
          }, ${sizeKb} KB).`,
          "success",
        );
        return;
      }

      const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
        import("html2canvas-pro"),
        import("jspdf"),
      ]);
      const pageWidth = 210;
      const pageHeight = 297;
      // The preview is 794px wide (A4 at 96 CSS px per inch). Capturing at
      // roughly 300 DPI keeps the small table text crisp in print, and PNG
      // avoids the JPEG ringing that made the old output look blurred.
      const targetDpi = 300;
      const previewWidth = paper.offsetWidth || 794;
      const targetScale = Math.max(
        3,
        ((pageWidth / 25.4) * targetDpi) / previewWidth,
      );

      const canvas = await html2canvas(paper, {
        backgroundColor: "#ffffff",
        scale: targetScale,
        useCORS: true,
        logging: false,
      });
      const pdf = new jsPDF({
        orientation: "portrait",
        unit: "mm",
        format: "a4",
      });

      // Slice the capture into page-height strips so each page only embeds
      // its own pixels instead of the whole report image.
      const pxPerMm = canvas.width / pageWidth;
      const sliceHeight = Math.max(1, Math.floor(pageHeight * pxPerMm));
      const pageCount = Math.max(
        1,
        Math.ceil(canvas.height / sliceHeight),
      );

      for (let index = 0; index < pageCount; index += 1) {
        const sourceY = index * sliceHeight;
        const sourceHeight = Math.min(
          sliceHeight,
          canvas.height - sourceY,
        );
        if (sourceHeight <= 0) break;

        const pageCanvas = document.createElement("canvas");
        pageCanvas.width = canvas.width;
        pageCanvas.height = sourceHeight;
        const context = pageCanvas.getContext("2d");
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
        context.drawImage(
          canvas,
          0,
          sourceY,
          canvas.width,
          sourceHeight,
          0,
          0,
          canvas.width,
          sourceHeight,
        );

        if (index > 0) pdf.addPage();
        pdf.addImage(
          pageCanvas.toDataURL("image/png"),
          "PNG",
          0,
          0,
          pageWidth,
          (sourceHeight * pageWidth) / canvas.width,
        );

        pageCanvas.width = 0;
        pageCanvas.height = 0;
      }

      pdf.save(`${reportFileBase}.pdf`);
      showToast("Report downloaded as PDF.", "success");
    } catch (error) {
      console.error("Unable to generate the report PDF:", error);
      showToast(
        "Unable to generate the PDF. Use CSV export or Print instead.",
        "error",
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const presidentName =
    roster.find(
      (member) => String(member?.role || "").toLowerCase() === "president",
    )?.name || "";
  const adviserName =
    roster.find(
      (member) =>
        String(member?.role || "").toLowerCase() === "faculty adviser",
    )?.name || "";

  // ------------------------------------------------------------- paper body
  const renderSummaryPaper = () => (
    <>
      <PaperSectionTitle>Collections</PaperSectionTitle>
      <PaperTable
        headers={["Collection", "Expected", "Collected", "Uncollected"]}
        align={["left", "right", "right", "right"]}
        emptyLabel="No dues collections recorded."
        rows={collectionRows.map((row) => ({
          key: row.key,
          cells: [
            row.title,
            `₱${formatPeso(row.expected)}`,
            `₱${formatPeso(row.collected)}`,
            `₱${formatPeso(row.uncollected)}`,
          ],
        }))}
      />
      <div className="mt-2 grid grid-cols-3 gap-2">
        <PaperTotalRow label="Expected" value={summaryCollectionTotals.expected} />
        <PaperTotalRow label="Collected" value={summaryCollectionTotals.collected} />
        <PaperTotalRow
          label="Uncollected"
          value={summaryCollectionTotals.uncollected}
        />
      </div>

      <PaperSectionTitle>Disbursements</PaperSectionTitle>
      <PaperTable
        headers={["Date", "Particulars", "OR No.", "Funding", "Amount"]}
        align={["left", "left", "left", "left", "right"]}
        emptyLabel="No approved disbursements recorded."
        rows={disbursementRows.map((row) => ({
          key: row.key,
          cells: [
            row.date,
            row.title,
            row.reference,
            row.funding,
            `₱${formatPeso(row.amount)}`,
          ],
        }))}
      />
      <div className="mt-2">
        <PaperTotalRow
          label="Total disbursements"
          value={summaryDisbursedTotal}
        />
      </div>

      <PaperSectionTitle>Summary</PaperSectionTitle>
      <div className="mt-2 grid grid-cols-3 gap-2">
        <PaperTotalRow label="Available balance" value={totalAvailable} tone="accent" />
        <PaperTotalRow
          label="Outstanding borrowings"
          value={outstandingBorrowingsTotal}
        />
        <PaperTotalRow
          label="Net collections less disbursements"
          value={summaryCollectionTotals.collected - summaryDisbursedTotal}
        />
      </div>
    </>
  );

  const renderMasterPaper = () => (
    <>
      <PaperSectionTitle>Dues Master List</PaperSectionTitle>
      <p className="mt-1 text-[9px] text-slate-500">
        {masterCollectionId === "all"
          ? "All collections"
          : masterCollectionOptions.find(
              (option) => option.id === masterCollectionId,
            )?.title || "Selected collection"}{" "}
        - {masterFilteredRows.length} record
        {masterFilteredRows.length === 1 ? "" : "s"}
      </p>
      <PaperTable
        headers={[
          "Member",
          "Student ID",
          "Program / Year",
          "Collection",
          "Due",
          "Paid",
          "Balance",
          "Status",
        ]}
        align={["left", "left", "left", "left", "right", "right", "right", "left"]}
        emptyLabel="No members match the selected filters."
        rows={masterFilteredRows.map((row) => ({
          key: row.key,
          cells: [
            row.name,
            row.studentId,
            [row.program, row.yearLevel, row.section]
              .filter((value) => value && value !== "-")
              .join(" · ") || "-",
            row.collection,
            `₱${formatPeso(row.due)}`,
            `₱${formatPeso(row.paid)}`,
            `₱${formatPeso(row.balance)}`,
            row.status,
          ],
        }))}
      />
      <div className="mt-2 grid grid-cols-3 gap-2">
        <PaperTotalRow label="Total due" value={masterTotals.due} />
        <PaperTotalRow label="Total collected" value={masterTotals.collected} />
        <PaperTotalRow label="Total balance" value={masterTotals.balance} />
      </div>
      <p className="mt-2 text-[9px] text-slate-500">
        Paid: {masterTotals.paid} · Pending: {masterTotals.pending} · Unpaid:{" "}
        {masterTotals.unpaid} · Records: {masterTotals.records}
      </p>
    </>
  );

  const renderLiquidationPaper = () => {
    if (!liquidationFee) {
      return (
        <>
          <PaperSectionTitle>Collections</PaperSectionTitle>
          <PaperTable
            headers={[
              "Collection",
              "Expected",
              "Collected",
              "Disbursed",
              "Remaining",
              "Lent Out",
              "Available",
            ]}
            align={["left", "right", "right", "right", "right", "right", "right"]}
            emptyLabel="No dues collections recorded."
            rows={liquidationAllRows.map((row) => ({
              key: row.key,
              cells: [
                row.title,
                `₱${formatPeso(row.expected)}`,
                `₱${formatPeso(row.collected)}`,
                `₱${formatPeso(row.disbursed)}`,
                `₱${formatPeso(row.remaining)}`,
                `₱${formatPeso(row.lentOut)}`,
                `₱${formatPeso(row.available)}`,
              ],
            }))}
          />
        </>
      );
    }

    const net = liquidationCollectionTotal - liquidationExpenseTotal;
    return (
      <>
        <p className="mt-2 text-[10px] font-black uppercase text-slate-600">
          Collection: {liquidationFee.title || "Untitled collection"}
        </p>

        <PaperSectionTitle>Collections received (verified)</PaperSectionTitle>
        <PaperTable
          headers={["Member", "Reference", "Method", "Date", "Amount"]}
          align={["left", "left", "left", "left", "right"]}
          emptyLabel="No verified payments for this collection."
          rows={liquidationPaymentRows.map((row) => ({
            key: row.key,
            cells: [
              row.name,
              row.reference,
              row.method,
              row.date,
              `₱${formatPeso(row.amount)}`,
            ],
          }))}
        />
        <div className="mt-2">
          <PaperTotalRow
            label="Total collections received"
            value={liquidationCollectionTotal}
          />
        </div>

        <PaperSectionTitle>Disbursements</PaperSectionTitle>
        <PaperTable
          headers={["Date", "Particulars", "OR No.", "Receipt", "Amount"]}
          align={["left", "left", "left", "left", "right"]}
          emptyLabel="No approved disbursements charged to this collection."
          rows={liquidationExpenseRows.map((row) => ({
            key: row.key,
            cells: [
              row.date,
              row.title,
              row.reference,
              row.receipt,
              `₱${formatPeso(row.amount)}`,
            ],
          }))}
        />
        <div className="mt-2">
          <PaperTotalRow
            label="Total disbursements"
            value={liquidationExpenseTotal}
          />
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <PaperTotalRow label="Net balance" value={net} tone="accent" />
          <PaperTotalRow
            label="Lent out / unavailable"
            value={Number(liquidationFee.outstandingBorrowings || 0)}
          />
        </div>
      </>
    );
  };

  const renderBudgetPaper = () => (
    <>
      {!planStatus.approved || !planDocument ? (
        <p className="mt-6 rounded border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-[10px] font-bold text-slate-500">
          No approved Organization Plan for AY{" "}
          {planStatus.academicYear || activeYear || "-"} yet.
        </p>
      ) : (
        <>
          <PaperSectionTitle>Budget summary</PaperSectionTitle>
          <div className="mt-2 grid grid-cols-4 gap-2">
            <PaperTotalRow label="Total budget" value={planTotalBudget} />
            <PaperTotalRow label="Disbursements" value={planDisbursed} />
            <PaperTotalRow label="Remaining" value={planRemaining} />
            <div className="flex items-center justify-between border border-slate-200 bg-slate-50 px-2 py-1.5 text-[10px] font-black text-slate-700">
              <span className="uppercase tracking-wide">Utilization</span>
              <span>{planUtilization}%</span>
            </div>
          </div>

          <PaperSectionTitle>Plan projects</PaperSectionTitle>
          <PaperTable
            headers={["Program / Service", "Project", "Budget"]}
            align={["left", "left", "right"]}
            emptyLabel="The approved plan has no projects."
            rows={planProjects.map((project, index) => ({
              key: project?._id || String(index),
              cells: [
                project?.programService || "-",
                String(project?.title || "").split("\n")[0] || "-",
                `₱${formatPeso(getPlanProjectBudget(project))}`,
              ],
            }))}
          />
          <p className="mt-2 text-[9px] text-slate-500">
            Per-project utilization will be included once expenses are tagged
            to plan projects.
          </p>
        </>
      )}
    </>
  );

  const renderLedgerPaper = () => (
    <>
      <PaperSectionTitle>Financial Ledger</PaperSectionTitle>
      <PaperTable
        headers={[
          "Date",
          "Particulars",
          "Category",
          "OR No.",
          "Funding",
          "Status",
          "Amount",
        ]}
        align={["left", "left", "left", "left", "left", "left", "right"]}
        emptyLabel="No disbursements match the selected filters."
        rows={ledgerRows.map((row) => ({
          key: row.key,
          cells: [
            row.date,
            row.title,
            row.category,
            row.reference,
            row.funding,
            row.status,
            `₱${formatPeso(row.amount)}`,
          ],
        }))}
      />
      <div className="mt-2">
        <PaperTotalRow label="Total approved" value={ledgerApprovedTotal} />
      </div>
    </>
  );

  const renderPaperBody = () => {
    if (reportType === "master") return renderMasterPaper();
    if (reportType === "liquidation") return renderLiquidationPaper();
    if (reportType === "budget") return renderBudgetPaper();
    if (reportType === "ledger") return renderLedgerPaper();
    return renderSummaryPaper();
  };

  const selectClass =
    "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 outline-none transition focus:border-[#4A0E17] focus:ring-2 focus:ring-[#4A0E17]/10";
  const labelClass =
    "mb-1 block text-[9px] font-black uppercase tracking-wide text-slate-400";

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
        <div className="flex flex-col gap-4 border-b border-slate-100 pb-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <h3 className="flex items-center gap-2 text-base font-bold text-[#4A0E17]">
              <FileText className="h-4 w-4" aria-hidden="true" />
              Treasurer Reports
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Generate official financial reports from the treasury records.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={!periodSupported || isLoading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-[11px] font-black text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={!periodSupported || isGenerating || isLoading}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#4A0E17] px-3 py-2 text-[11px] font-black text-white transition hover:bg-[#601520] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isGenerating ? (
                <LoaderCircle
                  className="h-3.5 w-3.5 animate-spin"
                  aria-hidden="true"
                />
              ) : (
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {isGenerating ? "Generating..." : "Download PDF"}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              disabled={!periodSupported || isLoading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-[11px] font-black text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              Print
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className={labelClass} htmlFor="report-type">
              Report
            </label>
            <select
              id="report-type"
              value={reportType}
              onChange={(event) => setReportType(event.target.value)}
              className={selectClass}
            >
              {REPORT_TYPES.map((type) => (
                <option key={type.id} value={type.id}>
                  {type.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelClass} htmlFor="report-academic-year">
              Academic Year
            </label>
            <select
              id="report-academic-year"
              value={academicYear}
              onChange={(event) => {
                setAcademicYear(event.target.value);
                setMasterCollectionId("all");
                setLiquidationCollectionId("all");
              }}
              className={selectClass}
            >
              {academicYearOptions.map((year) => {
                const currentStart = Number(
                  String(activeYearForLabels || "").slice(0, 4),
                );
                const yearStart = Number(String(year).slice(0, 4));
                const isCurrent = year === activeYearForLabels;
                const isUpcoming = Boolean(
                  currentStart && yearStart > currentStart,
                );
                return (
                  <option
                    key={year}
                    value={year}
                    disabled={isUpcoming}
                    className={isUpcoming ? "text-slate-400" : ""}
                  >
                    AY {year}
                    {isCurrent
                      ? " (Current)"
                      : isUpcoming
                        ? " (Upcoming)"
                        : " (Archived)"}
                  </option>
                );
              })}
            </select>
          </div>
          <div>
            <label className={labelClass} htmlFor="report-semester">
              Semester
            </label>
            <select
              id="report-semester"
              value={semester}
              onChange={(event) => handleSemesterChange(event.target.value)}
              className={selectClass}
            >
              {ACADEMIC_PERIOD_SEMESTERS.map((term) => (
                <option
                  key={term}
                  value={term}
                  disabled={isSemesterUpcoming(term)}
                  className={
                    isSemesterUpcoming(term) ? "text-slate-400" : ""
                  }
                >
                  {term}
                  {isSemesterUpcoming(term)
                    ? " (Upcoming)"
                    : isSemesterClosed(term)
                      ? " (Closed)"
                      : ""}
                </option>
              ))}
            </select>
          </div>

          {reportType === "master" && (
            <>
              <div>
                <label className={labelClass} htmlFor="report-collection">
                  Collection
                </label>
                <select
                  id="report-collection"
                  value={masterCollectionId}
                  onChange={(event) => setMasterCollectionId(event.target.value)}
                  className={selectClass}
                >
                  <option value="all">All collections</option>
                  {masterCollectionOptions.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.title}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelClass} htmlFor="report-status">
                  Status
                </label>
                <select
                  id="report-status"
                  value={masterStatus}
                  onChange={(event) => setMasterStatus(event.target.value)}
                  className={selectClass}
                >
                  <option value="all">All statuses</option>
                  <option value="paid">Paid</option>
                  <option value="pending">Pending</option>
                  <option value="unpaid">Unpaid</option>
                </select>
              </div>
            </>
          )}

          {reportType === "liquidation" && (
            <div>
              <label className={labelClass} htmlFor="report-liquidation">
                Collection
              </label>
              <select
                id="report-liquidation"
                value={liquidationCollectionId}
                onChange={(event) =>
                  setLiquidationCollectionId(event.target.value)
                }
                className={selectClass}
              >
                <option value="all">All collections</option>
                {fees.map((fee) => (
                  <option key={fee._id} value={String(fee._id)}>
                    {fee.title || "Untitled collection"}
                  </option>
                ))}
              </select>
            </div>
          )}

          {reportType === "ledger" && (
            <>
              <div>
                <label className={labelClass} htmlFor="report-ledger-status">
                  Status
                </label>
                <select
                  id="report-ledger-status"
                  value={ledgerStatus}
                  onChange={(event) => setLedgerStatus(event.target.value)}
                  className={selectClass}
                >
                  <option value="ALL">All statuses</option>
                  <option value="Approved">Approved</option>
                  <option value="Pending">Pending</option>
                  <option value="Rejected">Rejected</option>
                </select>
              </div>
              <div>
                <label className={labelClass} htmlFor="report-ledger-source">
                  Funding source
                </label>
                <select
                  id="report-ledger-source"
                  value={ledgerSource}
                  onChange={(event) => setLedgerSource(event.target.value)}
                  className={selectClass}
                >
                  <option value="ALL">All sources</option>
                  <option value="dues">Dues collections</option>
                  <option value="borrowed">Borrowed funds</option>
                </select>
              </div>
              <div>
                <label className={labelClass} htmlFor="report-ledger-from">
                  Date from
                </label>
                <input
                  id="report-ledger-from"
                  type="date"
                  value={ledgerFrom}
                  onChange={(event) => setLedgerFrom(event.target.value)}
                  className={selectClass}
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="report-ledger-to">
                  Date to
                </label>
                <input
                  id="report-ledger-to"
                  type="date"
                  value={ledgerTo}
                  onChange={(event) => setLedgerTo(event.target.value)}
                  className={selectClass}
                />
              </div>
            </>
          )}
        </div>

        {viewingReadOnlyPeriod && (
          <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-800">
            {selectedPeriodState === "closed"
              ? `Closed semester (read-only). You are viewing records from AY ${academicYear} - ${semester}. Switch to the current semester to record new transactions.`
              : `Archived academic year (read-only). You are viewing records from AY ${academicYear} - ${semester}. Switch to the current academic year to record new transactions.`}
          </p>
        )}
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white p-10 text-xs font-semibold text-slate-500">
          <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
          Loading report data...
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-slate-100 p-4">
          <div
            ref={previewRef}
            className="treasurer-report-print-root mx-auto w-[794px] bg-white p-8 text-slate-800 shadow-md"
          >
            <PaperHeader
              organization={organization}
              orgName={orgName}
              activePeriod={{ academicYear, semester }}
              title={reportTitle}
              generatedAt={generatedAt}
            />
            {renderPaperBody()}
            <Signatories
              treasurerName={currentUser?.name || ""}
              presidentName={presidentName}
              adviserName={adviserName}
            />
            <p className="mt-6 border-t border-slate-200 pt-2 text-center text-[8px] text-slate-400">
              Generated from SOMIS treasury records. Financial reports reflect
              the current academic period only.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
