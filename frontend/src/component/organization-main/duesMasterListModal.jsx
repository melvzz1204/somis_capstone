import { useEffect, useMemo, useState } from "react";
import { LoaderCircle, Search, X } from "lucide-react";
import API from "../../api/axios";
import {
  ACADEMIC_PERIOD_SEMESTERS,
  ACADEMIC_SEMESTER_RANK,
} from "../../util/academicPeriod";
import { useAcademicPeriods } from "../../util/useAcademicPeriods";
import { useActivePeriodSync } from "../../util/useActivePeriodSync";

const STATUS_META = {
  paid: {
    label: "Paid",
    className: "border-emerald-200 bg-emerald-50 text-emerald-700",
  },
  pending: {
    label: "Pending",
    className: "border-amber-200 bg-amber-50 text-amber-700",
  },
  unpaid: {
    label: "Unpaid",
    className: "border-slate-200 bg-slate-100 text-slate-600",
  },
};

const STATUS_ORDER = { unpaid: 0, pending: 1, paid: 2 };

const formatAmount = (value) =>
  `₱${Number(value || 0).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const formatDate = (value) =>
  value
    ? new Date(value).toLocaleDateString("en-PH", { dateStyle: "medium" })
    : "-";

const getPaymentState = (member) => {
  if (member.paymentStatus === "VERIFIED") return "paid";
  if (member.paymentStatus === "PENDING_MANUAL_REVIEW") return "pending";
  return "unpaid";
};

function SummaryCard({ label, value, className = "" }) {
  return (
    <div
      className={`rounded-xl border px-3 py-2 ${
        className || "border-slate-200 bg-white"
      }`}
    >
      <p className="text-[9px] font-black uppercase tracking-wide text-slate-400">
        {label}
      </p>
      <p className="mt-0.5 text-base font-black text-slate-800">{value}</p>
    </div>
  );
}

export default function DuesMasterListModal({
  isOpen,
  fees = [],
  activePeriod = null,
  onClose,
}) {
  const [remoteFees, setRemoteFees] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const [search, setSearch] = useState("");
  const [academicYear, setAcademicYear] = useState(
    activePeriod?.academicYear || "all",
  );
  const { periods: academicPeriods, active: catalogActivePeriod } =
    useAcademicPeriods();
  const academicYearOptions = useMemo(() => {
    const values = new Set();
    academicPeriods.forEach((period) => {
      if (period.academicYear) values.add(period.academicYear);
    });
    (remoteFees ?? fees).forEach((fee) => {
      if (fee.academicYear) values.add(fee.academicYear);
    });
    if (activePeriod?.academicYear) values.add(activePeriod.academicYear);
    if (catalogActivePeriod?.academicYear) {
      values.add(catalogActivePeriod.academicYear);
    }
    return [...values]
      .filter((year) => Number(String(year).slice(0, 4)) >= 2026)
      .sort((left, right) => right.localeCompare(left));
  }, [
    academicPeriods,
    remoteFees,
    fees,
    activePeriod,
    catalogActivePeriod,
  ]);
  const [semester, setSemester] = useState("all");
  const activeYearForLabels =
    catalogActivePeriod?.academicYear || activePeriod?.academicYear || "";
  const activeSemesterForLabels =
    catalogActivePeriod?.semester || activePeriod?.semester || "";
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
  useActivePeriodSync(
    catalogActivePeriod || activePeriod,
    (period) => {
      setAcademicYear(period.academicYear);
      setSemester("all");
    },
  );
  const [collectionId, setCollectionId] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [includeAll, setIncludeAll] = useState(false);
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(1);

  useEffect(() => {
    if (!isOpen) return undefined;
    let active = true;

    API.get("/fees", {
      params: { includeArchived: "true", allPeriods: "true" },
    })
      .then((response) => {
        if (!active) return;
        const data = response.data || [];
        setRemoteFees(Array.isArray(data) ? data : []);
      })
      .catch((error) => {
        if (!active) return;
        setLoadError(
          error.message ||
            "Unable to load dues collections from all academic periods.",
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isOpen, reloadKey]);

  const sourceFees = remoteFees ?? fees;

  const semesterOptions = useMemo(() => {
    const extras = new Set();
    sourceFees.forEach((fee) => {
      if (fee.semester && !ACADEMIC_PERIOD_SEMESTERS.includes(fee.semester)) {
        extras.add(fee.semester);
      }
    });
    return [...ACADEMIC_PERIOD_SEMESTERS, ...extras];
  }, [sourceFees]);

  const eligibleFees = useMemo(
    () =>
      sourceFees.filter((fee) => {
        if (
          !includeAll &&
          !(fee.approvalStatus === "approved" || !fee.approvalStatus)
        ) {
          return false;
        }
        if (academicYear !== "all" && fee.academicYear !== academicYear) {
          return false;
        }
        if (semester !== "all" && fee.semester !== semester) {
          return false;
        }
        return true;
      }),
    [sourceFees, includeAll, academicYear, semester],
  );

  const collectionOptions = useMemo(() => {
    const seen = new Set();
    const options = [];
    eligibleFees.forEach((fee) => {
      const id = String(fee._id);
      if (seen.has(id)) return;
      seen.add(id);
      options.push({ id, title: fee.title || "Untitled collection" });
    });
    return options;
  }, [eligibleFees]);

  const rows = useMemo(() => {
    const result = [];
    eligibleFees.forEach((fee) => {
      (fee.targetMembers || []).forEach((member, index) => {
        const status = getPaymentState(member);
        const amountDue = Number(fee.amount || 0);
        const amountPaid = Number(
          member.paidAmount ?? (status === "paid" ? amountDue : 0),
        );
        result.push({
          key: `${fee._id}:${
            member.student || member.member || member.email || "row"
          }:${index}`,
          feeId: String(fee._id),
          collection: fee.title || "Untitled collection",
          academicYear: fee.academicYear || "",
          semester: fee.semester || "",
          studentName: member.name || member.email || "Unnamed student",
          email: member.email || "",
          studentId: member.studentIdNumber || "",
          program: member.program || "",
          yearLevel: member.yearLevel || "",
          section: member.section || "",
          amountDue,
          amountPaid,
          balance: Math.max(0, amountDue - amountPaid),
          status,
          paidAt: member.paidAt,
          searchText: [
            member.name,
            member.email,
            member.studentIdNumber,
            member.program,
            member.section,
            member.yearLevel,
          ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase(),
        });
      });
    });
    return result;
  }, [eligibleFees]);

  const filteredRows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (collectionId !== "all" && row.feeId !== collectionId) return false;
      if (statusFilter !== "all" && row.status !== statusFilter) return false;
      if (term && !row.searchText.includes(term)) return false;
      return true;
    });
  }, [rows, search, collectionId, statusFilter]);

  const sortedRows = useMemo(
    () =>
      [...filteredRows].sort((a, b) => {
        const byStatus = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
        if (byStatus !== 0) return byStatus;
        return a.studentName.localeCompare(b.studentName);
      }),
    [filteredRows],
  );

  const summary = useMemo(
    () =>
      filteredRows.reduce(
        (state, row) => {
          state.records += 1;
          state[row.status] += 1;
          state.expected += row.amountDue;
          state.collected += row.amountPaid;
          state.balance += row.balance;
          state.collections.add(row.feeId);
          return state;
        },
        {
          records: 0,
          paid: 0,
          pending: 0,
          unpaid: 0,
          expected: 0,
          collected: 0,
          balance: 0,
          collections: new Set(),
        },
      ),
    [filteredRows],
  );

  const totalRecords = sortedRows.length;
  const totalPages = Math.max(1, Math.ceil(totalRecords / pageSize));
  const currentPage = Math.min(page, totalPages);
  const startIndex = (currentPage - 1) * pageSize;
  const visibleRows = sortedRows.slice(startIndex, startIndex + pageSize);

  if (!isOpen) return null;

  const termLabel =
    academicYear === "all" && semester === "all"
      ? "All academic periods"
      : [
          academicYear === "all" ? "All academic years" : `AY ${academicYear}`,
          semester === "all" ? "All semesters" : semester,
        ].join(" • ");

  const setFilter = (setter) => (event) => {
    setter(event.target.value);
    setPage(1);
  };

  const handleAcademicYearChange = (event) => {
    setAcademicYear(event.target.value);
    setCollectionId("all");
    setPage(1);
  };

  const handleSemesterChange = (event) => {
    setSemester(event.target.value);
    setCollectionId("all");
    setPage(1);
  };

  const handleIncludeAll = (event) => {
    const checked = event.target.checked;
    setIncludeAll(checked);
    if (!checked) setCollectionId("all");
    setPage(1);
  };

  const clearFilters = () => {
    setSearch("");
    setSemester("all");
    setCollectionId("all");
    setStatusFilter("all");
    setIncludeAll(false);
    setPage(1);
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-sm"
      role="presentation"
      onMouseDown={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="dues-master-list-title"
        className="flex h-[92vh] w-[98vw] max-w-[1600px] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 bg-[#4A0E17] px-5 py-4 text-white sm:px-6">
          <div>
            <p className="text-[9px] font-black uppercase tracking-[0.2em] text-[#D4AF37]">
              Treasurer records
            </p>
            <h3
              id="dues-master-list-title"
              className="mt-1 text-lg font-black"
            >
              Dues Master List
            </h3>
            <p className="mt-0.5 text-xs text-rose-100/80">{termLabel}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="shrink-0 rounded-lg border border-white/20 bg-white/10 p-1.5 text-white hover:bg-white/20"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2 px-5 py-3 sm:grid-cols-4 xl:grid-cols-8">
          <SummaryCard label="Collections" value={summary.collections.size} />
          <SummaryCard label="Records" value={summary.records} />
          <SummaryCard
            label="Paid"
            value={summary.paid}
            className="border-emerald-200 bg-emerald-50"
          />
          <SummaryCard
            label="Pending"
            value={summary.pending}
            className="border-amber-200 bg-amber-50"
          />
          <SummaryCard
            label="Unpaid"
            value={summary.unpaid}
            className="border-slate-200 bg-slate-100"
          />
          <SummaryCard
            label="Expected"
            value={formatAmount(summary.expected)}
            className="border-slate-200 bg-white"
          />
          <SummaryCard
            label="Collected"
            value={formatAmount(summary.collected)}
            className="border-emerald-200 bg-emerald-50"
          />
          <SummaryCard
            label="Balance"
            value={formatAmount(summary.balance)}
            className="border-rose-200 bg-rose-50"
          />
        </div>

        {loadError && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-y border-rose-100 bg-rose-50 px-5 py-2 text-[11px] font-semibold text-rose-700">
            <span>{loadError} Showing the current period only.</span>
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                setLoadError("");
                setReloadKey((value) => value + 1);
              }}
              className="underline underline-offset-2"
            >
              Retry
            </button>
          </div>
        )}

        {loading && (
          <div className="flex items-center gap-2 border-y border-amber-100 bg-amber-50 px-5 py-2 text-[11px] font-semibold text-amber-800">
            <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
            Loading dues collections from all academic periods...
          </div>
        )}

        <div className="flex flex-col gap-2 border-y border-slate-100 bg-slate-50/70 px-5 py-3 xl:flex-row xl:flex-wrap xl:items-center">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={setFilter(setSearch)}
              placeholder="Search student, email, or ID"
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-8 pr-3 text-xs text-slate-800 outline-none focus:border-[#4A0E17] focus:ring-2 focus:ring-[#4A0E17]/10"
            />
          </div>
          <select
            value={academicYear}
            onChange={handleAcademicYearChange}
            aria-label="Filter by academic year"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 outline-none focus:border-[#4A0E17] xl:w-44"
          >
            {academicYearOptions.map((year) => {
              const activeYearValue =
                catalogActivePeriod?.academicYear ||
                activePeriod?.academicYear ||
                "";
              const activeStart = Number(String(activeYearValue).slice(0, 4));
              const yearStart = Number(String(year).slice(0, 4));
              const isCurrent = year === activeYearValue;
              const isUpcoming = Boolean(
                activeStart && yearStart > activeStart,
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
          <select
            value={semester}
            onChange={handleSemesterChange}
            aria-label="Filter by semester"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 outline-none focus:border-[#4A0E17] xl:w-40"
          >
            <option value="all">All semesters</option>
            {semesterOptions.map((term) => (
              <option
                key={term}
                value={term}
                disabled={isSemesterUpcoming(term)}
                className={isSemesterUpcoming(term) ? "text-slate-400" : ""}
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
          <select
            value={collectionId}
            onChange={setFilter(setCollectionId)}
            aria-label="Filter by collection"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 outline-none focus:border-[#4A0E17] xl:w-52"
          >
            <option value="all">All collections</option>
            {collectionOptions.map((option) => (
              <option key={option.id} value={option.id}>
                {option.title}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={setFilter(setStatusFilter)}
            aria-label="Filter by payment status"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 outline-none focus:border-[#4A0E17] xl:w-40"
          >
            <option value="all">All statuses</option>
            <option value="paid">Paid</option>
            <option value="pending">Pending</option>
            <option value="unpaid">Unpaid</option>
          </select>
          <label className="flex items-center gap-2 text-[11px] font-semibold text-slate-600">
            <input
              type="checkbox"
              checked={includeAll}
              onChange={handleIncludeAll}
              className="h-3.5 w-3.5 accent-[#4A0E17]"
            />
            Include pending and rejected
          </label>
          <button
            type="button"
            onClick={clearFilters}
            className="self-start text-[11px] font-bold text-[#4A0E17] underline underline-offset-2 xl:self-auto"
          >
            Clear filters
          </button>
        </div>

        <div className="flex-1 overflow-auto">
          <table className="w-full min-w-[1280px] border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 bg-slate-100 text-[10px] font-black uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Student</th>
                <th className="px-4 py-3">Student ID</th>
                <th className="px-4 py-3">Year / Section</th>
                <th className="px-4 py-3">Collection</th>
                <th className="px-4 py-3">Term</th>
                <th className="px-4 py-3 text-right">Amount Due</th>
                <th className="px-4 py-3 text-right">Paid</th>
                <th className="px-4 py-3 text-right">Balance</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Date Paid</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleRows.map((row) => (
                <tr key={row.key} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3">
                    <p className="font-bold text-slate-800">
                      {row.studentName}
                    </p>
                    {row.email && (
                      <p className="mt-0.5 text-[10px] text-slate-400">
                        {row.email}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    {row.studentId || "Not set"}
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    {[row.yearLevel, row.section]
                      .filter(Boolean)
                      .join(" • ") || "Not set"}
                  </td>
                  <td className="px-4 py-3 font-semibold text-slate-700">
                    {row.collection}
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    {row.academicYear || row.semester
                      ? [
                          row.academicYear ? `AY ${row.academicYear}` : "",
                          row.semester,
                        ]
                          .filter(Boolean)
                          .join(" • ")
                      : "Not set"}
                  </td>
                  <td className="px-4 py-3 text-right font-bold text-slate-800">
                    {formatAmount(row.amountDue)}
                  </td>
                  <td className="px-4 py-3 text-right font-bold text-emerald-700">
                    {formatAmount(row.amountPaid)}
                  </td>
                  <td className="px-4 py-3 text-right font-bold text-rose-700">
                    {formatAmount(row.balance)}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full border px-2.5 py-1 text-[10px] font-black ${STATUS_META[row.status].className}`}
                    >
                      {STATUS_META[row.status].label}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    {row.status === "paid" ? formatDate(row.paidAt) : "-"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {visibleRows.length === 0 && (
            <div className="py-16 text-center text-xs text-slate-400">
              {loading && !remoteFees
                ? "Loading dues collections..."
                : "No records match the selected filters."}
            </div>
          )}
        </div>

        <div className="flex flex-col gap-3 border-t border-slate-200 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[11px] font-medium text-slate-500">
            Showing{" "}
            {totalRecords === 0
              ? 0
              : `${startIndex + 1}-${Math.min(
                  startIndex + pageSize,
                  totalRecords,
                )}`}{" "}
            of {totalRecords} records
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-[11px] font-semibold text-slate-500">
              Rows
              <select
                value={pageSize}
                onChange={(event) => {
                  setPageSize(Number(event.target.value));
                  setPage(1);
                }}
                className="ml-1.5 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-[11px] font-bold text-slate-700"
              >
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
            </label>
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => setPage(currentPage - 1)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Previous
            </button>
            <span className="text-[11px] font-bold text-slate-600">
              {currentPage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={currentPage >= totalPages}
              onClick={() => setPage(currentPage + 1)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
