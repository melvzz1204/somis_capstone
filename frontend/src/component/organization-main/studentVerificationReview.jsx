import { useCallback, useEffect, useState } from "react";
import {
  Check,
  FileText,
  LoaderCircle,
  RefreshCw,
  Upload,
  X,
} from "lucide-react";
import API from "../../api/axios";
import { useToast } from "../../util/toastContext";
import { useRealtimeRefresh } from "../../util/useRealtimeRefresh";
import { REJECTION_REASONS } from "../../util/resolutionStatus";

const STATUS_TABS = [
  { id: "Pending", label: "Pending" },
  { id: "Rejected", label: "Rejected" },
  { id: "Verified", label: "Verified" },
];

const formatDate = (value) =>
  value
    ? new Date(value).toLocaleDateString("en-PH", { dateStyle: "medium" })
    : "Not recorded";

const getRequestErrorMessage = async (requestError, fallback) => {
  const responseData = requestError?.originalError?.response?.data;
  if (responseData instanceof Blob) {
    try {
      const parsed = JSON.parse(await responseData.text());
      if (parsed?.message) return parsed.message;
    } catch {
      // Keep the fallback when the error body is not JSON.
    }
  }
  return requestError?.message || fallback;
};

export default function StudentVerificationReview() {
  const { showToast } = useToast();
  const [status, setStatus] = useState("Pending");
  const [records, setRecords] = useState([]);
  const [counts, setCounts] = useState({
    Pending: 0,
    Rejected: 0,
    Verified: 0,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionId, setActionId] = useState("");
  const [rejectingId, setRejectingId] = useState("");
  const [rejectionReason, setRejectionReason] = useState("");
  const [remarks, setRemarks] = useState("");
  const [openingDocument, setOpeningDocument] = useState("");
  const [isRegistrarInfoOpen, setIsRegistrarInfoOpen] = useState(false);

  const loadRecords = useCallback(async () => {
    setIsLoading(true);
    setError("");
    try {
      const response = await API.get("/orgmembers/verifications", {
        params: { status },
      });
      setRecords(Array.isArray(response.data) ? response.data : []);
      if (response.counts) {
        setCounts((current) => ({ ...current, ...response.counts }));
      }
    } catch (requestError) {
      setError(
        requestError.message || "Unable to load student verifications.",
      );
    } finally {
      setIsLoading(false);
    }
  }, [status]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      loadRecords();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadRecords]);

  useRealtimeRefresh(["orgmembers", "auth"], loadRecords);

  const handleDecision = async (record, decision, decisionRemarks = "") => {
    setActionId(record._id);
    try {
      await API.patch(`/orgmembers/verifications/${record._id}`, {
        decision,
        remarks: decisionRemarks,
      });
      showToast(
        decision === "approve"
          ? `${record.name} is now verified.`
          : "Verification rejected. The student can resubmit.",
        "success",
      );
      setRejectingId("");
      setRejectionReason("");
      setRemarks("");
      await loadRecords();
    } catch (requestError) {
      showToast(
        requestError.message || "Unable to save the verification decision.",
        "error",
      );
    } finally {
      setActionId("");
    }
  };

  const handleOpenDocument = async (record, type) => {
    const key = `${record._id}:${type}`;
    setOpeningDocument(key);
    try {
      const blob = await API.get(
        `/orgmembers/verifications/${record._id}/document/${type}`,
        { responseType: "blob" },
      );
      const url = URL.createObjectURL(blob);
      window.open(url, "_blank", "noopener,noreferrer");
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (requestError) {
      showToast(
        await getRequestErrorMessage(
          requestError,
          "Unable to open the document.",
        ),
        "error",
      );
    } finally {
      setOpeningDocument("");
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h3 className="text-base font-bold text-[#4A0E17]">
              Student Verification
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Review the valid ID and Certificate of Registration submitted by
              students who registered with a non-institutional email.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIsRegistrarInfoOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#4A0E17]/30 bg-white px-3 py-1.5 text-[11px] font-bold text-[#4A0E17] hover:bg-[#4A0E17]/5"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              Upload registrar file
            </button>
            <button
              type="button"
              onClick={loadRecords}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-bold text-slate-600 hover:bg-slate-50"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Refresh
            </button>
          </div>
        </div>

        <div
          className="mt-4 inline-flex max-w-full overflow-x-auto rounded-xl border border-slate-200 bg-slate-50 p-1"
          role="tablist"
          aria-label="Filter student verifications"
        >
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={status === tab.id}
              onClick={() => setStatus(tab.id)}
              className={`rounded-lg px-4 py-2 text-xs font-bold transition-colors ${
                status === tab.id
                  ? "bg-[#4A0E17] text-white shadow-sm"
                  : "text-slate-600 hover:bg-white"
              }`}
            >
              {tab.label} ({counts[tab.id] ?? 0})
            </button>
          ))}
        </div>
      </div>

      {isRegistrarInfoOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[10px] font-black uppercase tracking-[0.18em] text-[#9A6F16]">
                  Bulk verification
                </p>
                <h3 className="mt-1 text-base font-extrabold text-[#4A0E17]">
                  Upload registrar file
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsRegistrarInfoOpen(false)}
                className="grid h-8 w-8 place-items-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50"
                aria-label="Close registrar upload information"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <p className="mt-3 text-xs leading-relaxed text-slate-600">
              This feature will let you upload the CSV or XLSX file from the
              Registrar Office and verify enrolled students in bulk using their
              ID numbers. The template will follow the registrar columns:
              Student ID Number, Name, Program, Year Level, Section, and
              Enrollment Status.
            </p>

            <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3">
              <p className="inline-flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wide text-amber-900">
                <LoaderCircle className="h-3.5 w-3.5" aria-hidden="true" />
                Under maintenance
              </p>
              <p className="mt-1 text-[11px] font-medium leading-relaxed text-amber-800">
                Bulk verification is not available yet. This button will be
                enabled once the registrar-aligned upload is ready.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setIsRegistrarInfoOpen(false)}
              className="mt-5 w-full rounded-xl bg-[#4A0E17] px-4 py-2.5 text-xs font-black text-white hover:bg-[#601520]"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white p-10 text-xs font-semibold text-slate-500">
          <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
          Loading verifications...
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-xs font-semibold text-rose-800">
          {error}
        </div>
      ) : records.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
          <p className="text-sm font-bold text-slate-700">
            No {status.toLowerCase()} student verifications
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Students who register with a non-institutional email will appear
            here for review.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {records.map((record) => {
            const isActing = actionId === record._id;
            const isRejecting = rejectingId === record._id;
            return (
              <article
                key={record._id}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-start">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-sm font-extrabold text-[#4A0E17]">
                        {record.name || "Unnamed student"}
                      </h4>
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                          record.status === "Verified"
                            ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                            : record.status === "Rejected"
                              ? "border-rose-200 bg-rose-50 text-rose-800"
                              : "border-amber-200 bg-amber-50 text-amber-800"
                        }`}
                      >
                        {record.status}
                      </span>
                    </div>
                    <p className="mt-1 text-xs font-semibold text-slate-600">
                      {record.studentIdNumber || "No student ID"} |{" "}
                      {record.program || "No program"} |{" "}
                      {record.section || "No section"}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {record.email} | Submitted{" "}
                      {formatDate(record.submittedAt)}
                    </p>
                    {record.remarks && (
                      <p className="mt-2 rounded-lg border-l-4 border-rose-300 bg-rose-50 px-3 py-2 text-[11px] font-semibold text-rose-800">
                        {record.remarks}
                      </p>
                    )}
                    {(record.idDocumentMissing ||
                      record.corDocumentMissing) && (
                      <p className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-semibold text-rose-800">
                        An uploaded file is missing on the server. Ask the
                        student to resubmit the documents.
                      </p>
                    )}
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {record.hasIdDocument &&
                      (record.idDocumentMissing ? (
                        <span
                          title="The uploaded ID file is no longer available. Ask the student to resubmit."
                          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-bold text-rose-700"
                        >
                          <FileText
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                          ID file missing
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleOpenDocument(record, "id")}
                          disabled={openingDocument === `${record._id}:id`}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-[11px] font-bold text-slate-600 hover:border-[#4A0E17] hover:text-[#4A0E17] disabled:opacity-50"
                        >
                          <FileText
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                          View ID
                        </button>
                      ))}
                    {record.hasCorDocument &&
                      (record.corDocumentMissing ? (
                        <span
                          title="The uploaded COR file is no longer available. Ask the student to resubmit."
                          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-bold text-rose-700"
                        >
                          <FileText
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                          COR file missing
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleOpenDocument(record, "cor")}
                          disabled={openingDocument === `${record._id}:cor`}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-[11px] font-bold text-slate-600 hover:border-[#4A0E17] hover:text-[#4A0E17] disabled:opacity-50"
                        >
                          <FileText
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                          View COR
                        </button>
                      ))}
                    {record.status !== "Verified" && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleDecision(record, "approve")}
                          disabled={isActing}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-[11px] font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                        >
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRejectingId(isRejecting ? "" : record._id);
                            setRejectionReason("");
                            setRemarks("");
                          }}
                          disabled={isActing}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-[11px] font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                          Reject
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {isRejecting && (
                  <div className="mt-3 space-y-2 border-t border-slate-100 pt-3">
                    <label className="block text-[11px] font-bold text-slate-700">
                      Reason
                      <select
                        value={rejectionReason}
                        onChange={(event) => {
                          setRejectionReason(event.target.value);
                          setRemarks("");
                        }}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 focus:border-[#4A0E17] focus:outline-none"
                      >
                        <option value="">Select a rejection reason</option>
                        {REJECTION_REASONS.map((reason) => (
                          <option key={reason} value={reason}>
                            {reason}
                          </option>
                        ))}
                        <option value="Others">Others</option>
                      </select>
                    </label>
                    {rejectionReason === "Others" && (
                      <label className="block text-[11px] font-bold text-slate-700">
                        Remarks
                        <textarea
                          rows={3}
                          value={remarks}
                          onChange={(event) => setRemarks(event.target.value)}
                          placeholder="Explain what the student needs to fix or resubmit."
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-normal text-slate-700 focus:border-[#4A0E17] focus:outline-none"
                        />
                      </label>
                    )}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          handleDecision(
                            record,
                            "reject",
                            rejectionReason === "Others"
                              ? remarks.trim()
                              : rejectionReason,
                          )
                        }
                        disabled={
                          isActing ||
                          !rejectionReason ||
                          (rejectionReason === "Others" && !remarks.trim())
                        }
                        className="rounded-lg bg-rose-700 px-3 py-2 text-[11px] font-bold text-white hover:bg-rose-800 disabled:opacity-50"
                      >
                        {isActing ? "Saving..." : "Confirm rejection"}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRejectingId("");
                          setRejectionReason("");
                          setRemarks("");
                        }}
                        className="rounded-lg border border-slate-300 px-3 py-2 text-[11px] font-bold text-slate-600 hover:bg-slate-50"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
