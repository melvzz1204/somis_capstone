import { useCallback, useEffect, useMemo, useState } from "react";
import { Eye, ImageOff, X } from "lucide-react";
import { useRealtimeRefresh } from "../../util/useRealtimeRefresh";
import API from "../../api/axios";
import PaymentStatusBadge from "./PaymentStatusBadge";
import { confirmDialog } from "../confirmModal";
import { REJECTION_REASONS } from "../../util/resolutionStatus";
import { useAcademicPeriods } from "../../util/useAcademicPeriods";
import { useActivePeriodSync } from "../../util/useActivePeriodSync";
import {
  getPeriodState,
  isPeriodReadOnly,
} from "../../util/academicPeriod";
import PeriodSelector, { ArchivedPeriodNote } from "./PeriodSelector";

const FILTERS = ["PENDING_MANUAL_REVIEW", "VERIFIED"];
const REFRESH_INTERVAL_MS = 15000;
const PAGE_SIZE = 10;

const formatCurrency = (amount) =>
  new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2,
  }).format(Number(amount || 0));

const resolveReceiptUrl = (value) => {
  const url = String(value || "").trim();
  if (!url) return "";
  if (/^https?:\/\//i.test(url) || url.startsWith("data:")) return url;
  const apiBase = String(API.defaults.baseURL || "");
  const origin = apiBase.replace(/\/api\/v\d+\/?$/i, "");
  return `${origin}${url.startsWith("/") ? url : `/${url}`}`;
};

const formatVerifiedParts = (value) => {
  if (!value) return { date: "Not yet verified", time: "" };
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return { date: "Not available", time: "" };
  }

  return {
    date: new Intl.DateTimeFormat("en-PH", {
      month: "short",
      day: "numeric",
      year: "numeric",
    }).format(date),
    time: new Intl.DateTimeFormat("en-PH", {
      hour: "numeric",
      minute: "2-digit",
    }).format(date),
  };
};

const formatMethod = (method) => {
  if (method === "AUTOMATE_SMS") return "Legacy SMS";
  if (method === "BULK_STATEMENT") return "Bulk statement";
  if (method === "PAYMONGO") return "PayMongo";
  if (method === "CASH_MANUAL") return "Cash";
  if (method === "OCR") return "GCash receipt";
  return "Manual";
};

/**
 * Organization-scoped payment verification audit for Treasurer accounts.
 */
export default function TreasurerPaymentAudit({ academicPeriodKey = "" }) {
  const [statusFilter, setStatusFilter] = useState("PENDING_MANUAL_REVIEW");
  const [collectionFilter, setCollectionFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [page, setPage] = useState(1);
  const [payments, setPayments] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionId, setActionId] = useState("");
  const [actionError, setActionError] = useState("");
  const [receiptPayment, setReceiptPayment] = useState(null);
  const [receiptImageError, setReceiptImageError] = useState(false);
  const [selectedPeriod, setSelectedPeriod] = useState(() => {
    const [academicYear, semester] = academicPeriodKey.split(":");
    return { academicYear: academicYear || "", semester: semester || "" };
  });
  const { periods: academicPeriods, active: catalogActivePeriod } =
    useAcademicPeriods();
  useActivePeriodSync(catalogActivePeriod, (period) => {
    setSelectedPeriod({
      academicYear: period.academicYear,
      semester: period.semester || "",
    });
  });
  const periodState = getPeriodState(selectedPeriod, catalogActivePeriod);
  const isReadOnlyPeriod = isPeriodReadOnly(
    selectedPeriod,
    catalogActivePeriod,
  );

  const openReceipt = (payment) => {
    setReceiptImageError(false);
    setReceiptPayment(payment);
  };

  const closeReceipt = () => {
    setReceiptImageError(false);
    setReceiptPayment(null);
  };

  const handleVerify = async (payment, decision) => {
    if (isReadOnlyPeriod) {
      setActionError(
        periodState === "closed"
          ? "Closed semester is read-only. Switch to the current semester to verify payments."
          : "Archived academic year is read-only. Switch to the current academic year to verify payments.",
      );
      return;
    }
    let remarks = "";
    if (decision === "Rejected") {
      const input = await confirmDialog({
        title: "Reject payment?",
        message: `Provide a reason for rejecting the ${formatCurrency(payment.claimedAmount)} payment.`,
        confirmLabel: "Reject",
        tone: "danger",
        prompt: {
          label: "Reason",
          placeholder: "Add details for the student",
          presets: REJECTION_REASONS,
          required: true,
          requiredMessage: "A rejection reason is required.",
        },
      });
      if (input === null) return;
      remarks = input.trim();
      if (!remarks) {
        setActionError("A rejection reason is required.");
        return;
      }
    } else {
      const studentLabel =
        payment.student?.name || payment.member?.name || "this student";
      const referenceLabel = payment.referenceNumber
        ? ` Reference No. ${payment.referenceNumber}.`
        : "";
      const confirmed = await confirmDialog({
        title: "Manually verify payment?",
        message: `You are about to manually mark the ${formatCurrency(
          payment.claimedAmount,
        )} payment from ${studentLabel} as received.${referenceLabel} This payment is waiting for verification. Confirm that the reference and amount match the official statement before continuing. This cannot be undone.`,
        confirmLabel: "I confirm receipt",
        cancelLabel: "Cancel",
        tone: "warning",
      });
      if (!confirmed) return;
    }
    setActionId(payment._id);
    setActionError("");
    try {
      const response = await API.patch(`/payments/${payment._id}/verify`, {
        decision,
        remarks,
      });
      const updated = response.data || response;
      setPayments((current) =>
        current.map((item) => (item._id === payment._id ? updated : item)),
      );
    } catch (requestError) {
      setActionError(requestError.message || "Unable to save the decision.");
    } finally {
      setActionId("");
    }
  };

  const loadPayments = useCallback(
    async (signal) => {
      try {
        const response = await API.get("/payments/audit", {
          signal,
          params: {
            academicYear: selectedPeriod.academicYear,
            semester: selectedPeriod.semester,
          },
        });
        setPayments(Array.isArray(response.data) ? response.data : []);
        setError("");
      } catch (requestError) {
        if (requestError.originalError?.code === "ERR_CANCELED") return;
        setError(requestError.message || "Unable to load the payment audit.");
      } finally {
        if (!signal?.aborted) setIsLoading(false);
      }
    },
    [
      selectedPeriod.academicYear,
      selectedPeriod.semester,
    ],
  );

  useRealtimeRefresh(["payments", "fees"], () => loadPayments());

  useEffect(() => {
    const controller = new AbortController();
    const initialRequestId = window.setTimeout(
      () => loadPayments(controller.signal),
      0,
    );    const intervalId = window.setInterval(
      () => loadPayments(),
      REFRESH_INTERVAL_MS,
    );

    return () => {
      controller.abort();
      window.clearTimeout(initialRequestId);
      window.clearInterval(intervalId);
    };
  }, [loadPayments, academicPeriodKey]);

  const collectionOptions = useMemo(() => {
    const map = new Map();
    const addFee = (fee) => {
      const id = String(fee?._id || fee || "");
      if (!id) return;
      if (!map.has(id)) map.set(id, fee?.title || "Untitled collection");
    };
    payments.forEach((payment) => {
      addFee(payment.fee);
      (payment.feeAllocations || []).forEach((allocation) =>
        addFee(allocation.fee),
      );
    });
    return [...map.entries()]
      .map(([id, title]) => ({ id, title }))
      .sort((a, b) => a.title.localeCompare(b.title));
  }, [payments]);

  const paymentFeeIds = (payment) => {
    const ids = new Set();
    const addFee = (fee) => {
      const id = String(fee?._id || fee || "");
      if (id) ids.add(id);
    };
    addFee(payment.fee);
    (payment.feeAllocations || []).forEach((allocation) =>
      addFee(allocation.fee),
    );
    return ids;
  };

  // Combined search, collection, and status filter logic. The tab counts are
  // computed from the search and collection scope so they stay useful while
  // filtering by one dues collection.
  const query = searchQuery.trim().toLowerCase();
  const scopedPayments = payments.filter((payment) => {
    if (
      collectionFilter !== "all" &&
      !paymentFeeIds(payment).has(collectionFilter)
    ) {
      return false;
    }

    if (!query) return true;

    const studentName = payment.student?.name?.toLowerCase() || "";
    const studentEmail = payment.student?.email?.toLowerCase() || "";
    const memberName = payment.member?.name?.toLowerCase() || "";
    const refNumber = payment.referenceNumber?.toLowerCase() || "";
    const receiptNumber = payment.cashReceiptNumber?.toLowerCase() || "";
    const fineLabels = (payment.fineAllocations || [])
      .map((allocation) => allocation.fine?.event?.title)
      .filter(Boolean)
      .join(" ")
      .toLowerCase();

    return (
      studentName.includes(query) ||
      studentEmail.includes(query) ||
      memberName.includes(query) ||
      refNumber.includes(query) ||
      receiptNumber.includes(query) ||
      fineLabels.includes(query)
    );
  });

  const filteredPayments = scopedPayments.filter(
    (payment) => payment.status === statusFilter,
  );

  const totalPages = Math.max(1, Math.ceil(filteredPayments.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const visiblePayments = filteredPayments.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE,
  );
  const rangeStart =
    filteredPayments.length === 0
      ? 0
      : (currentPage - 1) * PAGE_SIZE + 1;
  const rangeEnd = Math.min(
    currentPage * PAGE_SIZE,
    filteredPayments.length,
  );
  const statusCounts = scopedPayments.reduce(
    (counts, payment) => {
      if (payment.status === "PENDING_MANUAL_REVIEW") counts.pending += 1;
      if (payment.status === "VERIFIED") counts.verified += 1;
      return counts;
    },
    { pending: 0, verified: 0 },
  );

  return (
    <section className="space-y-4" aria-labelledby="payment-audit-heading">
      <div className="flex flex-col gap-3 border-b border-slate-100 pb-4">
        <div>
          <h3
            id="payment-audit-heading"
            className="text-base font-bold text-[#4A0E17]"
          >
            Payment Verification Audit
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Pending and verified GCash and over-the-counter cash payment
            records, including attendance fines.
          </p>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <PeriodSelector
            periods={academicPeriods}
            value={selectedPeriod}
            onChange={setSelectedPeriod}
            className="w-full sm:w-80"
          />
          <ArchivedPeriodNote
            visible={isReadOnlyPeriod}
            state={periodState}
          />
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          {/* Search Input */}
          <div className="relative">
            <svg
              className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
              />
            </svg>
            <input
              type="text"
              placeholder="Search student or ref #..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              className="w-full sm:w-60 pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#4A0E17] focus:border-[#4A0E17] transition-all"
            />
          </div>

          {/* Dues Collection Filter */}
          <select
            value={collectionFilter}
            onChange={(event) => {
              setCollectionFilter(event.target.value);
              setPage(1);
            }}
            aria-label="Filter by dues collection"
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition-all focus:border-[#4A0E17] focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#4A0E17] sm:w-56"
          >
            <option value="all">All dues collections</option>
            {collectionOptions.map((option) => (
              <option key={option.id} value={option.id}>
                {option.title}
              </option>
            ))}
          </select>

          {/* Status Filter Toggle */}
          <div
            className="inline-flex w-auto flex-row border border-slate-200 bg-slate-50 p-1"
            role="group"
            aria-label="Payment status filter"
          >
            {FILTERS.map((filter) => {
              const label =
                filter === "PENDING_MANUAL_REVIEW"
                  ? "Pending"
                  : filter === "VERIFIED"
                    ? "Verified"
                    : filter;
              const count =
                filter === "PENDING_MANUAL_REVIEW"
                  ? statusCounts.pending
                  : filter === "VERIFIED"
                    ? statusCounts.verified
                    : 0;
              return (
                <button
                  key={filter}
                  type="button"
                  onClick={() => {
                    setStatusFilter(filter);
                    setPage(1);
                  }}
                  className={`whitespace-nowrap px-3 py-1.5 text-[10px] font-bold uppercase transition-colors ${
                    statusFilter === filter
                      ? "bg-white text-[#4A0E17] shadow-sm"
                      : "text-slate-500 hover:text-slate-800"
                  }`}
                >
                  {label}{" "}
                  <span className="ml-0.5 opacity-70">({count})</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {error && (
        <div
          className="border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
          role="alert"
        >
          {error}
        </div>
      )}

      {actionError && (
        <div
          className="border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800"
          role="alert"
        >
          {actionError}
        </div>
      )}

      <div className="max-h-[520px] overflow-y-auto overflow-x-hidden border border-slate-200 rounded-xl relative">
        <table className="w-full table-fixed text-left text-xs">
          <thead className="sticky top-0 z-10 bg-slate-50 text-[10px] font-bold uppercase text-slate-500 shadow-xs">
            <tr>
              <th className="px-4 py-3 w-[16%]">Student</th>
              <th className="px-4 py-3 w-[22%]">Payment details</th>
              <th className="px-4 py-3 w-[10%]">Amount</th>
              <th className="px-4 py-3 w-[10%]">Status</th>
              <th className="px-4 py-3 w-[10%]">Method</th>
              <th className="px-4 py-3 w-[12%]">Verified date</th>
              <th className="px-4 py-3 w-[20%] text-center">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {isLoading ? (
              <tr>
                <td
                  colSpan="7"
                  className="px-4 py-10 text-center font-medium text-slate-500"
                >
                  Loading payment verification audit...
                </td>
              </tr>
            ) : filteredPayments.length === 0 ? (
              <tr>
                <td
                  colSpan="7"
                  className="px-4 py-10 text-center font-medium text-slate-500"
                >
                  {searchQuery
                    ? `No payments match "${searchQuery}".`
                    : "No payments match the selected status."}
                </td>
              </tr>
            ) : (
              visiblePayments.map((payment) => (
                <tr key={payment._id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <p className="font-bold text-slate-800">
                      {payment.student?.name ||
                        payment.member?.name ||
                        "Unknown student"}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {payment.student?.email ||
                        payment.member?.email ||
                        "No email"}
                    </p>
                  </td>
                  <td className="px-4 py-3 font-bold text-slate-700">
                    <span className="rounded bg-slate-100 px-2 py-1 text-[10px] font-black">
                      {payment.paymentMethod || "GCASH"}
                    </span>
                    <p className="mt-1 font-mono text-xs">
                      {payment.paymentMethod === "CASH"
                        ? payment.cashReceiptNumber || "No receipt number"
                        : payment.referenceNumber || "No reference"}
                    </p>
                    {Array.isArray(payment.feeAllocations) &&
                      payment.feeAllocations.length > 1 && (
                        <p className="mt-1 text-[10px] font-semibold text-slate-500">
                          Bulk:{" "}
                          {payment.feeAllocations
                            .map((allocation) => allocation.fee?.title)
                            .filter(Boolean)
                            .join(", ")}
                        </p>
                      )}
                    {Array.isArray(payment.fineAllocations) &&
                      payment.fineAllocations.length > 0 && (
                        <p className="mt-1 text-[10px] font-bold text-amber-800">
                          Attendance fines:{" "}
                          {payment.fineAllocations
                            .map(
                              (allocation) =>
                                allocation.fine?.event?.title ||
                                "Attendance fine",
                            )
                            .filter(Boolean)
                            .join(", ") || `${payment.fineAllocations.length} fine(s)`}
                        </p>
                      )}
                  </td>
                  <td className="px-4 py-3 font-bold text-slate-800">
                    {formatCurrency(
                      payment.claimedAmount ??
                        payment.extractedAmount ??
                        payment.amount,
                    )}
                    {payment.extractedAmount != null && (
                      <p className="mt-0.5 text-[10px] font-medium text-slate-500">
                        Receipt: {formatCurrency(payment.extractedAmount)}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <PaymentStatusBadge status={payment.status} />
                  </td>
                  <td className="px-4 py-3 font-medium text-slate-700">
                    {formatMethod(payment.verificationMethod)}
                    {payment.remitted && (
                      <span className="ml-1.5 rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-700">
                        Remitted
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 font-medium text-slate-600">
                    <p className="whitespace-nowrap">
                      {formatVerifiedParts(payment.verifiedAt).date}
                    </p>
                    <p className="mt-0.5 whitespace-nowrap text-[10px] text-slate-400">
                      {formatVerifiedParts(payment.verifiedAt).time}
                    </p>
                  </td>
                  <td className="px-4 py-3 w-[20%]">
                    <div className="flex flex-wrap items-center justify-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openReceipt(payment)}
                        aria-label="View receipt"
                        title="View receipt"
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      {payment.status === "PENDING_MANUAL_REVIEW" && (
                        <>
                          <button
                            type="button"
                            disabled={actionId === payment._id || isReadOnlyPeriod}
                            onClick={() => handleVerify(payment, "Approved")}
                            title={
                              isReadOnlyPeriod
                                ? "Closed or archived period is read-only."
                                : undefined
                            }
                            className="whitespace-nowrap rounded-md bg-emerald-700 px-2.5 py-1.5 text-[10px] font-black text-white hover:bg-emerald-800 disabled:opacity-50"
                          >
                            {actionId === payment._id ? "..." : "Verify"}
                          </button>
                          <button
                            type="button"
                            disabled={actionId === payment._id || isReadOnlyPeriod}
                            onClick={() => handleVerify(payment, "Rejected")}
                            title={
                              isReadOnlyPeriod
                                ? "Closed or archived period is read-only."
                                : undefined
                            }
                            className="whitespace-nowrap rounded-md border border-rose-300 bg-white px-2.5 py-1.5 text-[10px] font-black text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                          >
                            Reject
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="flex flex-col gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between">
        <p>
          Showing{" "}
          <span className="font-bold text-slate-700">{rangeStart}</span> to{" "}
          <span className="font-bold text-slate-700">{rangeEnd}</span> of{" "}
          <span className="font-bold text-slate-700">
            {filteredPayments.length}
          </span>{" "}
          payment{filteredPayments.length === 1 ? "" : "s"}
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

      {receiptPayment && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
          role="presentation"
          onMouseDown={closeReceipt}
        >
          <div
            className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
            role="dialog"
            aria-modal="true"
            aria-labelledby="receipt-viewer-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4">
              <div className="min-w-0">
                <p className="text-[10px] font-black uppercase tracking-wider text-[#7A610D]">
                  Payment receipt
                </p>
                <h3
                  id="receipt-viewer-title"
                  className="mt-0.5 truncate text-sm font-extrabold text-[#4A0E17]"
                >
                  {receiptPayment.student?.name ||
                    receiptPayment.member?.name ||
                    "Student"}
                </h3>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {receiptPayment.paymentMethod || "GCASH"} ·{" "}
                  {receiptPayment.paymentMethod === "CASH"
                    ? receiptPayment.cashReceiptNumber || "No receipt number"
                    : receiptPayment.referenceNumber || "No reference"}
                </p>
              </div>
              <button
                type="button"
                onClick={closeReceipt}
                className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Close receipt viewer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 overflow-auto bg-slate-50 p-4">
              {!receiptPayment.receiptImageUrl ? (
                <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-white px-4 py-16 text-center text-xs text-slate-500">
                  <ImageOff className="h-8 w-8 text-slate-300" />
                  <p className="font-bold text-slate-700">No receipt image</p>
                  <p>
                    {receiptPayment.paymentMethod === "CASH"
                      ? "This payment was recorded as cash by the treasurer."
                      : "No receipt image was attached to this payment."}
                  </p>
                </div>
              ) : receiptImageError ? (
                <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-white px-4 py-16 text-center text-xs text-slate-500">
                  <ImageOff className="h-8 w-8 text-slate-300" />
                  <p className="font-bold text-slate-700">
                    Receipt image could not be loaded.
                  </p>
                  <p>Check the stored receipt file or open the URL directly.</p>
                </div>
              ) : (
                <img
                  src={resolveReceiptUrl(receiptPayment.receiptImageUrl)}
                  alt={`Payment receipt for ${
                    receiptPayment.student?.name ||
                    receiptPayment.member?.name ||
                    "student"
                  }`}
                  onError={() => setReceiptImageError(true)}
                  className="mx-auto max-h-[65vh] w-auto max-w-full rounded-xl border border-slate-200 bg-white object-contain"
                />
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 border-t border-slate-100 px-5 py-4 text-xs sm:grid-cols-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                  Amount
                </p>
                <p className="mt-0.5 font-black text-slate-800">
                  {formatCurrency(
                    receiptPayment.claimedAmount ??
                      receiptPayment.extractedAmount ??
                      receiptPayment.amount,
                  )}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                  Extracted
                </p>
                <p className="mt-0.5 font-black text-slate-800">
                  {receiptPayment.extractedAmount != null
                    ? formatCurrency(receiptPayment.extractedAmount)
                    : "-"}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                  Status
                </p>
                <div className="mt-1">
                  <PaymentStatusBadge status={receiptPayment.status} />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
