import { useCallback, useEffect, useMemo, useState } from "react";
import { LoaderCircle, RefreshCw } from "lucide-react";
import API from "../../api/axios";
import { confirmDialog } from "../confirmModal";
import { useToast } from "../../util/toastContext";
import { useRealtimeRefresh } from "../../util/useRealtimeRefresh";
import { formatAttendanceFineReason } from "../../util/attendanceFine";

const formatAmount = (value) =>
  `₱${Number(value || 0).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const formatDate = (value) =>
  value
    ? new Date(value).toLocaleDateString("en-PH", { dateStyle: "medium" })
    : "-";

const STATUS_META = {
  UNPAID: {
    label: "Unpaid",
    className: "border-rose-200 bg-rose-50 text-rose-700",
  },
  PAID: {
    label: "Paid",
    className: "border-emerald-200 bg-emerald-50 text-emerald-700",
  },
  WAIVED: {
    label: "Exempted",
    className: "border-amber-200 bg-amber-50 text-amber-800",
  },
};

const WAIVER_REASONS = [
  "Approved excuse",
  "Medical emergency",
  "Officer discretion",
];

const PAGE_SIZE = 10;

const fineStudentName = (fine) =>
  fine.student?.name || fine.member?.name || "Student not recorded";
const fineStudentMeta = (fine) =>
  fine.member?.idNumber || fine.student?.email || "";

export default function AttendanceFinesManager({ canExempt = true }) {
  const { showToast } = useToast();
  const [fines, setFines] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [actionId, setActionId] = useState("");
  const [actionError, setActionError] = useState("");

  const loadFines = useCallback(async () => {
    setIsLoading(true);
    setError("");
    try {
      const response = await API.get("/events/attendance/fines");
      const nextFines = Array.isArray(response.data) ? response.data : [];
      setFines(nextFines);
    } catch (requestError) {
      setError(
        requestError.message || "Unable to load organization attendance fines.",
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(loadFines, 0);
    return () => window.clearTimeout(timer);
  }, [loadFines]);

  useRealtimeRefresh(["events", "payments"], loadFines);

  const filteredFines = useMemo(() => {
    const term = search.trim().toLowerCase();
    return fines.filter((fine) => {
      if (statusFilter !== "ALL" && fine.status !== statusFilter) return false;
      if (!term) return true;
      return [
        fineStudentName(fine),
        fineStudentMeta(fine),
        fine.event?.title,
        formatAttendanceFineReason(fine.reason, fine.missedCheckpoints),
      ]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(term));
    });
  }, [fines, search, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredFines.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const visibleFines = filteredFines.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE,
  );
  const rangeStart =
    filteredFines.length === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1;
  const rangeEnd = Math.min(currentPage * PAGE_SIZE, filteredFines.length);

  const summary = useMemo(
    () =>
      fines.reduce(
        (state, fine) => {
          const amount = Number(fine.amount || 0);
          state.total += amount;
          if (fine.status === "PAID") {
            state.paidCount += 1;
            state.paidTotal += amount;
          } else if (fine.status === "WAIVED") {
            state.waivedCount += 1;
            state.waivedTotal += amount;
          } else {
            state.unpaidCount += 1;
            state.unpaidTotal += amount;
          }
          return state;
        },
        {
          total: 0,
          paidCount: 0,
          paidTotal: 0,
          waivedCount: 0,
          waivedTotal: 0,
          unpaidCount: 0,
          unpaidTotal: 0,
        },
      ),
    [fines],
  );

  const handleWaive = async (fine) => {
    const reason = await confirmDialog({
      title: "Exempt attendance fine?",
      message: `Mark the ${formatAmount(fine.amount)} fine for ${fineStudentName(
        fine,
      )} as exempted? This will satisfy the attendance fine requirement in clearance.`,
      confirmLabel: "Exempt",
      tone: "warning",
      prompt: {
        label: "Exemption reason",
        placeholder: "Explain why this fine is exempted",
        presets: WAIVER_REASONS,
        required: true,
        requiredMessage: "An exemption reason is required.",
      },
    });
    if (reason === null) return;

    setActionId(String(fine._id));
    setActionError("");
    try {
      await API.patch(`/events/attendance/fines/${fine._id}/waive`, { reason });
      showToast("Attendance fine marked as exempted.", "success");
      await loadFines();
    } catch (requestError) {
      const message =
        requestError.message || "Unable to waive the attendance fine.";
      setActionError(message);
      showToast(message, "error");
    } finally {
      setActionId("");
    }
  };

  const handleUnwaive = async (fine) => {
    const confirmed = await confirmDialog({
      title: "Reopen attendance fine?",
      message: `Reopen the ${formatAmount(fine.amount)} fine for ${fineStudentName(
        fine,
      )}? The student will need to settle it again.`,
      confirmLabel: "Reopen",
      tone: "warning",
    });
    if (!confirmed) return;

    setActionId(String(fine._id));
    setActionError("");
    try {
      await API.patch(`/events/attendance/fines/${fine._id}/unwaive`);
      showToast("Attendance fine reopened.", "success");
      await loadFines();
    } catch (requestError) {
      const message =
        requestError.message || "Unable to reopen the attendance fine.";
      setActionError(message);
      showToast(message, "error");
    } finally {
      setActionId("");
    }
  };

  return (
    <section className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
      <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-base font-extrabold text-[#4A0E17]">
            Attendance fines
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            {canExempt
              ? "Waive a fine or reopen an exemption. Payments are handled by the treasurer."
              : "View fines and total fines. Cash payments are recorded in the payment verification tab."}
          </p>
        </div>
        <button
          type="button"
          onClick={loadFines}
          disabled={isLoading}
          className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`}
          />
          Refresh
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2">
          <p className="text-[9px] font-black uppercase tracking-wide text-rose-500">
            Unpaid total
          </p>
          <p className="mt-0.5 text-base font-black text-rose-800">
            {formatAmount(summary.unpaidTotal)}
          </p>
          <p className="text-[10px] font-semibold text-rose-600">
            {summary.unpaidCount} fine{summary.unpaidCount === 1 ? "" : "s"}
          </p>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2">
          <p className="text-[9px] font-black uppercase tracking-wide text-emerald-600">
            Paid total
          </p>
          <p className="mt-0.5 text-base font-black text-emerald-800">
            {formatAmount(summary.paidTotal)}
          </p>
          <p className="text-[10px] font-semibold text-emerald-700">
            {summary.paidCount} fine{summary.paidCount === 1 ? "" : "s"}
          </p>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2">
          <p className="text-[9px] font-black uppercase tracking-wide text-amber-600">
            Exempted total
          </p>
          <p className="mt-0.5 text-base font-black text-amber-800">
            {formatAmount(summary.waivedTotal)}
          </p>
          <p className="text-[10px] font-semibold text-amber-700">
            {summary.waivedCount} fine{summary.waivedCount === 1 ? "" : "s"}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
          <p className="text-[9px] font-black uppercase tracking-wide text-slate-400">
            Total fines
          </p>
          <p className="mt-0.5 text-base font-black text-slate-800">
            {formatAmount(summary.total)}
          </p>
          <p className="text-[10px] font-semibold text-slate-500">
            {fines.length} record{fines.length === 1 ? "" : "s"}
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative min-w-[220px] flex-1">
          <input
            type="search"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
            placeholder="Search student, event, or reason"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-[#4A0E17] focus:ring-2 focus:ring-[#4A0E17]/10"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(event) => {
            setStatusFilter(event.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 outline-none focus:border-[#4A0E17] sm:w-44"
        >
          <option value="ALL">All statuses</option>
          <option value="UNPAID">Unpaid</option>
          <option value="PAID">Paid</option>
          <option value="WAIVED">Exempted</option>
        </select>
      </div>

      {(error || actionError) && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
          {error || actionError}
        </div>
      )}

      <div className="overflow-auto rounded-xl border border-slate-200">
        <table className="w-full min-w-[900px] border-collapse text-left text-xs">
          <thead className="bg-slate-100 text-[10px] font-black uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-3 py-3">Student</th>
              <th className="px-3 py-3">Event</th>
              <th className="px-3 py-3">Reason</th>
              <th className="px-3 py-3 text-right">Amount</th>
              <th className="px-3 py-3">Status</th>
              <th className="px-3 py-3">Date</th>
              <th className="px-3 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {visibleFines.map((fine) => {
              return (
                <tr key={fine._id} className="hover:bg-slate-50/70">
                  <td className="px-3 py-3">
                    <p className="font-bold text-slate-800">
                      {fineStudentName(fine)}
                    </p>
                    <p className="text-[10px] text-slate-500">
                      {fineStudentMeta(fine) || "No student ID"}
                    </p>
                  </td>
                  <td className="px-3 py-3 text-slate-600">
                    {fine.event?.title || "Untitled event"}
                  </td>
                  <td className="px-3 py-3 text-slate-600">
                    <p>{formatAttendanceFineReason(fine.reason, fine.missedCheckpoints)}</p>
                    {fine.status === "WAIVED" && fine.waiverReason && (
                      <p className="mt-1 text-[10px] font-semibold text-amber-700">
                        Exempted: {fine.waiverReason}
                      </p>
                    )}
                  </td>
                  <td className="px-3 py-3 text-right font-bold text-slate-800">
                    {formatAmount(fine.amount)}
                  </td>
                  <td className="px-3 py-3">
                    <span
                      className={`inline-flex rounded-full border px-2.5 py-1 text-[10px] font-black ${
                        STATUS_META[fine.status]?.className ||
                        STATUS_META.UNPAID.className
                      }`}
                    >
                      {STATUS_META[fine.status]?.label || "Unpaid"}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-slate-500">
                    {formatDate(fine.createdAt)}
                  </td>
                  <td className="px-3 py-3">
                    <div className="flex justify-end gap-2">
                      {canExempt && fine.status === "UNPAID" && (
                        <button
                          type="button"
                          onClick={() => handleWaive(fine)}
                          disabled={actionId === String(fine._id)}
                          className="rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-[10px] font-bold text-amber-800 hover:bg-amber-50 disabled:opacity-50"
                        >
                          {actionId === String(fine._id)
                            ? "Saving..."
                            : "Exempt"}
                        </button>
                      )}
                      {canExempt && fine.status === "WAIVED" && (
                        <button
                          type="button"
                          onClick={() => handleUnwaive(fine)}
                          disabled={actionId === String(fine._id)}
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[10px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        >
                          {actionId === String(fine._id)
                            ? "Saving..."
                            : "Reopen"}
                        </button>
                      )}
                      {fine.status === "PAID" && (
                        <span className="text-[10px] font-semibold text-emerald-700">
                          Settled
                        </span>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!isLoading && filteredFines.length === 0 && (
          <div className="py-12 text-center text-xs text-slate-400">
            No attendance fines match the selected filters.
          </div>
        )}
        {isLoading && (
          <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-400">
            <LoaderCircle className="h-4 w-4 animate-spin" />
            Loading attendance fines...
          </div>
        )}
      </div>

      <div className="flex flex-col gap-2 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between">
        <p>
          Showing{" "}
          <span className="font-bold text-slate-700">{rangeStart}</span> to{" "}
          <span className="font-bold text-slate-700">{rangeEnd}</span> of{" "}
          <span className="font-bold text-slate-700">
            {filteredFines.length}
          </span>{" "}
          fine{filteredFines.length === 1 ? "" : "s"}
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPage(Math.max(1, currentPage - 1))}
            disabled={currentPage <= 1}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Previous
          </button>
          <span className="font-bold text-slate-700">
            Page {currentPage} of {totalPages}
          </span>
          <button
            type="button"
            onClick={() => setPage(Math.min(totalPages, currentPage + 1))}
            disabled={currentPage >= totalPages}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Next
          </button>
        </div>
      </div>

    </section>
  );
}
