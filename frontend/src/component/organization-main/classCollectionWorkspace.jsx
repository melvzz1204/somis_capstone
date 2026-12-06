import { useCallback, useEffect, useMemo, useState } from "react";
import API from "../../api/axios";
import { useRealtimeRefresh } from "../../util/useRealtimeRefresh";
import DueDateNotice from "./dueDateNotice";
import { getPaymentFeeAllocations } from "../../util/paymentAllocations";

const formatCurrency = (amount) =>
  new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2,
  }).format(Number(amount || 0));

const formatDueDate = (dateString) => {
  if (!dateString) return "N/A";
  const cleanDateStr = String(dateString).split("T")[0];
  const [year, month, day] = cleanDateStr.split("-");
  if (!year || !month || !day) return String(dateString);
  return new Date(Number(year), Number(month) - 1, Number(day)).toLocaleDateString(
    "en-US",
    { month: "short", day: "numeric", year: "numeric" },
  );
};

const emptyRecordForm = () => ({
  method: "CASH",
  referenceNumber: "",
  cashReceiptNumber: "",
  cashNotes: "",
});

const memberPaymentState = (payment) => {
  if (!payment) return "unpaid";
  if (payment.status === "VERIFIED") return "verified";
  if (payment.status === "REJECTED") return "rejected";
  return payment.remitted ? "remitted" : "collected";
};

const stateStyles = {
  unpaid: "border-slate-200 bg-slate-50 text-slate-600",
  collected: "border-amber-200 bg-amber-50 text-amber-800",
  remitted: "border-blue-200 bg-blue-50 text-blue-800",
  verified: "border-emerald-200 bg-emerald-50 text-emerald-700",
  rejected: "border-rose-200 bg-rose-50 text-rose-700",
};

const stateLabels = {
  unpaid: "Unpaid",
  collected: "Collected",
  remitted: "Remitted",
  verified: "Verified",
  rejected: "Rejected",
};

const memberInitials = (name) =>
  String(name || "")
    .replace(/,/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");

/**
 * Class treasurer collections: approved parent dues are collected per
 * classmate (cash or e-wallet), monitored, and remitted to the organization
 * treasurer for verification.
 */
export default function ClassCollectionWorkspace() {
  const [fees, setFees] = useState([]);
  const [parentOrg, setParentOrg] = useState(null);
  const [selectedFeeId, setSelectedFeeId] = useState("");
  const [roster, setRoster] = useState([]);
  const [payments, setPayments] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [notice, setNotice] = useState("");
  const [recordForms, setRecordForms] = useState({});
  const [recordingId, setRecordingId] = useState("");
  const [remittingId, setRemittingId] = useState("");
  // Clicking a classmate opens a focused payment sheet instead of expanding a
  // full cash/e-wallet form for all 30+ rows at once.
  const [selectedMemberId, setSelectedMemberId] = useState("");
  const [memberSearch, setMemberSearch] = useState("");
  const [recordError, setRecordError] = useState("");

  const loadAll = useCallback(async () => {
    setIsLoading(true);
    setNotice("");
    try {
      const [feesResponse, rosterResponse, paymentsResponse] =
        await Promise.all([
          API.get("/fees/collectible"),
          API.get("/orgmembers"),
          API.get("/payments/class-collected"),
        ]);
      const feeList = Array.isArray(feesResponse?.data)
        ? feesResponse.data
        : [];
      const memberList = Array.isArray(rosterResponse) ? rosterResponse : [];
      setFees(feeList);
      setParentOrg(feesResponse?.parent || null);
      // Dues apply to every student in the class, including the president and
      // treasurer. Advisers/deans are not students and are excluded.
      setRoster(
        memberList.filter(
          (member) =>
            !["Faculty Adviser", "Department Dean"].includes(member.role),
        ),
      );
      setPayments(
        Array.isArray(paymentsResponse?.data) ? paymentsResponse.data : [],
      );
      setSelectedFeeId((current) => {
        if (current && feeList.some((fee) => String(fee._id) === current)) {
          return current;
        }
        return feeList[0] ? String(feeList[0]._id) : "";
      });
    } catch (requestError) {
      setNotice(requestError.message || "Unable to load collections.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useRealtimeRefresh(["fees", "payments", "orgmembers"], loadAll);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const selectedFee = useMemo(
    () => fees.find((fee) => String(fee._id) === selectedFeeId) || null,
    [fees, selectedFeeId],
  );

  // Per-collection class progress, in the org treasurer card style.
  const classStatsForFee = useCallback(
    (fee) => {
      const feeId = String(fee._id);
      let received = 0;
      const paidMembers = new Set();
      payments.forEach((payment) => {
        if (!["PENDING_MANUAL_REVIEW", "VERIFIED"].includes(payment.status)) {
          return;
        }
        const allocation = getPaymentFeeAllocations(payment).find(
          (item) => String(item.fee) === feeId,
        );
        if (!allocation) return;
        received += Number(allocation.amount || 0);
        paidMembers.add(String(payment.member?._id || payment.member));
      });
      const target = Number(fee.amount || 0) * roster.length;
      return {
        target,
        received,
        balance: Math.max(0, target - received),
        paidCount: paidMembers.size,
        memberCount: roster.length,
        percentage:
          target > 0 ? Math.min(100, Math.round((received / target) * 100)) : 0,
      };
    },
    [payments, roster],
  );

  const paymentsForFee = useMemo(() => {
    const byMember = new Map();
    payments.forEach((payment) => {
      const allocation = getPaymentFeeAllocations(payment).find(
        (item) => String(item.fee) === selectedFeeId,
      );
      if (!allocation) return;
      const perFeePayment = {
        ...payment,
        fee: allocation.fee,
        claimedAmount: allocation.amount,
      };
      const memberId = String(payment.member?._id || payment.member);
      const current = byMember.get(memberId);
      if (
        !current ||
        new Date(payment.createdAt).getTime() >
          new Date(current.createdAt).getTime()
      ) {
        byMember.set(memberId, perFeePayment);
      }
    });
    return byMember;
  }, [payments, selectedFeeId]);

  const totals = useMemo(() => {
    let collected = 0;
    let remitted = 0;
    let verified = 0;
    paymentsForFee.forEach((payment) => {
      const amount = Number(payment.claimedAmount || 0);
      if (payment.status === "VERIFIED") verified += amount;
      else if (payment.status === "PENDING_MANUAL_REVIEW") {
        collected += amount;
        if (payment.remitted) remitted += amount;
      }
    });
    return { collected, remitted, verified };
  }, [paymentsForFee]);

  const paidCount = useMemo(
    () =>
      roster.filter((member) => {
        const state = memberPaymentState(
          paymentsForFee.get(String(member._id)),
        );
        return state !== "unpaid" && state !== "rejected";
      }).length,
    [roster, paymentsForFee],
  );

  const filteredRoster = useMemo(() => {
    const query = memberSearch.trim().toLowerCase();
    if (!query) return roster;
    return roster.filter((member) =>
      [member.name, member.email, member.idNumber].some((value) =>
        String(value || "").toLowerCase().includes(query),
      ),
    );
  }, [roster, memberSearch]);

  const selectedMember = useMemo(
    () =>
      roster.find((member) => String(member._id) === selectedMemberId) || null,
    [roster, selectedMemberId],
  );
  const selectedPayment = selectedMember
    ? paymentsForFee.get(String(selectedMember._id))
    : null;
  const selectedState = memberPaymentState(selectedPayment);
  const selectedForm = recordForms[selectedMemberId] || emptyRecordForm();
  const canRecordSelected =
    selectedState === "unpaid" || selectedState === "rejected";

  const openMember = (member) => {
    setRecordError("");
    setSelectedMemberId(String(member._id));
  };

  const closeMember = () => {
    setRecordError("");
    setSelectedMemberId("");
  };

  // Changing the collection should not leave another fee's payment sheet open.
  useEffect(() => {
    setSelectedMemberId("");
    setRecordError("");
  }, [selectedFeeId]);

  useEffect(() => {
    if (!selectedMember) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        setRecordError("");
        setSelectedMemberId("");
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedMember]);

  const updateRecordForm = (memberId, patch) =>
    setRecordForms((current) => ({
      ...current,
      [memberId]: { ...(current[memberId] || emptyRecordForm()), ...patch },
    }));

  const handleRecord = async (member) => {
    const memberId = String(member._id);
    const form = recordForms[memberId] || emptyRecordForm();
    if (
      form.method === "GCASH" &&
      !/^\d{10,13}$/.test(form.referenceNumber.replace(/\D/g, ""))
    ) {
      setRecordError("Enter a valid 10-to-13-digit e-wallet reference number.");
      return;
    }
    setRecordingId(memberId);
    setRecordError("");
    setNotice("");
    try {
      await API.post("/payments/class-collect", {
        feeId: selectedFeeId,
        memberId,
        paymentMethod: form.method,
        referenceNumber: form.referenceNumber,
        cashReceiptNumber: form.cashReceiptNumber,
        cashNotes: form.cashNotes,
      });
      setRecordForms((current) => {
        const next = { ...current };
        delete next[memberId];
        return next;
      });
      setSelectedMemberId("");
      await loadAll();
      setNotice(`Payment recorded for ${member.name}.`);
    } catch (requestError) {
      setRecordError(
        requestError.message || "Unable to record the payment.",
      );
    } finally {
      setRecordingId("");
    }
  };

  const handleRemit = async (payment) => {
    const paymentId = String(payment._id);
    setRemittingId(paymentId);
    setRecordError("");
    setNotice("");
    try {
      const response = await API.patch(`/payments/${paymentId}/remit`);
      setSelectedMemberId("");
      await loadAll();
      setNotice(
        response.message || "Payment remitted to the organization treasurer.",
      );
    } catch (requestError) {
      setRecordError(requestError.message || "Unable to remit the payment.");
    } finally {
      setRemittingId("");
    }
  };

  if (isLoading) {
    return (
      <div className="border border-slate-200 bg-white px-6 py-12 text-center text-xs font-semibold text-slate-500">
        Loading collections...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {notice && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-xs font-semibold text-amber-800">
          {notice}
        </div>
      )}

      <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs space-y-2">
        <h3 className="text-sm font-extrabold text-[#4A0E17]">
          Collect Class Dues
        </h3>
        <p className="text-xs text-slate-500">
          Approved dues from your parent organization. Record each
          classmate&apos;s cash or e-wallet payment, then remit the batch to
          the organization treasurer for verification.
        </p>
        {(parentOrg?.gcashNumber ||
          parentOrg?.paymayaNumber ||
          parentOrg?.gcashQrImage) && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
            <p className="font-bold">
              Classmates send e-wallet payments here:
            </p>
            <div className="mt-2 flex items-center gap-3">
              {parentOrg?.gcashQrImage && (
                <img
                  src={parentOrg.gcashQrImage}
                  alt="GCash QR code"
                  className="h-24 w-24 shrink-0 rounded-lg border border-emerald-200 bg-white object-contain"
                />
              )}
              <div className="space-y-1 font-semibold">
                {parentOrg?.gcashNumber && (
                  <p>GCash: {parentOrg.gcashNumber}</p>
                )}
                {parentOrg?.paymayaNumber && (
                  <p>PayMaya: {parentOrg.paymayaNumber}</p>
                )}
              </div>
            </div>
          </div>
        )}
        {fees.length === 0 && (
          <p className="text-xs text-slate-400">
            No approved dues available for collection right now.
          </p>
        )}
      </div>

      {selectedFee && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {[
            ["Collected", totals.collected, "text-[#8B6E10]"],
            ["Remitted", totals.remitted, "text-blue-700"],
            ["Verified", totals.verified, "text-emerald-700"],
          ].map(([label, amount, color]) => (
            <div
              key={label}
              className="p-5 border border-slate-200/80 rounded-2xl bg-white shadow-xs space-y-1.5"
            >
              <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                {label}
              </p>
              <p className={`text-xl font-bold ${color}`}>
                {formatCurrency(amount)}
              </p>
            </div>
          ))}
        </div>
      )}

      {fees.length > 0 && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 items-start">
          {fees.map((fee) => {
            const feeId = String(fee._id);
            const isSelected = feeId === selectedFeeId;
            const stats = classStatsForFee(fee);
            return (
              <div
                key={feeId}
                className={`rounded-2xl border p-5 shadow-xs space-y-3 flex flex-col justify-between transition-all ${
                  isSelected
                    ? "border-[#4A0E17] bg-white ring-2 ring-[#4A0E17]/20"
                    : "bg-slate-50/60 border-slate-200/80 hover:border-[#D4AF37]"
                }`}
              >
                <div className="space-y-2">
                  <div className="flex flex-col gap-2">
                    <h4 className="font-bold text-[#4A0E17] text-sm leading-snug capitalize">
                      {fee.title}
                    </h4>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-black text-[#7A610D] bg-[#D4AF37]/20 border border-[#D4AF37]/40 px-2.5 py-1 rounded-lg">
                        ₱
                        {Number(fee.amount || 0).toLocaleString("en-PH", {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </span>
                      <span className="text-[10px] font-bold px-2 py-1 rounded-lg border bg-emerald-50 text-emerald-700 border-emerald-200">
                        Active
                      </span>
                      <span className="text-[10px] font-bold px-2 py-1 rounded-lg border bg-emerald-50 text-emerald-700 border-emerald-200">
                        Adviser Approved
                      </span>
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
                        ₱{Number(stats.target || 0).toLocaleString("en-PH")}
                      </p>
                    </div>
                    <div className="rounded-lg bg-emerald-50 p-2 border border-emerald-200">
                      <p className="text-[9px] font-bold uppercase text-emerald-600">
                        Received
                      </p>
                      <p className="font-black text-emerald-800">
                        ₱{Number(stats.received || 0).toLocaleString("en-PH")}
                      </p>
                    </div>
                    <div className="rounded-lg bg-amber-50 p-2 border border-amber-200">
                      <p className="text-[9px] font-bold uppercase text-amber-600">
                        Balance
                      </p>
                      <p className="font-black text-amber-900">
                        ₱{Number(stats.balance || 0).toLocaleString("en-PH")}
                      </p>
                    </div>
                  </div>

                  <div>
                    <div className="mb-1 flex items-center justify-between font-bold">
                      <span>
                        {stats.paidCount} of {stats.memberCount} paid
                      </span>
                      <span>{stats.percentage}%</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-slate-200">
                      <div
                        className="h-full rounded-full bg-emerald-600 transition-all"
                        style={{ width: `${stats.percentage}%` }}
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-[11px]">
                    <span>
                      Due Date:{" "}
                      <span className="font-bold text-amber-700">
                        {formatDueDate(fee.dueDate)}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedFeeId(feeId)}
                      className={`rounded-lg px-4 py-2 text-xs font-bold transition-colors cursor-pointer ${
                        isSelected
                          ? "bg-[#4A0E17] text-white"
                          : "border border-[#4A0E17]/30 bg-white text-[#4A0E17] hover:bg-[#4A0E17]/5"
                      }`}
                    >
                      {isSelected ? "Collecting" : "Collect"}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {selectedFee && (
        <div className="rounded-2xl border border-slate-200/80 bg-white shadow-xs overflow-hidden">
          <div className="border-b border-slate-200/80 bg-[#4A0E17]/5 px-6 py-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-xs font-bold text-[#4A0E17] capitalize">
                  {selectedFee.title}
                </p>
                <p className="mt-0.5 text-[11px] font-medium text-slate-500">
                  {roster.length} classmate{roster.length === 1 ? "" : "s"} •{" "}
                  {paidCount} paid • {roster.length - paidCount} unpaid
                </p>
              </div>
              <input
                value={memberSearch}
                onChange={(event) => setMemberSearch(event.target.value)}
                placeholder="Search classmate..."
                aria-label="Search classmate"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium outline-none focus:border-[#4A0E17] sm:w-56"
              />
            </div>
          </div>
            {roster.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-400">
                No classmates listed yet. Ask your class president to build
                the roster first.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredRoster.map((member) => {
                  const memberId = String(member._id);
                  const state = memberPaymentState(
                    paymentsForFee.get(memberId),
                  );

                  return (
                    <button
                      key={memberId}
                      type="button"
                      onClick={() => openMember(member)}
                      className="flex w-full cursor-pointer items-center justify-between gap-3 px-5 py-3 text-left transition-colors hover:bg-[#4A0E17]/[0.03]"
                    >
                      <span className="flex min-w-0 items-center gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#4A0E17]/10 text-[11px] font-black text-[#4A0E17]">
                          {memberInitials(member.name)}
                        </span>
                        <span className="truncate text-sm font-bold text-slate-800">
                          {member.name}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-2">
                        <span
                          className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${stateStyles[state]}`}
                        >
                          {stateLabels[state]}
                        </span>
                        <span
                          aria-hidden="true"
                          className="text-base leading-none text-slate-400"
                        >
                          ›
                        </span>
                      </span>
                    </button>
                  );
                })}
                {filteredRoster.length === 0 && (
                  <p className="px-5 py-10 text-center text-xs text-slate-400">
                    No classmates match your search.
                  </p>
                )}
              </div>
            )}
          </div>
        )}

      {selectedMember && selectedFee && (
        <div
          className="fixed inset-0 z-[60] flex items-end justify-center bg-slate-900/50 p-4 sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-label={`Record payment for ${selectedMember.name}`}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeMember();
          }}
        >
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
              <div className="min-w-0">
                <p className="text-[10px] font-black uppercase tracking-[0.18em] text-[#7A610D]">
                  {canRecordSelected ? "Record Payment" : "Payment Details"}
                </p>
                <h4 className="truncate text-base font-extrabold text-[#4A0E17]">
                  {selectedMember.name}
                </h4>
                <p className="truncate text-[11px] text-slate-500">
                  {selectedMember.email}
                  {selectedMember.idNumber
                    ? ` • ${selectedMember.idNumber}`
                    : ""}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span
                  className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${stateStyles[selectedState]}`}
                >
                  {stateLabels[selectedState]}
                </span>
                <button
                  type="button"
                  onClick={closeMember}
                  aria-label="Close"
                  className="cursor-pointer rounded-lg px-2 py-1 text-lg leading-none text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                >
                  ×
                </button>
              </div>
            </div>

            <div className="space-y-4 px-5 py-4">
              <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2 text-[11px] font-semibold text-slate-600">
                <span className="truncate capitalize">{selectedFee.title}</span>
                <span className="shrink-0 text-[#4A0E17]">
                  {formatCurrency(selectedFee.amount)}
                </span>
              </div>

              {selectedPayment && selectedState !== "unpaid" && (
                <div
                  className={`space-y-1 rounded-xl border px-3 py-3 text-xs ${stateStyles[selectedState]}`}
                >
                  <div className="flex items-center justify-between gap-2 font-bold">
                    <span>{formatCurrency(selectedPayment.claimedAmount)}</span>
                    <span>{stateLabels[selectedState]}</span>
                  </div>
                  <p className="text-[11px] font-medium">
                    {selectedPayment.paymentMethod === "CASH"
                      ? `Cash${
                          selectedPayment.cashReceiptNumber
                            ? ` • Receipt ${selectedPayment.cashReceiptNumber}`
                            : ""
                        }`
                      : `E-wallet${
                          selectedPayment.referenceNumber
                            ? ` • Ref ${selectedPayment.referenceNumber}`
                            : ""
                        }`}
                    {selectedPayment.remitted ? " • Remitted" : ""}
                  </p>
                  {selectedState === "rejected" &&
                    selectedPayment.failureReason && (
                      <p className="text-[11px] font-semibold">
                        Reason: {selectedPayment.failureReason}
                      </p>
                    )}
                  {selectedState === "remitted" && (
                    <p className="text-[11px] font-medium">
                      Waiting for the organization treasurer to verify.
                    </p>
                  )}
                  {selectedState === "verified" && (
                    <p className="text-[11px] font-medium">
                      Verified by the organization treasurer.
                    </p>
                  )}
                </div>
              )}

              {recordError && (
                <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-semibold text-rose-700">
                  {recordError}
                </p>
              )}

              {canRecordSelected ? (
                <div className="space-y-3">
                  <div>
                    <p className="mb-1.5 text-[11px] font-bold text-slate-600">
                      Payment method
                    </p>
                    <div className="flex rounded-lg border border-slate-200 bg-slate-50 p-1 text-[11px] font-bold">
                      {["CASH", "GCASH"].map((method) => (
                        <button
                          key={method}
                          type="button"
                          onClick={() =>
                            updateRecordForm(selectedMemberId, { method })
                          }
                          aria-pressed={selectedForm.method === method}
                          className={`flex-1 cursor-pointer rounded-md px-3 py-1.5 transition-colors ${
                            selectedForm.method === method
                              ? "bg-[#4A0E17] text-white shadow-sm"
                              : "text-slate-500 hover:text-[#4A0E17]"
                          }`}
                        >
                          {method === "CASH" ? "Cash" : "E-wallet"}
                        </button>
                      ))}
                    </div>
                  </div>

                  {selectedForm.method === "GCASH" ? (
                    <label className="block text-[11px] font-bold text-slate-600">
                      E-wallet reference number
                      <input
                        value={selectedForm.referenceNumber}
                        onChange={(event) =>
                          updateRecordForm(selectedMemberId, {
                            referenceNumber: event.target.value,
                          })
                        }
                        placeholder="10-13 digit reference number"
                        inputMode="numeric"
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium outline-none focus:border-[#4A0E17]"
                      />
                    </label>
                  ) : (
                    <>
                      <label className="block text-[11px] font-bold text-slate-600">
                        Receipt number (optional)
                        <input
                          value={selectedForm.cashReceiptNumber}
                          onChange={(event) =>
                            updateRecordForm(selectedMemberId, {
                              cashReceiptNumber: event.target.value,
                            })
                          }
                          placeholder="e.g. 00123"
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium outline-none focus:border-[#4A0E17]"
                        />
                      </label>
                      <label className="block text-[11px] font-bold text-slate-600">
                        Notes (optional)
                        <input
                          value={selectedForm.cashNotes}
                          onChange={(event) =>
                            updateRecordForm(selectedMemberId, {
                              cashNotes: event.target.value,
                            })
                          }
                          placeholder="e.g. paid in class"
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium outline-none focus:border-[#4A0E17]"
                        />
                      </label>
                    </>
                  )}

                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={closeMember}
                      className="cursor-pointer rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={recordingId === selectedMemberId}
                      onClick={() => handleRecord(selectedMember)}
                      className="cursor-pointer rounded-lg bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                    >
                      {recordingId === selectedMemberId
                        ? "Recording..."
                        : "Record Payment"}
                    </button>
                  </div>
                </div>
              ) : selectedState === "collected" ? (
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={remittingId === String(selectedPayment._id)}
                    onClick={() => handleRemit(selectedPayment)}
                    className="cursor-pointer rounded-lg border border-blue-300 bg-white px-4 py-2 text-xs font-bold text-blue-700 hover:bg-blue-50 disabled:opacity-50"
                  >
                    {remittingId === String(selectedPayment._id)
                      ? "Remitting..."
                      : "Remit to Org Treasurer"}
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
