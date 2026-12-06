import { AlertTriangle } from "lucide-react";
import { isDueDateChangeRejection } from "../../util/feeApproval";

const formatDateTime = (value) =>
  value
    ? new Date(value).toLocaleString("en-PH", {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "Not recorded";

const formatDueDate = (value) =>
  value
    ? new Date(value).toLocaleDateString("en-PH", { dateStyle: "medium" })
    : "Not set";

// Shows the adviser's rejection comment for a dues collection or a requested
// due-date change so organization leaders can act on the reason.
export default function DuesRejectionModal({ fee, onClose }) {
  if (!fee || fee?.adviserReview?.decision !== "Rejected") return null;

  const review = fee.adviserReview;
  const dueDateChange = isDueDateChangeRejection(fee);
  const reviewer = review.reviewedBy;
  const reviewerName =
    reviewer && typeof reviewer === "object"
      ? reviewer.name || reviewer.email || ""
      : "";
  const previousDueDate = review.previousDueDate || fee.dueDate;
  const requestedDueDate = review.requestedDueDate;
  const hasDueDateDetails = dueDateChange && requestedDueDate;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      onMouseDown={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="dues-rejection-title"
        className="w-full max-w-lg overflow-hidden rounded-xl bg-white shadow-2xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-start gap-3 border-b border-slate-100 px-5 py-4">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-rose-50 text-rose-600">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <h3
              id="dues-rejection-title"
              className="text-sm font-extrabold text-slate-900"
            >
              {dueDateChange
                ? "Due Date Change Rejected"
                : "Dues Collection Rejected"}
            </h3>
            <p className="mt-0.5 truncate text-xs text-slate-500">
              {fee.title || "Dues collection"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="shrink-0 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-bold text-slate-500 hover:bg-slate-50"
          >
            ✕
          </button>
        </div>

        <div className="px-5 py-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <p className="text-[10px] font-black uppercase tracking-wide text-slate-400">
                Rejected by
              </p>
              <p className="mt-1 text-sm font-bold text-slate-800">
                {reviewerName || "Faculty Adviser"}
              </p>
            </div>
            <div>
              <p className="text-[10px] font-black uppercase tracking-wide text-slate-400">
                Reviewed
              </p>
              <p className="mt-1 text-xs font-semibold text-slate-600">
                {formatDateTime(review.reviewedAt)}
              </p>
            </div>
          </div>

          {hasDueDateDetails && (
            <div className="mt-4 grid gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-900 sm:grid-cols-2">
              <div>
                <p className="font-black uppercase tracking-wide text-amber-600">
                  Current due date
                </p>
                <p className="mt-1 font-semibold">
                  {formatDueDate(previousDueDate)}
                </p>
              </div>
              <div>
                <p className="font-black uppercase tracking-wide text-amber-600">
                  Requested due date
                </p>
                <p className="mt-1 font-semibold">
                  {formatDueDate(requestedDueDate)}
                </p>
              </div>
            </div>
          )}

          <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-3">
            <p className="text-[10px] font-black uppercase tracking-wide text-rose-500">
              Reason
            </p>
            <p className="mt-1 whitespace-pre-wrap text-xs font-semibold leading-5 text-rose-900">
              {review.remarks || "No comment was recorded."}
            </p>
          </div>
        </div>

        <div className="flex justify-end border-t border-slate-100 bg-slate-50/60 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-[#4A0E17] px-4 py-2 text-xs font-bold text-white hover:bg-[#601520]"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
