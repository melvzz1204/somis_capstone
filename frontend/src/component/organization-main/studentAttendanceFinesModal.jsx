import { useEffect, useMemo, useState } from "react";
import { LoaderCircle, Search, X } from "lucide-react";
import API from "../../api/axios";
import AttendanceFinePaymentModal from "./AttendanceFinePaymentModal";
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

const PAGE_SIZE = 10;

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
    className: "border-slate-200 bg-slate-100 text-slate-600",
  },
};

export default function StudentAttendanceFinesModal({
  isOpen,
  initialFines = [],
  attendanceRows = [],
  pendingFineIds = [],
  organization = null,
  onViewEvent,
  onPaid,
  onClose,
}) {
  const [fines, setFines] = useState(initialFines);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [isPaymentOpen, setIsPaymentOpen] = useState(false);
  const [paymentFines, setPaymentFines] = useState([]);

  useEffect(() => {
    if (!isOpen) return undefined;
    let active = true;

    API.get("/events/attendance/fines/mine", {
      params: { includeWaived: "true" },
    })
      .then((response) => {
        if (!active) return;
        const data = response.data || [];
        setFines(Array.isArray(data) ? data : []);
      })
      .catch((requestError) => {
        if (!active) return;
        setError(
          requestError.message || "Unable to load your attendance fines.",
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isOpen, reloadKey]);

  const summary = useMemo(
    () =>
      fines.reduce(
        (state, fine) => {
          state.count += 1;
          if (fine.status === "PAID") {
            state.paid += 1;
            state.paidTotal += Number(fine.amount || 0);
          } else if (fine.status === "WAIVED") {
            state.waived += 1;
            state.waivedTotal += Number(fine.amount || 0);
          } else {
            state.unpaid += 1;
            state.unpaidTotal += Number(fine.amount || 0);
          }
          return state;
        },
        {
          count: 0,
          unpaid: 0,
          paid: 0,
          waived: 0,
          unpaidTotal: 0,
          paidTotal: 0,
          waivedTotal: 0,
        },
      ),
    [fines],
  );

  const pendingFineIdSet = useMemo(
    () => new Set(pendingFineIds.map((id) => String(id))),
    [pendingFineIds],
  );
  const payableFines = useMemo(
    () =>
      fines.filter(
        (fine) =>
          fine.status === "UNPAID" &&
          !pendingFineIdSet.has(String(fine._id)),
      ),
    [fines, pendingFineIdSet],
  );
  const payableGroups = useMemo(() => {
    const groups = new Map();
    payableFines.forEach((fine) => {
      const org =
        fine.org && typeof fine.org === "object" && fine.org.name
          ? fine.org
          : null;
      const orgId = String(org?._id || fine.org || "organization");
      if (!groups.has(orgId)) {
        groups.set(orgId, { id: orgId, org, fines: [], total: 0 });
      }
      const group = groups.get(orgId);
      group.fines.push(fine);
      group.total += Number(fine.amount || 0);
    });
    return [...groups.values()];
  }, [payableFines]);
  const paymentOrganization =
    paymentFines[0]?.org &&
    typeof paymentFines[0].org === "object" &&
    paymentFines[0].org.name
      ? paymentFines[0].org
      : organization;

  const filteredFines = useMemo(() => {
    const term = search.trim().toLowerCase();
    return fines.filter((fine) => {
      if (statusFilter !== "all" && fine.status !== statusFilter) return false;
      if (!term) return true;
      return [
        fine.event?.title,
        formatAttendanceFineReason(fine.reason, fine.missedCheckpoints),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(term);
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

  const recordByEvent = useMemo(() => {
    const map = new Map();
    attendanceRows.forEach(({ record, event }) => {
      const id = String(
        event?._id || record?.event?._id || record?.event || "",
      );
      if (id) map.set(id, { record, event });
    });
    return map;
  }, [attendanceRows]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-sm"
      role="presentation"
      onMouseDown={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="student-fines-title"
        className="flex h-[92vh] w-[98vw] max-w-6xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 bg-[#4A0E17] px-5 py-4 text-white">
          <div>
            <p className="text-[9px] font-black uppercase tracking-[0.2em] text-[#D4AF37]">
              Student records
            </p>
            <h3 id="student-fines-title" className="mt-1 text-lg font-black">
              Attendance Fines
            </h3>
            <p className="mt-0.5 text-xs text-rose-100/80">
              {summary.count} fine{summary.count === 1 ? "" : "s"} recorded
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close attendance fines"
            className="shrink-0 rounded-lg border border-white/20 bg-white/10 p-1.5 text-white hover:bg-white/20"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2 px-5 py-3 sm:grid-cols-3 lg:grid-cols-6">
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2">
            <p className="text-[9px] font-black uppercase tracking-wide text-rose-500">
              Unpaid total
            </p>
            <p className="mt-0.5 text-base font-black text-rose-800">
              {formatAmount(summary.unpaidTotal)}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white px-3 py-2">
            <p className="text-[9px] font-black uppercase tracking-wide text-slate-400">
              Unpaid fines
            </p>
            <p className="mt-0.5 text-base font-black text-slate-800">
              {summary.unpaid}
            </p>
          </div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2">
            <p className="text-[9px] font-black uppercase tracking-wide text-emerald-600">
              Paid total
            </p>
            <p className="mt-0.5 text-base font-black text-emerald-800">
              {formatAmount(summary.paidTotal)}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white px-3 py-2">
            <p className="text-[9px] font-black uppercase tracking-wide text-slate-400">
              Paid fines
            </p>
            <p className="mt-0.5 text-base font-black text-slate-800">
              {summary.paid}
            </p>
          </div>
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2">
            <p className="text-[9px] font-black uppercase tracking-wide text-amber-600">
              Exempted total
            </p>
            <p className="mt-0.5 text-base font-black text-amber-800">
              {formatAmount(summary.waivedTotal)}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white px-3 py-2">
            <p className="text-[9px] font-black uppercase tracking-wide text-slate-400">
              Exempted fines
            </p>
            <p className="mt-0.5 text-base font-black text-slate-800">
              {summary.waived}
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-3 border-b border-slate-100 bg-rose-50/60 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-bold text-rose-900">
              {payableFines.length > 0
                ? `${payableFines.length} unpaid fine${
                    payableFines.length === 1 ? "" : "s"
                  } ready to settle`
                : summary.unpaid > 0
                  ? "Unpaid fines are waiting for treasurer verification"
                  : "No unpaid attendance fines"}
            </p>
            <p className="mt-0.5 text-[11px] text-rose-700">
              GCash receipts are validated, then submitted for treasurer
              verification before fines are marked as paid.
            </p>
          </div>
          {payableGroups.length === 1 && (
            <button
              type="button"
              onClick={() => {
                setPaymentFines(payableGroups[0].fines);
                setIsPaymentOpen(true);
              }}
              className="rounded-lg bg-[#4A0E17] px-4 py-2 text-xs font-bold text-white hover:bg-[#601520]"
            >
              Pay unpaid fines
            </button>
          )}
          {payableGroups.length > 1 && (
            <div className="flex flex-wrap items-center justify-end gap-2">
              {payableGroups.map((group) => (
                <button
                  key={group.id}
                  type="button"
                  onClick={() => {
                    setPaymentFines(group.fines);
                    setIsPaymentOpen(true);
                  }}
                  className="rounded-lg bg-[#4A0E17] px-3 py-2 text-xs font-bold text-white hover:bg-[#601520]"
                >
                  {group.org?.name || group.org?.acronym || "Organization"}:{" "}
                  {formatAmount(group.total)}
                </button>
              ))}
            </div>
          )}
        </div>

        {error && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-y border-rose-100 bg-rose-50 px-5 py-2 text-[11px] font-semibold text-rose-700">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                setError("");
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
            Loading attendance fines...
          </div>
        )}

        <div className="flex flex-col gap-2 border-y border-slate-100 bg-slate-50/70 px-5 py-3 sm:flex-row sm:items-center">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
              placeholder="Search event or reason"
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-8 pr-3 text-xs text-slate-800 outline-none focus:border-[#4A0E17] focus:ring-2 focus:ring-[#4A0E17]/10"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(event) => {
              setStatusFilter(event.target.value);
              setPage(1);
            }}
            aria-label="Filter fines by status"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 outline-none focus:border-[#4A0E17] sm:w-44"
          >
            <option value="all">All statuses</option>
            <option value="UNPAID">Unpaid</option>
            <option value="PAID">Paid</option>
            <option value="WAIVED">Exempted</option>
          </select>
        </div>

        <div className="flex-1 overflow-auto">
          <table className="w-full min-w-[940px] border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 bg-slate-100 text-[10px] font-black uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Event</th>
                <th className="px-4 py-3">Reason</th>
                <th className="px-4 py-3">Missed</th>
                <th className="px-4 py-3">Rate</th>
                <th className="px-4 py-3 text-right">Amount</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Attendance</th>
                <th className="px-4 py-3">Date issued</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleFines.map((fine) => {
                const eventId = String(fine.event?._id || "");
                const matched = recordByEvent.get(eventId);
                const summary =
                  matched ||
                  (fine.event
                    ? {
                        event: fine.event,
                        record: {
                          _id: `fine-${fine._id}`,
                          event: fine.event,
                          status: "Pending",
                          days: [],
                        },
                      }
                    : null);
                const isPending =
                  fine.status === "UNPAID" &&
                  pendingFineIdSet.has(String(fine._id));

                return (
                  <tr key={fine._id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-bold text-slate-800">
                      {fine.event?.title || "Untitled event"}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {formatAttendanceFineReason(
                        fine.reason,
                        fine.missedCheckpoints,
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {fine.missedCheckpoints ?? "-"}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {fine.rate != null ? formatAmount(fine.rate) : "-"}
                    </td>
                    <td className="px-4 py-3 text-right font-bold text-slate-800">
                      {formatAmount(fine.amount)}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-1 text-[10px] font-black ${
                          isPending
                            ? "border-amber-200 bg-amber-50 text-amber-700"
                            : STATUS_META[fine.status]?.className ||
                              STATUS_META.UNPAID.className
                        }`}
                      >
                        {isPending
                          ? "Pending"
                          : STATUS_META[fine.status]?.label || "Unpaid"}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {summary ? (
                        <button
                          type="button"
                          onClick={() => onViewEvent?.(summary)}
                          className="rounded-lg border border-[#4A0E17]/30 bg-white px-3 py-1.5 text-[10px] font-bold text-[#4A0E17] hover:bg-[#4A0E17]/5"
                        >
                          Attendance
                        </button>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {formatDate(fine.createdAt)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {filteredFines.length === 0 && (
            <div className="py-16 text-center text-xs text-slate-400">
              {loading
                ? "Loading attendance fines..."
                : "No attendance fines match the selected filters."}
            </div>
          )}
        </div>

        <div className="flex flex-col gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[11px] font-medium text-slate-500">
            Showing <span className="font-bold text-slate-700">{rangeStart}</span>{" "}
            to <span className="font-bold text-slate-700">{rangeEnd}</span> of{" "}
            <span className="font-bold text-slate-700">
              {filteredFines.length}
            </span>{" "}
            fine{filteredFines.length === 1 ? "" : "s"}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setPage(Math.max(1, currentPage - 1))}
              disabled={currentPage <= 1}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Previous
            </button>
            <span className="text-[11px] font-bold text-slate-700">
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
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50"
            >
              Close
            </button>
          </div>
        </div>
      </div>
      <AttendanceFinePaymentModal
        isOpen={isPaymentOpen}
        fines={paymentFines}
        organization={paymentOrganization}
        onClose={() => {
          setIsPaymentOpen(false);
          setPaymentFines([]);
        }}
        onSubmitted={() => {
          setReloadKey((value) => value + 1);
          onPaid?.();
        }}
      />
    </div>
  );
}
