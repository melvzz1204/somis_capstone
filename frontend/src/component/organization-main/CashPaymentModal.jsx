import { useEffect, useMemo, useState } from "react";
import API from "../../api/axios";
import { formatAttendanceFineReason } from "../../util/attendanceFine";

const formatCurrency = (value) =>
  `₱${Number(value || 0).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

export default function CashPaymentModal({
  fees,
  roster,
  onClose,
  onRecorded,
}) {
  const [studentQuery, setStudentQuery] = useState("");
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [form, setForm] = useState({
    feeId: "",
    cashNotes: "",
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [mode, setMode] = useState("collection");
  const [bulkSearch, setBulkSearch] = useState("");
  const [selectedBulkMemberIds, setSelectedBulkMemberIds] = useState([]);
  const [selectedStudentFeeIds, setSelectedStudentFeeIds] = useState([]);
  const [fines, setFines] = useState([]);
  const [finesLoading, setFinesLoading] = useState(true);
  const [finesError, setFinesError] = useState("");
  const [fineSearch, setFineSearch] = useState("");
  const [selectedFineIds, setSelectedFineIds] = useState([]);

  useEffect(() => {
    let active = true;
    API.get("/events/attendance/fines", { params: { status: "UNPAID" } })
      .then((response) => {
        if (!active) return;
        setFines(Array.isArray(response.data) ? response.data : []);
      })
      .catch((requestError) => {
        if (!active) return;
        setFinesError(
          requestError.message || "Unable to load attendance fines.",
        );
      })
      .finally(() => {
        if (active) setFinesLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const students = useMemo(
    () =>
      (roster || []).filter(
        (member) =>
          !["Faculty Adviser", "Department Dean"].includes(member.role),
      ),
    [roster],
  );
  const selectedFee = fees.find((fee) => fee._id === form.feeId);
  const isFineCollection = form.feeId === "attendance-fines";
  const unpaidFines = useMemo(
    () => fines.filter((fine) => fine.status === "UNPAID"),
    [fines],
  );
  const collectionFines = useMemo(() => {
    const term = fineSearch.trim().toLowerCase();
    if (!term) return unpaidFines;
    return unpaidFines.filter((fine) =>
      [
        fine.student?.name,
        fine.student?.email,
        fine.member?.name,
        fine.member?.idNumber,
        fine.event?.title,
        formatAttendanceFineReason(fine.reason, fine.missedCheckpoints),
      ]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(term)),
    );
  }, [unpaidFines, fineSearch]);
  const selectedStudentFines = useMemo(() => {
    if (!selectedStudent) return [];
    const memberId = String(selectedStudent._id || "");
    const linkedStudentId = String(
      selectedStudent.student?._id || selectedStudent.student || "",
    );
    const email = String(selectedStudent.email || "").toLowerCase().trim();
    return unpaidFines.filter((fine) => {
      const fineStudentId = String(fine.student?._id || fine.student || "");
      const fineMemberId = String(fine.member?._id || fine.member || "");
      return (
        (linkedStudentId && fineStudentId === linkedStudentId) ||
        (memberId && fineMemberId === memberId) ||
        (email &&
          String(fine.student?.email || "").toLowerCase().trim() === email)
      );
    });
  }, [unpaidFines, selectedStudent]);
  const selectedFines = useMemo(() => {
    const selected = new Set(selectedFineIds.map(String));
    return unpaidFines.filter((fine) => selected.has(String(fine._id)));
  }, [unpaidFines, selectedFineIds]);
  const selectedFineTotal = selectedFines.reduce(
    (sum, fine) => sum + Number(fine.amount || 0),
    0,
  );
  const eligibleStudents = useMemo(() => {
    if (!selectedFee || mode === "student") return students;
    const targetIds = new Set(
      (selectedFee.targetMembers || []).map((member) => String(member.member)),
    );
    const targetEmails = new Set(
      (selectedFee.targetMembers || []).map((member) =>
        String(member.email || "").toLowerCase(),
      ),
    );
    if (targetIds.size === 0 && targetEmails.size === 0) return students;
    return students.filter(
      (student) =>
        targetIds.has(String(student._id || "")) ||
        targetEmails.has(String(student.email || "").toLowerCase()),
    );
  }, [selectedFee, students, mode]);
  const matches = useMemo(() => {
    const query = studentQuery.trim().toLowerCase();
    if (!query || selectedStudent) return [];
    return eligibleStudents
      .filter((student) =>
        [
          student.name,
          student.firstName,
          student.surname,
          student.idNumber,
          student.email,
        ]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(query)),
      )
      .slice(0, 8);
  }, [studentQuery, selectedStudent, eligibleStudents]);

  const targetStatusByKey = useMemo(() => {
    const map = new Map();
    (selectedFee?.targetMembers || []).forEach((target) => {
      const status = target.paymentStatus || "UNPAID";
      if (target.member) map.set(String(target.member), status);
      if (target.student) map.set(String(target.student), status);
      if (target.email) {
        map.set(String(target.email).toLowerCase().trim(), status);
      }
    });
    return map;
  }, [selectedFee]);

  const getBulkStatus = (student) =>
    targetStatusByKey.get(String(student._id)) ||
    targetStatusByKey.get(
      String(student.student?._id || student.student || ""),
    ) ||
    targetStatusByKey.get(String(student.email || "").toLowerCase().trim()) ||
    "UNPAID";

  const bulkCandidates = useMemo(() => {
    const query = bulkSearch.trim().toLowerCase();
    return eligibleStudents
      .filter((student) => {
        if (!query) return true;
        return [student.name, student.idNumber, student.email]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(query));
      })
      .sort((first, second) =>
        String(first.name || "").localeCompare(String(second.name || "")),
      );
  }, [eligibleStudents, bulkSearch]);

  const bulkSelectableMembers = bulkCandidates.filter(
    (student) => getBulkStatus(student) === "UNPAID",
  );
  const allBulkSelected =
    bulkSelectableMembers.length > 0 &&
    bulkSelectableMembers.every((student) =>
      selectedBulkMemberIds.includes(String(student._id)),
    );
  const bulkTotal =
    Number(selectedFee?.amount || 0) * selectedBulkMemberIds.length;

  const studentFeeCandidates = useMemo(() => {
    if (!selectedStudent) return [];
    const memberId = String(selectedStudent._id || "");
    const email = String(selectedStudent.email || "").toLowerCase().trim();
    const linkedStudentId = String(
      selectedStudent.student?._id || selectedStudent.student || "",
    );

    return fees
      .filter((fee) => fee.status === "active")
      .filter((fee) => {
        const targets = fee.targetMembers || [];
        if (targets.length === 0) return true;
        return targets.some(
          (target) =>
            String(target.member || "") === memberId ||
            (linkedStudentId &&
              String(target.student || "") === linkedStudentId) ||
            (email &&
              String(target.email || "").toLowerCase().trim() === email),
        );
      })
      .map((fee) => {
        const target = (fee.targetMembers || []).find(
          (member) =>
            String(member.member || "") === memberId ||
            (linkedStudentId &&
              String(member.student || "") === linkedStudentId) ||
            (email &&
              String(member.email || "").toLowerCase().trim() === email),
        );
        return { ...fee, bulkStatus: target?.paymentStatus || "UNPAID" };
      });
  }, [fees, selectedStudent]);

  const studentSelectableFees = studentFeeCandidates.filter(
    (fee) => fee.bulkStatus === "UNPAID",
  );
  const allStudentFeesSelected =
    studentSelectableFees.length > 0 &&
    studentSelectableFees.every((fee) =>
      selectedStudentFeeIds.includes(String(fee._id)),
    );
  const studentBulkTotal = studentFeeCandidates
    .filter((fee) => selectedStudentFeeIds.includes(String(fee._id)))
    .reduce((sum, fee) => sum + Number(fee.amount || 0), 0);

  const selectedStudentFineTotal = selectedStudentFines
    .filter((fine) => selectedFineIds.includes(String(fine._id)))
    .reduce((sum, fine) => sum + Number(fine.amount || 0), 0);
  const allStudentFinesSelected =
    selectedStudentFines.length > 0 &&
    selectedStudentFines.every((fine) =>
      selectedFineIds.includes(String(fine._id)),
    );
  const allCollectionFinesSelected =
    collectionFines.length > 0 &&
    collectionFines.every((fine) =>
      selectedFineIds.includes(String(fine._id)),
    );

  const toggleFine = (fineId) => {
    const id = String(fineId);
    setSelectedFineIds((current) =>
      current.includes(id)
        ? current.filter((value) => value !== id)
        : [...current, id],
    );
    setError("");
  };

  const toggleAllStudentFines = () => {
    if (allStudentFinesSelected) {
      setSelectedFineIds((current) =>
        current.filter(
          (id) => !selectedStudentFines.some((fine) => String(fine._id) === id),
        ),
      );
    } else {
      setSelectedFineIds((current) => [
        ...new Set([
          ...current,
          ...selectedStudentFines.map((fine) => String(fine._id)),
        ]),
      ]);
    }
    setError("");
  };

  const toggleAllCollectionFines = () => {
    if (allCollectionFinesSelected) {
      setSelectedFineIds((current) =>
        current.filter(
          (id) => !collectionFines.some((fine) => String(fine._id) === id),
        ),
      );
    } else {
      setSelectedFineIds((current) => [
        ...new Set([
          ...current,
          ...collectionFines.map((fine) => String(fine._id)),
        ]),
      ]);
    }
    setError("");
  };

  const switchMode = (nextMode) => {
    setMode(nextMode);
    setError("");
    setSelectedStudent(null);
    setStudentQuery("");
    setBulkSearch("");
    setSelectedBulkMemberIds([]);
    setSelectedStudentFeeIds([]);
    setSelectedFineIds([]);
    setFineSearch("");
    setForm((current) => ({ ...current, feeId: "" }));
  };

  const toggleBulkMember = (memberId) => {
    const id = String(memberId);
    setSelectedBulkMemberIds((current) =>
      current.includes(id)
        ? current.filter((value) => value !== id)
        : [...current, id],
    );
    setError("");
  };

  const toggleAllBulkMembers = () => {
    if (allBulkSelected) {
      setSelectedBulkMemberIds([]);
    } else {
      setSelectedBulkMemberIds((current) => [
        ...new Set([
          ...current,
          ...bulkSelectableMembers.map((student) => String(student._id)),
        ]),
      ]);
    }
    setError("");
  };

  const toggleStudentFee = (feeId) => {
    const id = String(feeId);
    setSelectedStudentFeeIds((current) =>
      current.includes(id)
        ? current.filter((value) => value !== id)
        : [...current, id],
    );
    setError("");
  };

  const toggleAllStudentFees = () => {
    if (allStudentFeesSelected) {
      setSelectedStudentFeeIds([]);
    } else {
      setSelectedStudentFeeIds((current) => [
        ...new Set([
          ...current,
          ...studentSelectableFees.map((fee) => String(fee._id)),
        ]),
      ]);
    }
    setError("");
  };

  const recordFineCashPayments = async (fineIds) => {
    const selected = unpaidFines.filter((fine) =>
      fineIds.includes(String(fine._id)),
    );
    const groups = new Map();
    selected.forEach((fine) => {
      const studentId = String(fine.student?._id || fine.student || "student");
      const orgId = String(fine.org?._id || fine.org || "organization");
      const key = `${studentId}:${orgId}`;
      if (!groups.has(key)) {
        groups.set(key, { fineIds: [] });
      }
      groups.get(key).fineIds.push(String(fine._id));
    });
    if (groups.size === 0) {
      throw new Error("Select at least one attendance fine.");
    }

    let count = 0;
    const data = [];
    for (const group of groups.values()) {
      const response = await API.post("/payments/attendance-fines/cash", {
        fineIds: group.fineIds,
        cashNotes: form.cashNotes,
      });
      count += 1;
      if (Array.isArray(response.data)) {
        data.push(...response.data);
      } else if (response.data) {
        data.push(response.data);
      }
    }
    return { count, data };
  };

  const submit = async (event) => {
    event.preventDefault();

    if (mode === "collection") {
      if (isFineCollection) {
        if (selectedFineIds.length === 0) {
          setError("Select at least one attendance fine.");
          return;
        }
        setIsSubmitting(true);
        setError("");
        try {
          const result = await recordFineCashPayments(selectedFineIds);
          onRecorded(result);
        } catch (requestError) {
          setError(
            requestError.message || "Unable to record the cash payments.",
          );
        } finally {
          setIsSubmitting(false);
        }
        return;
      }

      if (!selectedFee || selectedBulkMemberIds.length === 0) {
        setError("Select a dues collection and at least one member.");
        return;
      }
      setIsSubmitting(true);
      setError("");
      try {
        const response = await API.post("/payments/cash/bulk", {
          feeId: form.feeId,
          memberIds: selectedBulkMemberIds,
          cashNotes: form.cashNotes,
        });
        onRecorded({
          count: response.count || selectedBulkMemberIds.length,
          data: response.data,
        });
      } catch (requestError) {
        setError(
          requestError.message || "Unable to record the cash payments.",
        );
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (
      !selectedStudent ||
      (selectedStudentFeeIds.length === 0 && selectedFineIds.length === 0)
    ) {
      setError("Select a student and at least one dues collection or fine.");
      return;
    }

    setIsSubmitting(true);
    setError("");
    try {
      let count = 0;
      const data = [];

      if (selectedStudentFeeIds.length > 0) {
        const response = await API.post("/payments/cash/bulk-student", {
          memberId: selectedStudent._id,
          feeIds: selectedStudentFeeIds,
          cashNotes: form.cashNotes,
        });
        count += Number(response.count || selectedStudentFeeIds.length);
        if (Array.isArray(response.data)) {
          data.push(...response.data);
        } else if (response.data) {
          data.push(response.data);
        }
      }

      if (selectedFineIds.length > 0) {
        const fineResult = await recordFineCashPayments(selectedFineIds);
        count += fineResult.count;
        data.push(...fineResult.data);
      }

      onRecorded({ count, data });
    } catch (requestError) {
      setError(requestError.message || "Unable to record the cash payments.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-panel max-w-2xl p-5 sm:p-6">
        <div className="mb-4 border-b border-slate-100 pb-3">
          <h3 className="text-base font-extrabold text-[#4A0E17]">
            Record cash payment
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            Only record this after receiving the cash. The payment is
            immediately marked verified.
          </p>
        </div>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => switchMode("collection")}
              className={`rounded-lg border px-3 py-2 text-xs font-bold ${
                mode === "collection"
                  ? "border-[#4A0E17] bg-rose-50 text-[#4A0E17]"
                  : "border-slate-200 text-slate-500 hover:bg-slate-50"
              }`}
            >
              By collection
            </button>
            <button
              type="button"
              onClick={() => switchMode("student")}
              className={`rounded-lg border px-3 py-2 text-xs font-bold ${
                mode === "student"
                  ? "border-[#4A0E17] bg-rose-50 text-[#4A0E17]"
                  : "border-slate-200 text-slate-500 hover:bg-slate-50"
              }`}
            >
              By student
            </button>
          </div>
          <p className="text-[11px] font-medium leading-5 text-slate-500">
            {mode === "collection"
              ? "Choose a dues collection or Attendance fines, then select what was paid."
              : "Choose one student, then select the dues or fines they paid."}
          </p>

          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-700">
              {error}
            </div>
          )}

          {finesError && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs font-medium text-amber-800">
              {finesError}
            </div>
          )}

          {mode === "collection" && (
            <>
              {/* 1. DUES COLLECTION DROPDOWN (TOP HIERARCHY) */}
              <div>
            <label
              className="mb-1 block text-xs font-bold text-slate-700"
              htmlFor="cash-fee"
            >
              Dues collection <span className="text-rose-600">*</span>
            </label>
            <div className="relative">
              <select
                id="cash-fee"
                required
                value={form.feeId}
                onChange={(event) => {
                  setForm((current) => ({
                    ...current,
                    feeId: event.target.value,
                  }));
                  setSelectedStudent(null);
                  setStudentQuery("");
                  setSelectedBulkMemberIds([]);
                  setBulkSearch("");
                  setSelectedFineIds([]);
                  setFineSearch("");
                }}
                className="w-full appearance-none rounded-lg border border-slate-300 bg-white px-3 py-2.5 pr-8 text-sm font-medium text-slate-800 outline-none transition-all focus:border-[#4A0E17] focus:ring-1 focus:ring-[#4A0E17]"
              >
                <option value="">Select dues collection...</option>
                <option value="attendance-fines">
                  Attendance fines (unpaid: {unpaidFines.length})
                </option>
                {fees
                  .filter((fee) => fee.status === "active")
                  .map((fee) => (
                    <option key={fee._id} value={fee._id}>
                      {fee.title} · ₱
                      {Number(fee.amount || 0).toLocaleString("en-PH", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </option>
                  ))}
              </select>
              {/* Custom dropdown arrow */}
              <div className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400">
                <svg
                  className="h-4 w-4"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M19 9l-7 7-7-7"
                  />
                </svg>
              </div>
            </div>
          </div>

              {/* FEE CONFIRMATION BADGE */}
              {selectedFee && (
                <div className="flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs font-bold text-amber-900 shadow-xs">
                  <span>Amount per student:</span>
                  <span className="text-sm font-black text-[#4A0E17]">
                    ₱
                    {Number(selectedFee.amount || 0).toLocaleString("en-PH", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </span>
                </div>
              )}

              {isFineCollection && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-slate-700">
                      Attendance fines <span className="text-rose-600">*</span>
                    </p>
                    <label className="flex items-center gap-2 text-[11px] font-bold text-[#4A0E17]">
                      <input
                        type="checkbox"
                        checked={allCollectionFinesSelected}
                        onChange={toggleAllCollectionFines}
                        className="h-4 w-4 accent-[#4A0E17]"
                      />
                      {allCollectionFinesSelected ? "Deselect all" : "Select all"}
                    </label>
                  </div>
                  <input
                    type="search"
                    value={fineSearch}
                    onChange={(event) => setFineSearch(event.target.value)}
                    placeholder="Search student, event, or ID..."
                    className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#4A0E17] focus:ring-1 focus:ring-[#4A0E17]"
                  />
                  {finesLoading ? (
                    <p className="rounded-lg border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-400">
                      Loading attendance fines...
                    </p>
                  ) : collectionFines.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-400">
                      No unpaid attendance fines.
                    </p>
                  ) : (
                    <div className="max-h-64 overflow-y-auto rounded-lg border border-slate-200">
                      {collectionFines.map((fine) => {
                        const fineId = String(fine._id);
                        const checked = selectedFineIds.includes(fineId);
                        return (
                          <label
                            key={fineId}
                            className="flex cursor-pointer items-center gap-2.5 border-b border-slate-100 px-3 py-2 last:border-b-0 hover:bg-rose-50/40"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleFine(fineId)}
                              className="h-4 w-4 shrink-0 accent-[#4A0E17]"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-bold text-slate-800">
                                {fine.student?.name ||
                                  fine.member?.name ||
                                  "Unknown student"}
                              </p>
                              <p className="truncate text-[10px] text-slate-500">
                                {fine.event?.title || "Untitled event"}
                                {" · "}
                                {formatAttendanceFineReason(
                                  fine.reason,
                                  fine.missedCheckpoints,
                                )}
                              </p>
                            </div>
                            <span className="shrink-0 text-xs font-black text-slate-800">
                              {formatCurrency(fine.amount)}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                  <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                    <span>
                      {selectedFineIds.length} fine
                      {selectedFineIds.length === 1 ? "" : "s"} selected
                    </span>
                    <span>Total: {formatCurrency(selectedFineTotal)}</span>
                  </div>
                </div>
              )}
            </>
          )}

          {/* 2. STUDENT SEARCH (SECOND IN HIERARCHY) */}
          {mode === "student" && (
            <div className="relative">
            <label
              className="mb-1 block text-xs font-bold text-slate-700"
              htmlFor="cash-student-search"
            >
              Student name or student ID{" "}
              <span className="text-rose-600">*</span>
            </label>
            {selectedStudent ? (
              <div className="flex items-center justify-between rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2.5 text-sm">
                <div>
                  <p className="font-bold text-emerald-900">
                    {selectedStudent.name}
                  </p>
                  <p className="text-xs text-emerald-700">
                    {selectedStudent.idNumber || selectedStudent.email}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedStudent(null);
                    setStudentQuery("");
                    setSelectedStudentFeeIds([]);
                    setSelectedFineIds([]);
                  }}
                  className="text-xs font-bold text-emerald-800 hover:underline"
                >
                  Change
                </button>
              </div>
            ) : (
              <>
                <input
                  id="cash-student-search"
                  value={studentQuery}
                  onChange={(event) => setStudentQuery(event.target.value)}
                  placeholder="Search name or student ID..."
                  autoComplete="off"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none transition-all focus:border-[#4A0E17] focus:ring-1 focus:ring-[#4A0E17]"
                />
                {matches.length > 0 && (
                  <div className="absolute z-20 mt-1 max-h-52 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg">
                    {matches.map((student) => (
                      <button
                        key={student._id}
                        type="button"
                        onClick={() => {
                          setSelectedStudent(student);
                          setStudentQuery("");
                          setSelectedStudentFeeIds([]);
                          setSelectedFineIds([]);
                        }}
                        className="block w-full border-b border-slate-100 px-3 py-2 text-left transition-colors hover:bg-rose-50/50"
                      >
                        <p className="text-sm font-bold text-slate-800">
                          {student.name}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {student.idNumber || "No student ID"} -{" "}
                          {student.email}
                        </p>
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
          )}

                    {mode === "student" && (
            <div className="space-y-4">
              {!selectedStudent ? (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
                  Search and select a student first.
                </p>
              ) : (
                <>
                  {studentFeeCandidates.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-bold text-slate-700">
                          Dues paid by {selectedStudent.name}
                        </p>
                        <label className="flex items-center gap-2 text-[11px] font-bold text-[#4A0E17]">
                          <input
                            type="checkbox"
                            checked={allStudentFeesSelected}
                            onChange={toggleAllStudentFees}
                            className="h-4 w-4 accent-[#4A0E17]"
                          />
                          {allStudentFeesSelected
                            ? "Deselect all"
                            : "Select all"}
                        </label>
                      </div>
                      <div className="max-h-64 overflow-y-auto rounded-lg border border-slate-200">
                        {studentFeeCandidates.map((fee) => {
                          const isSelectable = fee.bulkStatus === "UNPAID";
                          const checked = selectedStudentFeeIds.includes(
                            String(fee._id),
                          );
                          return (
                            <label
                              key={fee._id}
                              className={`flex items-center gap-2.5 border-b border-slate-100 px-3 py-2 last:border-b-0 ${
                                isSelectable
                                  ? "cursor-pointer hover:bg-rose-50/40"
                                  : "cursor-not-allowed opacity-60"
                              }`}
                            >
                              <input
                                type="checkbox"
                                disabled={!isSelectable}
                                checked={checked}
                                onChange={() => toggleStudentFee(fee._id)}
                                className="h-4 w-4 shrink-0 accent-[#4A0E17]"
                              />
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-xs font-bold text-slate-800">
                                  {fee.title}
                                </p>
                                <p className="truncate text-[10px] text-slate-500">
                                  {[fee.academicYear, fee.semester]
                                    .filter(Boolean)
                                    .join(" • ")}
                                </p>
                              </div>
                              <div className="shrink-0 text-right">
                                <p className="text-xs font-black text-slate-800">
                                  {formatCurrency(fee.amount)}
                                </p>
                                <span
                                  className={`mt-0.5 inline-flex rounded-full border px-2 py-0.5 text-[9px] font-black ${
                                    fee.bulkStatus === "VERIFIED"
                                      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                      : fee.bulkStatus === "PENDING_MANUAL_REVIEW"
                                        ? "border-amber-200 bg-amber-50 text-amber-700"
                                        : "border-slate-200 bg-slate-100 text-slate-600"
                                  }`}
                                >
                                  {fee.bulkStatus === "VERIFIED"
                                    ? "Paid"
                                    : fee.bulkStatus === "PENDING_MANUAL_REVIEW"
                                      ? "Pending"
                                      : "Unpaid"}
                                </span>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {selectedStudentFines.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-bold text-slate-700">
                          Attendance fines
                        </p>
                        <label className="flex items-center gap-2 text-[11px] font-bold text-[#4A0E17]">
                          <input
                            type="checkbox"
                            checked={allStudentFinesSelected}
                            onChange={toggleAllStudentFines}
                            className="h-4 w-4 accent-[#4A0E17]"
                          />
                          {allStudentFinesSelected
                            ? "Deselect all"
                            : "Select all"}
                        </label>
                      </div>
                      <div className="max-h-64 overflow-y-auto rounded-lg border border-slate-200">
                        {selectedStudentFines.map((fine) => {
                          const fineId = String(fine._id);
                          const checked = selectedFineIds.includes(fineId);
                          return (
                            <label
                              key={fineId}
                              className="flex cursor-pointer items-center gap-2.5 border-b border-slate-100 px-3 py-2 last:border-b-0 hover:bg-rose-50/40"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleFine(fineId)}
                                className="h-4 w-4 shrink-0 accent-[#4A0E17]"
                              />
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-xs font-bold text-slate-800">
                                  {fine.event?.title || "Untitled event"}
                                </p>
                                <p className="truncate text-[10px] text-slate-500">
                                  {formatAttendanceFineReason(
                                    fine.reason,
                                    fine.missedCheckpoints,
                                  )}
                                </p>
                              </div>
                              <span className="shrink-0 text-xs font-black text-slate-800">
                                {formatCurrency(fine.amount)}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {finesLoading && selectedStudentFines.length === 0 && (
                    <p className="rounded-lg border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-400">
                      Loading attendance fines...
                    </p>
                  )}

                  {!finesLoading &&
                    studentFeeCandidates.length === 0 &&
                    selectedStudentFines.length === 0 && (
                      <p className="rounded-lg border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-400">
                        No unpaid dues or fines for this student.
                      </p>
                    )}

                  <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                    <span>
                      {selectedStudentFeeIds.length + selectedFineIds.length}{" "}
                      selected
                    </span>
                    <span>
                      Total:{" "}
                      {formatCurrency(
                        studentBulkTotal + selectedStudentFineTotal,
                      )}
                    </span>
                  </div>
                </>
              )}
            </div>
          )}

{mode === "collection" && !isFineCollection && (
            <div className="space-y-2">
              {!selectedFee ? (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
                  Select a dues collection first to see the eligible students.
                </p>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="cash-bulk-search"
                      className="text-xs font-bold text-slate-700"
                    >
                      Students who paid <span className="text-rose-600">*</span>
                    </label>
                    <label className="flex items-center gap-2 text-[11px] font-bold text-[#4A0E17]">
                      <input
                        type="checkbox"
                        checked={allBulkSelected}
                        onChange={toggleAllBulkMembers}
                        className="h-4 w-4 accent-[#4A0E17]"
                      />
                      {allBulkSelected ? "Deselect all" : "Select all"}
                    </label>
                  </div>
                  <input
                    id="cash-bulk-search"
                    value={bulkSearch}
                    onChange={(event) => setBulkSearch(event.target.value)}
                    placeholder="Search name, student ID, or email..."
                    autoComplete="off"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none transition-all focus:border-[#4A0E17] focus:ring-1 focus:ring-[#4A0E17]"
                  />
                  <div className="max-h-64 overflow-y-auto rounded-lg border border-slate-200">
                    {bulkCandidates.length === 0 ? (
                      <p className="p-4 text-center text-xs text-slate-400">
                        No matching students.
                      </p>
                    ) : (
                      bulkCandidates.map((student) => {
                        const status = getBulkStatus(student);
                        const isSelectable = status === "UNPAID";
                        const checked = selectedBulkMemberIds.includes(
                          String(student._id),
                        );
                        return (
                          <label
                            key={student._id}
                            className={`flex items-center gap-2.5 border-b border-slate-100 px-3 py-2 last:border-b-0 ${
                              isSelectable
                                ? "cursor-pointer hover:bg-rose-50/40"
                                : "cursor-not-allowed opacity-60"
                            }`}
                          >
                            <input
                              type="checkbox"
                              disabled={!isSelectable}
                              checked={checked}
                              onChange={() => toggleBulkMember(student._id)}
                              className="h-4 w-4 shrink-0 accent-[#4A0E17]"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-bold text-slate-800">
                                {student.name}
                              </p>
                              <p className="truncate text-[10px] text-slate-500">
                                {student.idNumber || "No student ID"} -{" "}
                                {student.email}
                              </p>
                            </div>
                            <span
                              className={`shrink-0 rounded-full border px-2 py-0.5 text-[9px] font-black ${
                                status === "VERIFIED"
                                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                  : status === "PENDING_MANUAL_REVIEW"
                                    ? "border-amber-200 bg-amber-50 text-amber-700"
                                    : "border-slate-200 bg-slate-100 text-slate-600"
                              }`}
                            >
                              {status === "VERIFIED"
                                ? "Paid"
                                : status === "PENDING_MANUAL_REVIEW"
                                  ? "Pending"
                                  : "Unpaid"}
                            </span>
                          </label>
                        );
                      })
                    )}
                  </div>
                  <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                    <span>{selectedBulkMemberIds.length} selected</span>
                    <span>
                      Total: ₱
                      {bulkTotal.toLocaleString("en-PH", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </span>
                  </div>
                </>
              )}
            </div>
          )}

          {/* NOTES */}
          <div>
            <label
              className="mb-1 block text-xs font-bold text-slate-700"
              htmlFor="cash-notes"
            >
              Notes (optional)
            </label>
            <textarea
              id="cash-notes"
              value={form.cashNotes}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  cashNotes: event.target.value,
                }))
              }
              maxLength={500}
              rows={3}
              placeholder="Add any remarks or notes..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none transition-all focus:border-[#4A0E17] focus:ring-1 focus:ring-[#4A0E17]"
            />
          </div>

          {/* ACTION BUTTONS */}
          <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={
                isSubmitting ||
                (mode === "collection"
                  ? isFineCollection
                    ? selectedFineIds.length === 0
                    : !selectedFee || selectedBulkMemberIds.length === 0
                  : !selectedStudent ||
                    (selectedStudentFeeIds.length === 0 &&
                      selectedFineIds.length === 0))
              }
              className="rounded-lg bg-[#4A0E17] hover:bg-[#601520] px-4 py-2 text-xs font-bold text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isSubmitting
                ? "Recording..."
                : `Record ${
                    mode === "collection"
                      ? isFineCollection
                        ? selectedFineIds.length
                        : selectedBulkMemberIds.length
                      : selectedStudentFeeIds.length + selectedFineIds.length
                  } cash payment${
                    (mode === "collection"
                      ? isFineCollection
                        ? selectedFineIds.length
                        : selectedBulkMemberIds.length
                      : selectedStudentFeeIds.length + selectedFineIds.length) ===
                    1
                      ? ""
                      : "s"
                  }`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
